#!/usr/bin/env python3
"""Bay Area Celiac Restaurant Triage & Live Ingestion Script.

Uses local Ollama (gemma4:latest) at temperature 0 for zero-token triage, and
Google Places API (New) with strict two-step field masking for $0 free-tier
live ingestion into Supabase.
"""

import argparse
from datetime import datetime, timezone
from html.parser import HTMLParser
import json
import logging
import os
from pathlib import Path
import re
from typing import Any, Dict, List, Literal, Optional, Set, Tuple
from urllib.parse import quote, urljoin, urlparse

import ollama
from pydantic import BaseModel, Field, field_validator
import requests

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)

BAY_AREA_CITIES: List[Tuple[str, str]] = [
    ("San Francisco", "SF"),
    ("Palo Alto", "Peninsula"),
    ("Mountain View", "South Bay"),
    ("San Jose", "South Bay"),
    ("Fremont", "East Bay"),
    ("Berkeley", "East Bay"),
    ("Oakland", "East Bay"),
    ("Marin", "Marin"),
]

PLACES_SEARCH_TEXT_URL = "https://places.googleapis.com/v1/places:searchText"
PLACES_DETAILS_BASE_URL = "https://places.googleapis.com/v1/places"
SEARCH_FIELD_MASK = (
    "places.id,places.displayName,places.formattedAddress,places.types"
)
DETAILS_FIELD_MASK = "websiteUri,rating,reviews"
MAX_SCRAPED_CHARS = 6000
HTTP_TIMEOUT_SECONDS = 10


class RestaurantTriage(BaseModel):
    safety_tier: Literal["dedicated_gf", "protocol_driven", "high_risk"]
    fryer_status: Literal["dedicated", "shared", "unknown"]
    evidence_bullets: List[str] = Field(default_factory=list, max_length=3)
    server_script: List[str] = Field(default_factory=list, max_length=3)
    confidence_score: float = Field(ge=0.0, le=1.0)

    @field_validator("evidence_bullets", "server_script", mode="before")
    @classmethod
    def coerce_non_empty_list(cls, value: Any) -> List[str]:
        if isinstance(value, str):
            value = [value]
        if not isinstance(value, list):
            return []
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        return cleaned[:3]


class TextAndLinkExtractor(HTMLParser):
    """Extracts visible plain text and relevant same-page links from HTML."""

    SKIP_TAGS = {"script", "style", "noscript", "svg", "head"}

    def __init__(self, base_url: str) -> None:
        super().__init__()
        self.base_url = base_url
        self._skip_depth = 0
        self.text_parts: List[str] = []
        self.links: List[str] = []

    def handle_starttag(
        self, tag: str, attrs: List[Tuple[str, Optional[str]]]
    ) -> None:
        lowered = tag.lower()
        if lowered in self.SKIP_TAGS:
            self._skip_depth += 1
            return
        if lowered == "a":
            for attr_name, attr_val in attrs:
                if attr_name.lower() == "href" and attr_val:
                    self.links.append(urljoin(self.base_url, attr_val.strip()))

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in self.SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            stripped = " ".join(data.split())
            if stripped:
                self.text_parts.append(stripped)

    def get_text(self) -> str:
        return " ".join(self.text_parts)


def load_local_env_files() -> None:
    """Load .env.local and .env from repo root if variables are unset."""
    root = Path(__file__).resolve().parent.parent
    for env_name in (".env.local", ".env"):
        env_path = root / env_name
        if not env_path.exists():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val


