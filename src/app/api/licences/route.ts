import { withActivityAudit } from '@/lib/with-activity-audit';
export const dynamic = 'force-dynamic';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { logActivity } from '@/lib/activity-log';
import { ALL_LICENCE_TYPES, isComLicenceType } from '@/lib/licence-types';
import { isInstructionTitreType, canGrantInstructionTitreType } from '@/lib/licence-titres-instruction';

const TYPES_VALIDES = ALL_LICENCE_TYPES as readonly string[];
const TYPE_QUALIFICATION_TYPE = 'Qualification Type';

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('user_id');

    const { data: profile } = await supabase.from('profiles').select('role, ifsa').eq('id', user.id).single();
    const canManageLicences = profile?.role === 'admin' || profile?.ifsa;

    let targetUserId = user.id;
    if (userId && canManageLicences) {
      targetUserId = userId;
    } else if (userId && userId !== user.id) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 403 });
    }

    // Admin/IFSA : admin client pour contourner RLS ; sinon supabase
    const client = canManageLicences ? createAdminClient() : supabase;
    const { data, error } = await client
      .from('licences_qualifications')
      .select('id, type, type_avion_id, langue, date_delivrance, date_expiration, a_vie, note, created_at, types_avion(nom, constructeur)')
      .eq('user_id', targetUserId)
      .order('created_at', { ascending: false });

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ data: data || [] });
  } catch (e) {
    console.error('Licences GET:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

async function handlePOST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

    const { data: profile } = await supabase.from('profiles').select('role, ifsa').eq('id', user.id).single();
    if (!profile) return NextResponse.json({ error: 'Profil introuvable' }, { status: 403 });

    const body = await request.json();
    const { user_id, type, type_avion_id, langue, date_delivrance, date_expiration, a_vie, note, double_confirm_instruction_titre } = body;

    if (!type || !TYPES_VALIDES.includes(String(type).trim())) {
      return NextResponse.json({ error: 'Type de licence invalide' }, { status: 400 });
    }
    const typeStr = String(type).trim();

    if (!user_id) return NextResponse.json({ error: 'user_id requis' }, { status: 400 });

    const admin = createAdminClient();
    if (isInstructionTitreType(typeStr)) {
      const can = await canGrantInstructionTitreType(
        admin,
        user.id,
        profile?.role,
        profile?.ifsa,
        typeStr,
      );
      if (!can) {
        return NextResponse.json(
          {
            error:
              'Les titres FI, FE, ATC FI et ATC FE ne peuvent être délivrés que par un administrateur ou un titulaire FE (pour FI/FE) / ATC FE (pour ATC FI / ATC FE).',
          },
          { status: 403 },
        );
      }
      if (double_confirm_instruction_titre !== true) {
        return NextResponse.json(
          { error: 'Double confirmation requise pour délivrer ce titre (double_confirm_instruction_titre: true).' },
          { status: 400 },
        );
      }
    } else {
      if (!profile?.ifsa && profile?.role !== 'admin') {
        return NextResponse.json({ error: 'Réservé aux admins et agents IFSA' }, { status: 403 });
      }
    }

    const { data: targetUser } = await admin.from('profiles').select('id').eq('id', user_id).single();
    if (!targetUser) return NextResponse.json({ error: 'Utilisateur introuvable' }, { status: 400 });

    const row: any = {
      user_id: targetUser.id,
      type: typeStr,
      a_vie: Boolean(a_vie),
      created_by: user.id,
    };

    if (typeStr === TYPE_QUALIFICATION_TYPE) {
      if (!type_avion_id) return NextResponse.json({ error: 'type_avion_id requis pour Qualification Type' }, { status: 400 });
      row.type_avion_id = type_avion_id;
    } else {
      row.type_avion_id = null;
    }

    if (isComLicenceType(typeStr)) {
      if (!langue || !String(langue).trim()) return NextResponse.json({ error: 'langue requise pour COM' }, { status: 400 });
      row.langue = String(langue).trim();
    } else {
      row.langue = null;
    }

    if (date_delivrance) {
      row.date_delivrance = String(date_delivrance);
    }

    if (date_expiration && !a_vie) {
      row.date_expiration = String(date_expiration);
    } else if (a_vie) {
      row.date_expiration = null;
    }

    if (note) {
      row.note = String(note).trim();
    }

    const { data, error } = await admin.from('licences_qualifications').insert(row).select('*').single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await logActivity({ userId: user.id, action: 'create_licence', targetType: 'licence', targetId: data.id, request, details: { type, user_id, a_vie, after: data, outcome: 'success' } });
    return NextResponse.json({ ok: true, id: data.id });
  } catch (e) {
    console.error('Licences POST:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export const POST = withActivityAudit(handlePOST, 'licences');
