import { withActivityAudit } from '@/lib/with-activity-audit';
export const dynamic = 'force-dynamic';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';

async function handleDELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    const { data: profile } = await supabase.from('profiles').select('role, ifsa').eq('id', user.id).single();
    if (profile?.role !== 'admin' && !profile?.ifsa) return NextResponse.json({ error: 'Réservé aux admins et agents IFSA' }, { status: 403 });

    const admin = createAdminClient();
    const { error } = await admin.from('notams').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('notams DELETE:', e);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}

export const DELETE = withActivityAudit(handleDELETE, 'notams');