def get_hardcoded_spots() -> List[Dict[str, Any]]:
    return [
        {
            "google_place_id": "dry_run_clementina",
            "name": "Clementina",
            "address": "Inner Richmond, San Francisco, CA",
            "city": "San Francisco",
            "region": "SF",
            "cuisine": "Italian",
            "website_url": "https://www.clementinarestaurant.com/",
            "context_text": (
                "Dedicated gluten-free kitchen serving gluten-free pasta, "
                "pizza, and baked goods. Verify current hours and menu items."
            ),
        },
        {
            "google_place_id": "dry_run_gotts",
            "name": "Gott's Roadside",
            "address": "Palo Alto, CA",
            "city": "Palo Alto",
            "region": "Peninsula",
            "cuisine": "American / Burgers",
            "website_url": "https://www.gotts.com/",
            "context_text": (
                "Shared kitchen with gluten-free buns and fries; reviewers note "
                "cross-contact risk if fryers or prep surfaces are shared "
                "during rush hours."
            ),
        },
        {
            "google_place_id": "dry_run_asian_box",
            "name": "Asian Box",
            "address": "Mountain View, CA",
            "city": "Mountain View",
            "region": "South Bay",
            "cuisine": "Asian Bowls",
            "website_url": "https://www.asianbox.com/",
            "context_text": (
                "Build-your-own bowls with gluten-free sauces available, but "
                "shared serving utensils and prep lines require explicit "
                "cross-contact precautions."
            ),
        },
    ]


def strip_markdown_fences(raw_content: str) -> str:
    """Strip markdown code fences and isolate the JSON object."""
    cleaned = raw_content.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    cleaned = cleaned.strip()

    if not cleaned.startswith("{"):
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if match:
            cleaned = match.group(0)
    return cleaned


def analyze_restaurant_with_llm(
    spot: Dict[str, Any], model: str = "gemma4:latest"
) -> RestaurantTriage:
    """Classify a restaurant conservatively using local Ollama."""
    prompt = (
        "You are a strict celiac cross-contact risk analyst. "
        "Classify the restaurant conservatively based ONLY on the provided context. "
        "Never mark a shared kitchen as dedicated_gf.\n\n"
        "Respond ONLY with valid compact single-line JSON matching this schema:\n"
        '{"safety_tier":"dedicated_gf"|"protocol_driven"|"high_risk",'
        '"fryer_status":"dedicated"|"shared"|"unknown",'
        '"evidence_bullets":["...","...","..."],'
        '"server_script":["...","...","..."],'
        '"confidence_score":0.0}\n\n'
        f"Name: {spot.get('name')}\n"
        f"City/Region: {spot.get('city')} ({spot.get('region')})\n"
        f"Cuisine: {spot.get('cuisine')}\n"
        f"Context: {spot.get('context_text')}\n"
        "Keep each bullet and script line under 7 words."
    )

    max_attempts = 3
    for attempt in range(1, max_attempts + 1):
        try:
            response = ollama.chat(
                model=model,
                messages=[{"role": "user", "content": prompt}],
                format="json",
                options={
                    "temperature": 0,
                    "num_predict": 2048,
                    "repeat_penalty": 1.15,
                },
            )
            raw_content = response["message"]["content"]
            cleaned_json = strip_markdown_fences(raw_content)
            parsed = json.loads(cleaned_json, strict=False)
            triage = RestaurantTriage.model_validate(parsed)

            # Enforce non-empty evidence and 3 meaningful server script items
            triage.server_script = [
                line
                for line in triage.server_script
                if "no server script" not in line.lower()
                and line.strip().lower() not in {"none", "n/a"}
            ]
            if not triage.evidence_bullets:
                triage.evidence_bullets = ["Verify kitchen gluten-free protocols directly."]
            default_script = [
                "Can you confirm dedicated gluten-free prep surfaces and clean gloves?",
                "Do you use a dedicated gluten-free fryer?",
                "Which sauces or marinades contain wheat or soy sauce?",
            ]
            for fallback_line in default_script:
                if len(triage.server_script) >= 3:
                    break
                if fallback_line not in triage.server_script:
                    triage.server_script.append(fallback_line)
            return triage
        except Exception as exc:
            if attempt < max_attempts:
                logger.warning(
                    "Attempt %d failed for %s (%s); retrying...",
                    attempt,
                    spot.get("name"),
                    exc,
                )
                continue
            logger.error(
                "Failed to process %s with LLM: %s. Returning high_risk fallback.",
                spot.get("name"),
                exc,
            )

    return RestaurantTriage(
        safety_tier="high_risk",
        fryer_status="unknown",
        evidence_bullets=[
            "Automated triage unavailable",
            "Conservative high-risk default",
            "Verify kitchen protocols directly",
        ],
        server_script=[
            "Do you use a dedicated gluten-free fryer?",
            "Can you prep my meal on a clean surface with fresh gloves?",
            "Which sauces or marinades contain wheat or soy sauce?",
        ],
        confidence_score=0.0,
    )


