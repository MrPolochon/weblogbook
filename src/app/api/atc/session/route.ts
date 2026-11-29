export const dynamic = 'force-dynamic';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { stopAtisIfController } from '@/lib/atis-bot-api';
import { getAtcPositionsForAirport } from '@/lib/atc-positions';
import { CODES_OACI_VALIDES } from '@/lib/aeroports-ptfs';
import { finaliserCloturesEnAttenteSansControleur } from '@/lib/plans-vol/closure';
import { checkAtcAccess, isKnownAtcAirportCode, loadAllAtcAccessRules, loadAtcAccessContext } from '@/lib/atc-grade-restrictions';
import { enforceAtcHandover } from '@/lib/events/atc-handover';
import { ACTIVE_PLANS, OCEANIC_STATIONS, routeStation, stationCode } from '@/lib/cpdlc/policy';

async function notifyCpdlcOnSessionEnd(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  closingSession: { id: string; aeroport: string; position: string },
) {
  try {
    const since = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
    const { data: recentMsgs } = await admin
      .from('cpdlc_messages')
      .select('plan_id, from_station, to_station, body, created_at')
      .or(`assigned_session_id.eq.${closingSession.id},payload->>sender_session_id.eq.${closingSession.id}`)
      .gte('created_at', since)
      .not('plan_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(100);

    const planIds = [...new Set((recentMsgs ?? []).map(m => m.plan_id).filter((id): id is string => Boolean(id)))];
    if (!planIds.length) return;

    const { data: activePlans } = await admin
      .from('plans_vol')
      .select('id, numero_vol, pilote_id, copilote_id, statut, route_ifr')
      .in('id', planIds)
      .in('statut', ACTIVE_PLANS);

    if (!activePlans?.length) return;

    const { data: remainingSessions } = await admin
      .from('atc_sessions')
      .select('id, user_id, aeroport, position, started_at')
      .neq('id', closingSession.id);

    const onlineStations = (remainingSessions ?? []).map(s => ({
      session_id: s.id,
      user_id: s.user_id,
      code: stationCode(s.aeroport),
      position: s.position,
      started_at: s.started_at,
    }));

    const closingBase = stationCode(closingSession.aeroport);
    const closingPos = closingSession.position.trim().toUpperCase().replace(/\s+/g, '');
    const closingCallsign = OCEANIC_STATIONS.has(closingBase) ? `${closingBase}_${closingPos}` : closingBase;

    for (const plan of activePlans) {
      const recipients = [...new Set([plan.pilote_id, plan.copilote_id].filter((v): v is string => Boolean(v)))];
      if (!recipients.length) continue;

      const nextTarget = routeStation(onlineStations, closingBase, false, plan.route_ifr ?? '');
      const nextAuthority = nextTarget
        ? (OCEANIC_STATIONS.has(nextTarget.code)
            ? `${nextTarget.code}_${nextTarget.position.trim().toUpperCase().replace(/\s+/g, '')}`
            : nextTarget.code)
        : null;

      const body = nextAuthority
        ? `NEXT DATA AUTHORITY ${nextAuthority}\nCURRENT DATA AUTHORITY ${nextAuthority}`
        : `CPDLC SERVICE TERMINATED\nCONTACT ${OCEANIC_STATIONS.has(closingBase) ? '136.750' : '122.800'} BY VOICE\nATC STATION CLOSED`;

      await admin.rpc('cpdlc_apply', {
        p_actor: userId,
        p_action: 'send',
        p_data: {
          from_station: closingCallsign,
          to_station: stationCode(plan.numero_vol),
          sender_user_ids: [userId],
          recipient_user_ids: recipients,
          plan_id: plan.id,
          recipient_plan_id: null,
          client_request_id: `close:${closingSession.id}:${plan.id}`,
          kind: 'SYSTEM',
          body,
          status: 'CLEAR',
          response_required: false,
          payload: {
            sender_mode: 'atc',
            recipient_mode: 'pilot',
            airport: nextTarget?.code ?? closingBase,
            sender_session_id: nextTarget?.session_id ?? closingSession.id,
          },
        },
      });
    }
  } catch (err) {
    console.error('[cpdlc] session end notify failed:', err);
  }
}

/**
- POST - Se mettre en service sur une position.
- Règles : une position (aeroport, position) est bloquée tant que le contrôleur
- ne se met pas hors service, sauf relève automatique à l'heure d'une réservation.
- Une réservation active peut provoquer la relève automatique du titulaire précédent.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

    const { data: profile } = await supabase.from('profiles').select('role, atc').eq('id', user.id).single();
    const canAtc = profile?.role === 'admin' || profile?.role === 'atc' || profile?.atc;
    if (!canAtc) return NextResponse.json({ error: 'Accès ATC requis.' }, { status: 403 });

    const body = await request.json();
    const { aeroport, position } = body;
    const ap = String(aeroport || '').toUpperCase();
    const airportOptions = CODES_OACI_VALIDES.has(ap) ? null : (await loadAllAtcAccessRules(createAdminClient())).airportOptions;
    if (!isKnownAtcAirportCode(ap, airportOptions ?? undefined)) {
      return NextResponse.json({ error: 'Aéroport ATC inconnu.' }, { status: 400 });
    }
    const allowedPositions = getAtcPositionsForAirport(ap);
    if (!position || !allowedPositions.includes(String(position))) {
      return NextResponse.json(
        { error: `Position invalide (${allowedPositions.join(', ')}).` },
        { status: 400 },
      );
    }

    const admin = createAdminClient();

    const accessCtx = await loadAtcAccessContext(admin, user.id);
    const access = checkAtcAccess(ap, String(position), accessCtx);
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason }, { status: 403 });
    }

    // Libérer les sessions dont le créneau vient d'être réservé à un autre titulaire.
    await enforceAtcHandover();
    const { data: existing } = await admin.from('atc_sessions').select('id, user_id').eq('aeroport', ap).eq('position', position).maybeSingle();
    if (existing) return NextResponse.json({ error: 'Position déjà prise. Le contrôleur en place doit se mettre hors service.' }, { status: 400 });

    // Un utilisateur ne peut avoir qu'une seule session
    const { data: mySession } = await admin.from('atc_sessions').select('id').eq('user_id', user.id).maybeSingle();
    if (mySession) return NextResponse.json({ error: 'Vous avez déjà une session. Mettez-vous hors service d\'abord.' }, { status: 400 });

    // Insert via admin pour garantir l'atomicité ; la contrainte UNIQUE(aeroport, position) empêche toute prise de position déjà occupée
    const { error } = await admin.from('atc_sessions').insert({ user_id: user.id, aeroport: ap, position: String(position) });
    if (error) {
      if (error.code === '23505') return NextResponse.json({ error: 'Position déjà prise. Le contrôleur en place doit se mettre hors service.' }, { status: 400 });
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('ATC session POST:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    const body = await request.json().catch(() => ({}));
    const admin = createAdminClient();
    const { data: session, error: sessionError } = await admin.from('atc_sessions').select('id, aeroport, position').eq('user_id', user.id).maybeSingle();
    if (sessionError) throw sessionError;
    if (!session) return NextResponse.json({ ok: true, alreadyEnded: true });
    const { data, error } = await admin.rpc('finish_atc_service', { p_session: session.id, p_force: body.force === true });
    if (error?.message.includes('FLIGHTS_HELD')) return NextResponse.json({ error: 'Vous avez encore des plans sous contrôle. Transférez-les ou confirmez la fin de service forcée.', code: 'FLIGHTS_HELD' }, { status: 409 });
    if (error) throw error;
    await notifyCpdlcOnSessionEnd(admin, user.id, session);
    await stopAtisIfController(user.id);
    await finaliserCloturesEnAttenteSansControleur(admin);
    return NextResponse.json(data);
  } catch (error) {
    console.error('ATC service end:', error);
    return NextResponse.json({ error: 'Fin de service indisponible. Réessayez.' }, { status: 503 });
  }
}
