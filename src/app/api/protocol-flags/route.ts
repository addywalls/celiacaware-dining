import { NextRequest, NextResponse } from 'next/server';
import { insertProtocolFlag, isSupabaseConfigured } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      endpoint: 'protocol-flags',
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

    const rawNote = typeof body.note === 'string' ? body.note.trim() : '';
    const restaurant_id =
      typeof body.restaurant_id === 'string' ? body.restaurant_id.trim() : null;
    const google_place_id =
      typeof body.google_place_id === 'string'
        ? body.google_place_id.trim()
        : null;
    const restaurant_name =
      typeof body.restaurant_name === 'string'
        ? body.restaurant_name.trim()
        : null;

    if (!rawNote) {
      return NextResponse.json(
        { success: false, error: 'Please describe the protocol change.' },
        { status: 400 }
      );
    }

    if (rawNote.length > 2000) {
      return NextResponse.json(
        { success: false, error: 'Protocol note must be 2000 characters or less.' },
        { status: 400 }
      );
    }

    if (isSupabaseConfigured()) {
      const data = await insertProtocolFlag({
        restaurant_id,
        google_place_id,
        restaurant_name,
        note: rawNote,
      });

      return NextResponse.json(
        { success: true, mode: 'supabase', data },
        { status: 200 }
      );
    }

    console.log('Protocol flag submitted (local fallback):', {
      restaurant_id,
      google_place_id,
      restaurant_name,
      note: rawNote,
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
    console.error('Error submitting protocol flag:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to submit protocol flag.',
      },
      { status: 500 }
    );
  }
}
