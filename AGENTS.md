# AGENTS.md — `celiacaware-dining` (`dining.celiacaware.org`)

Architecture and operational guide for AI agents and contributors working on `celiacaware-dining`, a `$0` infrastructure/token-cost, mobile-first Next.js PWA for San Francisco Bay Area celiac-safe restaurant triage and trip planning.

---

## 1. Architecture Overview

- **Frontend / PWA**: Mobile-first Next.js 14 (App Router), TypeScript, Tailwind CSS.
  - `src/app/page.tsx`: Search across `name`, `city`, `region`, `cuisine`, and `address`; interactive filter pills (`Dedicated GF` / safety tier, Bay Area region, fryer status); restaurant cards; and the **Request a Celiac Safe Trip Pack** form.
  - `src/components/RestaurantCard.tsx`: Conservative risk badges, evidence bullets, **Copy 30-Sec Server Script**, **Open in Google Maps**, and **Report Protocol Change** modal (`POST /api/protocol-flags`).
  - `src/app/manifest.ts` & `src/app/layout.tsx`: Served at `/manifest.webmanifest` with static icons in `public/` (`favicon.ico`, `icon-192x192.png`, `icon-512x512.png`, `apple-touch-icon.png`).
- **API & Data Layer**:
  - `src/lib/supabase.ts`: Lightweight, zero-dependency server-side PostgREST helper using native `fetch` against `NEXT_PUBLIC_SUPABASE_URL` (`SUPABASE_SERVICE_ROLE_KEY` preferred on server, falling back to `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
  - `src/lib/restaurants.ts`: Shared `Restaurant` TypeScript model, strict normalization (`normalizeRestaurantRecord`), and client fetch helper calling `/api/restaurants`.
  - `src/app/api/restaurants/route.ts`: Queries Supabase `restaurants` when env vars are set; automatically falls back to `sample_triage.json` in the repo root when Supabase env vars are absent or unreachable.
  - `src/app/api/protocol-flags/route.ts`: `GET` status + validated `POST` inserting protocol-change reports into `protocol_flags` (resolving `restaurant_id` by `google_place_id` when needed) or logging cleanly in local fallback mode.
  - `src/app/api/trip-requests/route.ts`: `GET` non-PII status + validated `POST` inserting trip pack requests into `trip_requests` or logging cleanly in local fallback mode.
- **Database Schema (`supabase/migrations/`)**:
  - `001_init.sql`: Base tables `restaurants`, `trip_requests`, `protocol_flags`.
  - `002_production_hardening.sql`: Idempotently adds `verified_by_human`, `confidence_score`, `context_text`, `rating`, `created_at` to `restaurants`; adds `google_place_id` / `restaurant_name` and nullable `restaurant_id` to `protocol_flags`; adds indexes and Row Level Security (RLS) policies.
- **Zero-Token Batch Ingestion (`scripts/triage_bay_area.py`)**:
  - Uses local Ollama (`gemma4:latest`) with `temperature: 0`, `num_predict: 800`, `repeat_penalty: 1.15`, `format="json"`, and markdown fence stripping + Pydantic validation.
  - `--dry-run`: Triages hardcoded SF Bay Area test spots and deduplicates/writes `sample_triage.json`.
  - `--live --limit N` (default `25`): Queries Google Places API (New) `places:searchText` across Bay Area cities (`San Francisco`, `Palo Alto`, `Mountain View`, `San Jose`, `Fremont`, `Berkeley`, `Oakland`, `Marin`) with strict two-step field masking:
    1. `searchText` FieldMask: `places.id,places.displayName,places.formattedAddress,places.types`.
    2. `Place Details` FieldMask (`websiteUri,rating,reviews`): called **only** for new `google_place_id`s not already in Supabase.
  - Scrapes homepage + `/menu`, `/gluten-free`, `/allergen` links (plain text capped at ~6,000 chars), combines with gluten/celiac review snippets, classifies via `gemma4:latest`, and upserts into Supabase `restaurants` **without ever overwriting rows where `verified_by_human` is `true`**.

---

## 2. Content & Safety Rules

- **Never claim "100% safe"** without a dedicated gluten-free facility.
- Always display a prominent **Cross-Contact Risk Disclaimer**.
- Classify conservatively: never mark a shared kitchen as `dedicated_gf`.
- Keep all infrastructure within `$0` free-tier limits (Vercel Hobby, Supabase Free Tier, Google Places API Free Tier with two-step field masks, local Ollama inference).

---

## 3. Common Commands

```bash
# Development & build verification
npm run lint
npm run build
npm run start

# Python triage script (using repo .venv)
./.venv/bin/python scripts/triage_bay_area.py --dry-run
./.venv/bin/python scripts/triage_bay_area.py --live --limit 25
```
## Terminal & Background Task Rules
- Never leave `npm run dev` or `npm run start` running as an open-ended command that blocks step completion.
- Whenever testing endpoints locally, run a single self-contained command that starts the server in the background, waits briefly, runs `curl --max-time 15` checks, kills the server process (`kill $PID`), and exits immediately.
- If a background task appears stuck after completing its work, move on rather than polling indefinitely.