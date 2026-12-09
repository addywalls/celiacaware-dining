export interface SupabaseConfig {
  url: string;
  key: string;
  usingServiceRole: boolean;
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!rawUrl || (!serviceKey && !anonKey)) {
    return null;
  }

  return {
    url: rawUrl.replace(/\/+$/, ''),
    key: (serviceKey || anonKey) as string,
    usingServiceRole: Boolean(serviceKey),
  };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

async function supabaseFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const config = getSupabaseConfig();
  if (!config) {
    throw new Error('Supabase environment variables are not configured');
  }

  const headers = new Headers(init.headers);
  headers.set('apikey', config.key);
  headers.set('Authorization', `Bearer ${config.key}`);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${config.url}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase REST error ${response.status}: ${text}`);
  }

  if (!text) {
    return [] as unknown as T;
  }

  return JSON.parse(text) as T;
}

export async function fetchSupabaseRestaurants(): Promise<Record<string, unknown>[]> {
  return supabaseFetch<Record<string, unknown>[]>(
    'restaurants?select=*&order=name.asc'
  );
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export async function findRestaurantIdByPlaceId(
  googlePlaceId: string
): Promise<string | null> {
  if (!googlePlaceId.trim()) return null;
  const rows = await supabaseFetch<Array<{ id?: string }>>(
    `restaurants?select=id&google_place_id=eq.${encodeURIComponent(
      googlePlaceId.trim()
    )}&limit=1`
  );
  const id = rows?.[0]?.id;
  return isUuid(id) ? id : null;
}

export interface ProtocolFlagInsertInput {
  restaurant_id?: string | null;
  google_place_id?: string | null;
  restaurant_name?: string | null;
  note: string;
}

export async function insertProtocolFlag(
  input: ProtocolFlagInsertInput
): Promise<Record<string, unknown>[]> {
  let resolvedRestaurantId: string | null = isUuid(input.restaurant_id)
    ? input.restaurant_id.trim()
    : null;

  if (!resolvedRestaurantId && input.google_place_id) {
    try {
      resolvedRestaurantId = await findRestaurantIdByPlaceId(
        input.google_place_id
      );
    } catch {
      resolvedRestaurantId = null;
    }
  }

  const createdAt = new Date().toISOString();
  const extendedPayload = {
    restaurant_id: resolvedRestaurantId,
    google_place_id: input.google_place_id || null,
    restaurant_name: input.restaurant_name || null,
    note: input.note,
    created_at: createdAt,
  };

  try {
    return await supabaseFetch<Record<string, unknown>[]>('protocol_flags', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(extendedPayload),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    // Graceful fallback if 002_production_hardening.sql has not been applied yet
    if (
      message.includes('google_place_id') ||
      message.includes('restaurant_name') ||
      message.includes('PGRST204') ||
      message.includes('42703')
    ) {
      return supabaseFetch<Record<string, unknown>[]>('protocol_flags', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          restaurant_id: resolvedRestaurantId,
          note: input.restaurant_name
            ? `[${input.restaurant_name}] ${input.note}`
            : input.note,
          created_at: createdAt,
        }),
      });
    }
    throw err;
  }
}

export interface TripRequestInsertInput {
  destination_city: string;
  travel_month: string;
  email: string;
}

export async function insertTripRequest(
  input: TripRequestInsertInput
): Promise<Record<string, unknown>[]> {
  return supabaseFetch<Record<string, unknown>[]>('trip_requests', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      destination_city: input.destination_city,
      travel_month: input.travel_month,
      email: input.email,
      created_at: new Date().toISOString(),
    }),
  });
}
