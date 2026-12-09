import { NextRequest, NextResponse } from 'next/server';
import { insertTripRequest, isSupabaseConfigured } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      endpoint: 'trip-requests',
      mode: isSupabaseConfigured() ? 'supabase' : 'fallback',
    },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const destination_city =
      typeof body.destination_city === 'string'
        ? body.destination_city.trim()
        : '';
    const travel_month =
      typeof body.travel_month === 'string' ? body.travel_month.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim() : '';

    if (!destination_city || destination_city.length > 120) {
      return NextResponse.json(
        { success: false, error: 'Please enter a destination city.' },
        { status: 400 }
      );
    }

    if (!travel_month || travel_month.length > 60) {
      return NextResponse.json(
        { success: false, error: 'Please select or enter a travel month.' },
        { status: 400 }
      );
    }

    if (!EMAIL_REGEX.test(email) || email.length > 254) {
      return NextResponse.json(
        { success: false, error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    if (isSupabaseConfigured()) {
      const data = await insertTripRequest({
        destination_city,
        travel_month,
        email,
      });

      return NextResponse.json(
        { success: true, mode: 'supabase', data },
        { status: 200 }
      );
    }

    console.log('Trip request submitted (local fallback):', {
      destination_city,
      travel_month,
      email,
    });

    return NextResponse.json(
      {
        success: true,
        mode: 'fallback',
        message: 'Recorded in local fallback mode (no Supabase configured).',
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Error submitting trip request:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to submit trip request.',
      },
      { status: 500 }
    );
  }
}