def upsert_sample_triage_file(
    output_path: Path, record: Dict[str, Any]
) -> None:
    """Write or update a restaurant record in sample_triage.json without duplicates."""
    existing_data: List[Dict[str, Any]] = []
    if output_path.exists():
        try:
            loaded = json.loads(output_path.read_text(encoding="utf-8"))
            if isinstance(loaded, list):
                existing_data = loaded
        except Exception:
            existing_data = []

    by_place_id: Dict[str, Dict[str, Any]] = {}
    for item in existing_data:
        pid = item.get("google_place_id")
        if pid:
            by_place_id[pid] = item

    pid = record["google_place_id"]
    existing = by_place_id.get(pid)
    if (
        existing
        and float(existing.get("confidence_score") or 0.0) > 0.0
        and float(record.get("confidence_score") or 0.0) == 0.0
    ):
        logger.warning(
            "Preserving existing non-fallback record for %s in %s.",
            pid,
            output_path,
        )
        return

    by_place_id[pid] = record
    output_path.write_text(
        json.dumps(list(by_place_id.values()), indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def run_dry_run(model: str) -> None:
    spots = get_hardcoded_spots()
    output_path = Path("sample_triage.json")

    for idx, spot in enumerate(spots, start=1):
        logger.info("[%d/%d] Triaging %s with %s...", idx, len(spots), spot["name"], model)
        triage = analyze_restaurant_with_llm(spot, model=model)
        result = {
            **spot,
            "safety_tier": triage.safety_tier,
            "fryer_status": triage.fryer_status,
            "evidence_bullets": triage.evidence_bullets,
            "server_script": triage.server_script,
            "confidence_score": triage.confidence_score,
            "last_verified_at": datetime.now(timezone.utc).isoformat(),
        }
        upsert_sample_triage_file(output_path, result)
        logger.info("Updated %s in %s", spot["name"], output_path.resolve())


def get_supabase_credentials() -> Tuple[str, str]:
    supabase_url = (
        os.environ.get("SUPABASE_URL")
        or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
        or ""
    ).strip().rstrip("/")
    supabase_key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
        or ""
    ).strip()

    if not supabase_url or not supabase_key:
        raise RuntimeError(
            "Missing Supabase credentials. Set NEXT_PUBLIC_SUPABASE_URL and "
            "SUPABASE_SERVICE_ROLE_KEY for --live mode."
        )
    return supabase_url, supabase_key


def fetch_existing_supabase_places(
    supabase_url: str, supabase_key: str
) -> Tuple[Set[str], Set[str]]:
    """Return (all_existing_place_ids, human_verified_place_ids)."""
    headers = {
        "apikey": supabase_key,
        "Authorization": f"Bearer {supabase_key}",
    }
    url = f"{supabase_url}/rest/v1/restaurants?select=google_place_id,verified_by_human"
    resp = requests.get(url, headers=headers, timeout=HTTP_TIMEOUT_SECONDS)
    if not resp.ok:
        raise RuntimeError(
            f"Failed to query existing Supabase restaurants ({resp.status_code}): {resp.text}"
        )

    existing_ids: Set[str] = set()
    verified_ids: Set[str] = set()
    for row in resp.json():
        pid = row.get("google_place_id")
        if pid:
            existing_ids.add(pid)
            if row.get("verified_by_human") is True:
                verified_ids.add(pid)
    return existing_ids, verified_ids


def search_places_text(
    api_key: str, city: str, max_results: int = 5
) -> List[Dict[str, Any]]:
    """Step 1: Google Places API (New) text search with strict basic FieldMask."""
    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": SEARCH_FIELD_MASK,
    }
    payload = {
        "textQuery": f"gluten free restaurant in {city}, CA",
        "maxResultCount": max(1, min(20, max_results)),
    }
    resp = requests.post(
        PLACES_SEARCH_TEXT_URL,
        headers=headers,
        json=payload,
        timeout=HTTP_TIMEOUT_SECONDS,
    )
    if not resp.ok:
        logger.warning(
            "Places searchText failed for %s (%s): %s",
            city,
            resp.status_code,
            resp.text,
        )
        return []
    return resp.json().get("places", [])


