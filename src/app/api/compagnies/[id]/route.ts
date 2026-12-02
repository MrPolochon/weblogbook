export const dynamic = 'force-dynamic';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';
import { isCoPdg } from '@/lib/co-pdg-utils';

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    if (profile?.role !== 'admin') return NextResponse.json({ error: 'Réservé aux admins' }, { status: 403 });

    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ error: 'Identifiant de compagnie invalide' }, { status: 400 });
    }
    const admin = createAdminClient();
    // A failed dependency cleanup must roll back the entire deletion.
    const { data, error } = await admin.rpc('delete_company_admin', { p_actor: user.id, p_company: id });
    if (error) {
      console.error('Atomic company deletion:', error.code, error.message);
      if (['PGRST202', '42883', '42P01'].includes(error.code)) {
        return NextResponse.json({ error: 'Suppression indisponible : la migration de suppression des compagnies doit être appliquée.' }, { status: 503 });
      }
      if (error.code === '42501') return NextResponse.json({ error: 'Réservé aux admins' }, { status: 403 });
      if (error.code === 'P0001') return NextResponse.json({ error: error.message }, { status: 409 });
      return NextResponse.json({ error: 'La suppression a été annulée. Aucune donnée n’a été supprimée. Réessayez ou contactez le support.' }, { status: 409 });
    }
    if (!data || data.ok !== true) {
      return NextResponse.json({ error: 'La suppression n’a pas pu être confirmée. Rechargez la liste avant de réessayer.' }, { status: 503 });
    }
    return NextResponse.json(data);
  } catch (e) {
    console.error('Compagnie delete error:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    const isAdmin = profile?.role === 'admin';
    
    // Vérifier si l'utilisateur est PDG de cette compagnie
    const admin = createAdminClient();
    const { data: compagnie } = await admin.from('compagnies').select('pdg_id, code_oaci, callsign_telephonie').eq('id', id).single();
    if (!compagnie) return NextResponse.json({ error: 'Compagnie introuvable' }, { status: 404 });
    const isPdg = compagnie?.pdg_id === user.id || await isCoPdg(user.id, id, admin);
    
    if (!isAdmin && !isPdg) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 403 });
    }

    const body = await request.json();
    const { pdg_id, prix_billet_pax, prix_kg_cargo, pourcentage_salaire, code_oaci, callsign_telephonie } = body;

    const updates: Record<string, unknown> = {};

    // Seuls les admins peuvent changer le PDG
    const ancienPdgId = compagnie?.pdg_id;
    if (pdg_id !== undefined && isAdmin) updates.pdg_id = pdg_id;

    // Validation des plages (alignées sur les CHECK en base)
    if (prix_billet_pax !== undefined) {
      const v = Number(prix_billet_pax);
      if (!Number.isFinite(v) || v < 0 || v > 10_000_000) {
        return NextResponse.json({ error: 'prix_billet_pax doit être entre 0 et 10 000 000' }, { status: 400 });
      }
      updates.prix_billet_pax = Math.round(v * 100) / 100;
    }
    if (prix_kg_cargo !== undefined) {
      const v = Number(prix_kg_cargo);
      if (!Number.isFinite(v) || v < 0 || v > 1_000_000) {
        return NextResponse.json({ error: 'prix_kg_cargo doit être entre 0 et 1 000 000' }, { status: 400 });
      }
      updates.prix_kg_cargo = Math.round(v * 100) / 100;
    }
    if (pourcentage_salaire !== undefined) {
      const v = Number(pourcentage_salaire);
      if (!Number.isFinite(v) || v < 0 || v > 100) {
        return NextResponse.json({ error: 'pourcentage_salaire doit être entre 0 et 100' }, { status: 400 });
      }
      updates.pourcentage_salaire = Math.round(v);
    }

    // Les deux valeurs actives ne changent que dans la décision atomique IFSA.
    let identityRequest = null;
    if (code_oaci !== undefined || callsign_telephonie !== undefined) {
      if ((code_oaci !== undefined && code_oaci !== null && typeof code_oaci !== 'string')
        || (callsign_telephonie !== undefined && callsign_telephonie !== null && typeof callsign_telephonie !== 'string')) {
        return NextResponse.json({ error: 'Identité radio invalide' }, { status: 400 });
      }
      const code = code_oaci === undefined ? compagnie.code_oaci : (code_oaci || '').trim().toUpperCase() || null;
      const radio = callsign_telephonie === undefined ? compagnie.callsign_telephonie : (callsign_telephonie || '').trim().toUpperCase().replace(/\s+/g, ' ') || null;
      if (code !== compagnie.code_oaci || radio !== compagnie.callsign_telephonie) {
        if (!code || !/^[A-Z]{3}$/.test(code) || !radio || radio.length > 30 || !/^[A-Z]+( [A-Z]+)?$/.test(radio)) {
          return NextResponse.json({ error: 'Code OACI : trois lettres. Radiophonie : un ou deux mots sans chiffres, au maximum 30 caractères.' }, { status: 400 });
        }
        const result = await admin.rpc('demander_identite_compagnie', {
          p_compagnie_id: id, p_acteur_id: user.id, p_code: code, p_telephonie: radio,
        });
        if (result.error) return NextResponse.json({ error: result.error.message }, { status: result.error.code === '42501' ? 403 : 409 });
        if (!result.data?.inchangee) identityRequest = result.data;
      }
    }

    const query = admin.from('compagnies');
    const { data, error } = Object.keys(updates).length > 0
      ? await query.update(updates).eq('id', id).select().single()
      : await query.select('*').eq('id', id).single();

    if (error) return NextResponse.json({ error: 'Erreur lors de la mise à jour' }, { status: 400 });

    // Transferer les cheques compagnie non encaisses au nouveau PDG
    if (pdg_id && ancienPdgId && pdg_id !== ancienPdgId) {
      const { data: chequesNonEncaisses } = await admin.from('messages')
        .select('id')
        .eq('destinataire_id', ancienPdgId)
        .eq('cheque_encaisse', false)
        .in('type_message', ['cheque_revenu_compagnie']);

      if (chequesNonEncaisses && chequesNonEncaisses.length > 0) {
        const ids = chequesNonEncaisses.map(c => c.id);
        await admin.from('messages')
          .update({ destinataire_id: pdg_id })
          .in('id', ids);
      }
    }

    return NextResponse.json({ ...data, identity_request: identityRequest });
  } catch (e) {
    console.error('Compagnie update error:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

    const { data, error } = await supabase.from('compagnies')
      .select('*, profiles!compagnies_pdg_id_fkey(identifiant)')
      .eq('id', id)
      .single();

    if (error) return NextResponse.json({ error: 'Erreur lors du chargement' }, { status: 400 });
    return NextResponse.json(data);
  } catch (e) {
    console.error('Compagnie GET:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
