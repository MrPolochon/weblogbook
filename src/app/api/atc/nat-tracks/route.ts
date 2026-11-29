export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const VALID_SLOTS = new Set(['COURSE', 'P1', 'P2', 'P3', 'P4']);
const VALID_TRACKS = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']);

async function requireAtcUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from('profiles').select('role, atc').eq('id', user.id).single();
  const canAtc = profile?.role === 'admin' || profile?.role === 'atc' || profile?.atc;
  return canAtc ? user : null;
}

export async function GET() {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('izoc_nat_placements')
      .select('callsign, track_id, slot, fl, selcal, updated_at');

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const placements: Record<string, { trackId: string; slot: string; fl?: string; selcal?: string }> = {};
    for (const row of data ?? []) {
      placements[row.callsign] = {
        trackId: row.track_id,
        slot: row.slot,
        fl: row.fl ?? undefined,
        selcal: row.selcal ?? undefined,
      };
    }

    return NextResponse.json({ placements });
  } catch (e) {
    console.error('NAT tracks GET:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const user = await requireAtcUser();
    if (!user) return NextResponse.json({ error: 'Accès ATC requis' }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const callsign = String(body.callsign || '').toUpperCase().trim().slice(0, 16);
    const trackId = String(body.trackId || '').toUpperCase().trim();
    const slot = String(body.slot || '').toUpperCase().trim();
    const fl = body.fl ? String(body.fl).toUpperCase().trim().slice(0, 8) : null;
    const selcal = body.selcal ? String(body.selcal).toUpperCase().trim().slice(0, 5) : null;

    if (!callsign || !VALID_TRACKS.has(trackId) || !VALID_SLOTS.has(slot)) {
      return NextResponse.json({ error: 'Paramètres invalides' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { error } = await admin.from('izoc_nat_placements').upsert(
      {
        callsign,
        track_id: trackId,
        slot,
        fl,
        selcal,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'callsign' },
    );

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('NAT tracks PUT:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAtcUser();
    if (!user) return NextResponse.json({ error: 'Accès ATC requis' }, { status: 403 });

    const { searchParams } = new URL(request.url);
    const all = searchParams.get('all') === '1';
    const callsign = (searchParams.get('callsign') || '').toUpperCase().trim();

    const admin = createAdminClient();
    if (all) {
      const { error } = await admin.from('izoc_nat_placements').delete().neq('callsign', '');
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    if (!callsign) {
      return NextResponse.json({ error: 'Indicatif manquant' }, { status: 400 });
    }

    const { error } = await admin.from('izoc_nat_placements').delete().eq('callsign', callsign);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('NAT tracks DELETE:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