def fetch_place_details(api_key: str, place_id: str) -> Dict[str, Any]:
    """Step 2: Fetch websiteUri, rating, and reviews ONLY for new place IDs."""
    headers = {
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": DETAILS_FIELD_MASK,
    }
    url = f"{PLACES_DETAILS_BASE_URL}/{quote(place_id, safe='')}"
    resp = requests.get(url, headers=headers, timeout=HTTP_TIMEOUT_SECONDS)
    if not resp.ok:
        logger.warning(
            "Place Details failed for %s (%s): %s",
            place_id,
            resp.status_code,
            resp.text,
        )
        return {}
    return resp.json()


def fetch_clean_html_text(url: str) -> Tuple[str, List[str]]:
    """Fetch a webpage and extract plain text + discovered links."""
    try:
        resp = requests.get(
            url,
            headers={"User-Agent": "CeliacAwareDiningBot/1.0 (+https://dining.celiacaware.org)"},
            timeout=HTTP_TIMEOUT_SECONDS,
            allow_redirects=True,
        )
        content_type = resp.headers.get("Content-Type", "").lower()
        if not resp.ok or ("html" not in content_type and "text" not in content_type):
            return "", []
        parser = TextAndLinkExtractor(resp.url)
        parser.feed(resp.text)
        return parser.get_text(), parser.links
    except Exception as exc:
        logger.debug("Skipping URL %s due to fetch error: %s", url, exc)
        return "", []


def scrape_restaurant_website(website_url: str) -> str:
    """Scrape homepage + /menu, /gluten-free, /allergen links capped at ~6,000 chars."""
    if not website_url:
        return ""

    parsed_home = urlparse(website_url)
    if parsed_home.scheme not in {"http", "https"} or not parsed_home.netloc:
        return ""

    homepage_text, discovered_links = fetch_clean_html_text(website_url)
    collected_chunks: List[str] = []
    if homepage_text:
        collected_chunks.append(f"[Homepage] {homepage_text}")

    target_keywords = ("/menu", "/gluten-free", "/gluten_free", "/gluten", "/allergen")
    candidate_urls: List[str] = []
    seen_urls: Set[str] = {website_url.rstrip("/")}

    # Prioritize discovered links matching target keywords on the same host
    for link in discovered_links:
        parsed_link = urlparse(link)
        if parsed_link.netloc != parsed_home.netloc:
            continue
        norm = link.split("#", 1)[0].rstrip("/")
        if norm in seen_urls:
            continue
        if any(kw in parsed_link.path.lower() for kw in target_keywords):
            seen_urls.add(norm)
            candidate_urls.append(norm)

    # Also probe canonical subpaths if not already discovered
    base_origin = f"{parsed_home.scheme}://{parsed_home.netloc}"
    for path_suffix in ("/menu", "/gluten-free", "/allergen"):
        probe = f"{base_origin}{path_suffix}"
        if probe not in seen_urls:
            seen_urls.add(probe)
            candidate_urls.append(probe)

    for sub_url in candidate_urls[:4]:
        current_len = sum(len(chunk) for chunk in collected_chunks)
        if current_len >= MAX_SCRAPED_CHARS:
            break
        sub_text, _ = fetch_clean_html_text(sub_url)
        if sub_text:
            collected_chunks.append(f"[{urlparse(sub_url).path}] {sub_text}")

    combined = "\n".join(collected_chunks)
    return combined[:MAX_SCRAPED_CHARS]


