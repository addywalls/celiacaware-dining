import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import {
  dedupeRestaurants,
  normalizeRestaurantRecord,
  type Restaurant,
} from '@/lib/restaurants';
import {
  fetchSupabaseRestaurants,
  isSupabaseConfigured,
} from '@/lib/supabase';

export const dynamic = 'force-dynamic';

function readSampleTriage(): Restaurant[] {
  const filePath = path.join(process.cwd(), 'sample_triage.json');
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const fileContents = fs.readFileSync(filePath, 'utf8');
  const parsed: unknown = JSON.parse(fileContents);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return dedupeRestaurants(parsed.map(normalizeRestaurantRecord));
}

export async function GET() {
  try {
    if (isSupabaseConfigured()) {
      try {
        const rows = await fetchSupabaseRestaurants();
        const normalized = dedupeRestaurants(rows.map(normalizeRestaurantRecord));
        return NextResponse.json(normalized, { status: 200 });
      } catch (supabaseError) {
        console.error(
          'Supabase restaurants query failed, falling back to sample_triage.json:',
          supabaseError
        );
      }
    }

    const fallbackData = readSampleTriage();
    return NextResponse.json(fallbackData, { status: 200 });
  } catch (error) {
    console.error('Error fetching restaurants:', error);
    return NextResponse.json([], { status: 200 });
  }
}
