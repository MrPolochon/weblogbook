import { withActivityAudit } from '@/lib/with-activity-audit';
export const dynamic = 'force-dynamic';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse, NextRequest } from 'next/server';

/**
 * PATCH - Met à jour la config site (admin uniquement)
 */
async function handlePATCH(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 });

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    if (profile?.role !== 'admin') return NextResponse.json({ error: 'Réservé aux admins' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const login_admin_only = typeof body.login_admin_only === 'boolean' ? body.login_admin_only : undefined;
    if (login_admin_only === undefined) {
      return NextResponse.json({ error: 'login_admin_only (boolean) requis' }, { status: 400 });
    }

    const admin = createAdminClient();
    // Upsert pour créer la ligne si elle n'existe pas (id=1)
    const { error } = await admin
      .from('site_config')
      .upsert({ id: 1, login_admin_only }, { onConflict: 'id' });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    return NextResponse.json({ ok: true, login_admin_only });
  } catch (e) {
    console.error('[admin/site-config]', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export const PATCH = withActivityAudit(handlePATCH, 'admin');