def extract_review_snippets(reviews: List[Dict[str, Any]]) -> str:
    """Extract gluten/celiac-relevant snippets from Place Details reviews."""
    if not reviews:
        return ""

    keywords = ("gluten", "celiac", "coeliac", "gf", "allerg", "fryer", "cross")
    priority_snippets: List[str] = []
    fallback_snippets: List[str] = []

    for review in reviews:
        text_obj = review.get("text") or {}
        text = (text_obj.get("text") if isinstance(text_obj, dict) else str(text_obj)).strip()
        if not text:
            continue
        snippet = text[:450]
        if any(kw in snippet.lower() for kw in keywords):
            priority_snippets.append(snippet)
        elif len(fallback_snippets) < 2:
            fallback_snippets.append(snippet)

    chosen = priority_snippets[:5] if priority_snippets else fallback_snippets
    return " | ".join(chosen)


def infer_cuisine(types: List[str]) -> str:
    ignored = {
        "restaurant",
        "food",
        "point_of_interest",
        "establishment",
        "meal_takeaway",
        "meal_delivery",
    }
    for place_type in types:
        if place_type not in ignored:
            return place_type.replace("_", " ").title()
    return "Restaurant"


def infer_city_from_address(address: str, fallback_city: str) -> str:
    parts = [part.strip() for part in address.split(",") if part.strip()]
    if len(parts) >= 3:
        return parts[-3]
    return fallback_city


