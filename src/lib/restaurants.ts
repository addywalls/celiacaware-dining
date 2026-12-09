export type SafetyTier = 'dedicated_gf' | 'protocol_driven' | 'high_risk';
export type FryerStatus = 'dedicated' | 'shared' | 'unknown';

export interface Restaurant {
  id?: string;
  google_place_id: string;
  name: string;
  address: string;
  city: string;
  region: string;
  cuisine: string;
  website_url: string;
  google_maps_url?: string | null;
  context_text: string;
  safety_tier: SafetyTier;
  fryer_status: FryerStatus;
  evidence_bullets: string[];
  server_script: string[];
  confidence_score: number;
  verified_by_human?: boolean;
  last_verified_at?: string | null;
  rating?: number | null;
}

const VALID_SAFETY_TIERS = new Set<SafetyTier>([
  'dedicated_gf',
  'protocol_driven',
  'high_risk',
]);

const VALID_FRYER_STATUSES = new Set<FryerStatus>([
  'dedicated',
  'shared',
  'unknown',
]);

function coerceString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

function coerceStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => coerceString(item))
      .filter((item) => item.length > 0);
  }
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => coerceString(item))
          .filter((item) => item.length > 0);
      }
    } catch {
      return [value.trim()];
    }
  }
  return [];
}

const DEFAULT_SERVER_SCRIPT = [
  'Can you confirm whether prep surfaces and utensils are kept separate from wheat items?',
  'Do you use a dedicated gluten-free fryer?',
  'Are all sauces, dressings, and marinades free of wheat or regular soy sauce?',
];

function isPlaceholderScriptLine(line: string): boolean {
  const lower = line.toLowerCase();
  return (
    lower.includes('no server script') ||
    lower === 'none' ||
    lower === 'n/a'
  );
}

export const normalizeRestaurantRecord = (raw: unknown): Restaurant => {
  const record =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const rawTier = coerceString(record.safety_tier, 'high_risk');
  const safety_tier: SafetyTier = VALID_SAFETY_TIERS.has(rawTier as SafetyTier)
    ? (rawTier as SafetyTier)
    : 'high_risk';

  const rawFryer = coerceString(record.fryer_status, 'unknown');
  const fryer_status: FryerStatus = VALID_FRYER_STATUSES.has(
    rawFryer as FryerStatus
  )
    ? (rawFryer as FryerStatus)
    : 'unknown';

  const rawConfidence = Number(record.confidence_score);
  const confidence_score = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(1, rawConfidence))
    : 0;

  const rawRating = Number(record.rating);
  const rating =
    record.rating !== null &&
    record.rating !== undefined &&
    Number.isFinite(rawRating)
      ? rawRating
      : null;

  const id = coerceString(record.id) || undefined;
  const google_place_id =
    coerceString(record.google_place_id) ||
    id ||
    `fallback_${coerceString(record.name, 'unknown').toLowerCase().replace(/\s+/g, '_')}`;

  const cleanedScript = coerceStringArray(record.server_script).filter(
    (line) => !isPlaceholderScriptLine(line)
  );

  return {
    id,
    google_place_id,
    name: coerceString(record.name, 'Unnamed Restaurant'),
    address: coerceString(record.address, 'San Francisco Bay Area, CA'),
    city: coerceString(record.city),
    region: coerceString(record.region),
    cuisine: coerceString(record.cuisine, 'Restaurant'),
    website_url: coerceString(record.website_url),
    google_maps_url: coerceString(record.google_maps_url) || null,
    context_text: coerceString(record.context_text),
    safety_tier,
    fryer_status,
    evidence_bullets: coerceStringArray(record.evidence_bullets),
    server_script:
      cleanedScript.length > 0 ? cleanedScript : DEFAULT_SERVER_SCRIPT,
    confidence_score,
    verified_by_human: Boolean(record.verified_by_human),
    last_verified_at: coerceString(record.last_verified_at) || null,
    rating,
  };
};

export function dedupeRestaurants(records: Restaurant[]): Restaurant[] {
  const byPlaceId = new Map<string, Restaurant>();
  for (const item of records) {
    byPlaceId.set(item.google_place_id, item);
  }
  return Array.from(byPlaceId.values());
}

export const getRestaurants = async (): Promise<Restaurant[]> => {
  try {
    const response = await fetch('/api/restaurants', { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
      return [];
    }
    return dedupeRestaurants(data.map(normalizeRestaurantRecord));
  } catch (error) {
    console.error('Error loading restaurants:', error);
    return [];
  }
};