def upsert_supabase_restaurant(
    supabase_url: str, supabase_key: str, row: Dict[str, Any]
) -> None:
    headers = {
        "apikey": supabase_key,
        "Authorization": f"Bearer {supabase_key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    url = f"{supabase_url}/rest/v1/restaurants?on_conflict=google_place_id"
    resp = requests.post(
        url, headers=headers, json=row, timeout=HTTP_TIMEOUT_SECONDS
    )
    if not resp.ok:
        raise RuntimeError(
            f"Supabase upsert failed for {row.get('name')} ({resp.status_code}): {resp.text}"
        )


def run_live(limit: int, model: str) -> None:
    load_local_env_files()

    api_key = os.environ.get("GOOGLE_PLACES_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError(
            "Missing GOOGLE_PLACES_API_KEY environment variable for --live mode."
        )

    supabase_url, supabase_key = get_supabase_credentials()
    existing_ids, verified_ids = fetch_existing_supabase_places(
        supabase_url, supabase_key
    )
    logger.info(
        "Found %d existing places in Supabase (%d human-verified, protected from overwrite).",
        len(existing_ids),
        len(verified_ids),
    )

    discovered_candidates: List[Dict[str, Any]] = []
    seen_place_ids: Set[str] = set()
    per_city_limit = max(2, (limit + len(BAY_AREA_CITIES) - 1) // len(BAY_AREA_CITIES))

    for city, region in BAY_AREA_CITIES:
        if len(discovered_candidates) >= limit:
            break
        places = search_places_text(api_key, city=city, max_results=per_city_limit)
        for place in places:
            place_id = place.get("id")
            if not place_id or place_id in seen_place_ids:
                continue
            seen_place_ids.add(place_id)
            discovered_candidates.append(
                {"place": place, "search_city": city, "region": region}
            )
            if len(discovered_candidates) >= limit:
                break

    logger.info(
        "Discovered %d candidate Bay Area places via Step 1 searchText (limit=%d).",
        len(discovered_candidates),
        limit,
    )

    processed_count = 0
    skipped_existing = 0
    skipped_verified = 0

    for idx, entry in enumerate(discovered_candidates, start=1):
        place = entry["place"]
        place_id = place["id"]
        name = (place.get("displayName") or {}).get("text") or "Unnamed Restaurant"
        address = place.get("formattedAddress") or f"{entry['search_city']}, CA"
        types = place.get("types") or []

        if place_id in verified_ids:
            logger.info(
                "[%d/%d] Skipping %s (%s): verified_by_human=true.",
                idx,
                len(discovered_candidates),
                name,
                place_id,
            )
            skipped_verified += 1
            continue

        if place_id in existing_ids:
            logger.info(
                "[%d/%d] Skipping Place Details for existing record %s (%s) to save API quota.",
                idx,
                len(discovered_candidates),
                name,
                place_id,
            )
            skipped_existing += 1
            continue

        # Step 2: Place Details ONLY for new google_place_id
        details = fetch_place_details(api_key, place_id)
        website_url = details.get("websiteUri") or ""
        rating = details.get("rating")
        reviews = details.get("reviews") or []

        website_text = scrape_restaurant_website(website_url)
        review_snippets = extract_review_snippets(reviews)

        context_parts = [
            f"Google Types: {', '.join(types)}" if types else "",
            f"Google Rating: {rating}" if rating is not None else "",
            f"Review Snippets: {review_snippets}" if review_snippets else "",
            f"Website Text: {website_text}" if website_text else "",
        ]
        context_text = "\n\n".join(part for part in context_parts if part)[:8000]
        if not context_text:
            context_text = (
                f"No website or gluten-specific review text found for {name} "
                f"at {address}."
            )

        city = infer_city_from_address(address, entry["search_city"])
        cuisine = infer_cuisine(types)

        spot = {
            "google_place_id": place_id,
            "name": name,
            "address": address,
            "city": city,
            "region": entry["region"],
            "cuisine": cuisine,
            "website_url": website_url,
            "context_text": context_text,
        }

        logger.info("[%d/%d] Classifying %s with %s...", idx, len(discovered_candidates), name, model)
        triage = analyze_restaurant_with_llm(spot, model=model)

        upsert_row = {
            "google_place_id": place_id,
            "name": name,
            "address": address,
            "city": city,
            "region": entry["region"],
            "cuisine": cuisine,
            "safety_tier": triage.safety_tier,
            "fryer_status": triage.fryer_status,
            "evidence_bullets": triage.evidence_bullets,
            "server_script": triage.server_script,
            "website_url": website_url or None,
            "google_maps_url": f"https://www.google.com/maps/place/?q=place_id:{place_id}",
            "confidence_score": triage.confidence_score,
            "context_text": context_text,
            "rating": rating,
            "last_verified_at": datetime.now(timezone.utc).isoformat(),
        }

        upsert_supabase_restaurant(supabase_url, supabase_key, upsert_row)
        processed_count += 1
        logger.info(
            "Upserted %s (%s / fryer=%s)",
            name,
            triage.safety_tier,
            triage.fryer_status,
        )

    logger.info(
        "Live ingestion complete: %d upserted, %d existing skipped, %d human-verified skipped.",
        processed_count,
        skipped_existing,
        skipped_verified,
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Bay Area celiac restaurant triage & live ingestion"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Run local Ollama triage on hardcoded Bay Area spots and update sample_triage.json",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="Query Google Places API (New), scrape sites, classify with Ollama, and upsert to Supabase",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=25,
        help="Maximum number of candidate places to evaluate in --live mode (default: 25)",
    )
    parser.add_argument(
        "--model",
        default="gemma4:latest",
        help="Local Ollama model name (default: gemma4:latest)",
    )
    args = parser.parse_args()

    if args.dry_run:
        run_dry_run(model=args.model)
        return

    if args.live:
        if args.limit < 1:
            parser.error("--limit must be >= 1")
        run_live(limit=args.limit, model=args.model)
        return

    parser.print_help()


if __name__ == "__main__":
    main()
