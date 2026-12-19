import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { redirect } from 'next/navigation';
import LogsClient from './LogsClient';

export const dynamic = 'force-dynamic';

export default async function AdminLogsPage({ searchParams }: { searchParams: Promise<{ page?: string; actor?: string; action?: string; from?: string; to?: string }> }) {
  const filters = await searchParams;
  const page = Math.max(1, Math.min(10000, Math.floor(Number(filters.page) || 1)));
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (profile?.role !== 'admin') redirect('/logbook');

  const admin = createAdminClient();


  let query = admin.from('activity_logs').select('*', { count: 'exact' });
  if (filters.actor) {
    if (/^[0-9a-f-]{36}$/i.test(filters.actor)) query = query.eq('user_id', filters.actor);
    else {
      const term = filters.actor.trim().replace(/[%_]/g, '').slice(0, 100);
      const { data: authors } = await admin.from('profiles').select('id').ilike('identifiant', `%${term}%`).limit(200);
      query = query.in('user_id', authors?.length ? authors.map(p => p.id) : ['00000000-0000-0000-0000-000000000000']);
    }
  }
  if (filters.action) query = query.eq('action', filters.action.slice(0, 150));
  if (filters.from && /^\d{4}-\d{2}-\d{2}$/.test(filters.from) && Number.isFinite(Date.parse(filters.from))) query = query.gte('created_at', filters.from + 'T00:00:00Z');
  if (filters.to && /^\d{4}-\d{2}-\d{2}$/.test(filters.to) && Number.isFinite(Date.parse(filters.to))) query = query.lte('created_at', filters.to + 'T23:59:59.999Z');
  const { data: rows, count, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).range((page - 1) * 100, page * 100 - 1);
  if (error) throw new Error('Impossible de charger le journal');
  const ids = Array.from(new Set((rows || []).flatMap(l => [l.user_id, l.details?.user_id]).filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))));
  const { data: people } = ids.length ? await admin.from('profiles').select('id, identifiant, role, roblox_username').in('id', ids) : { data: [] };
  const logs = (rows || []).map(l => {
    const actor = people?.find(p => p.id === l.user_id);
    const beneficiary = people?.find(p => p.id === l.details?.user_id);
    return { ...l, user_identifiant: l.user_identifiant || actor?.identifiant || null,
      details: { ...l.details, ...(beneficiary && !l.details?.beneficiary ? { beneficiary } : {}) } };
  });
  const href = (n: number) => '/admin/logs?' + new URLSearchParams({ ...Object.fromEntries(Object.entries(filters).filter(([,v]) => typeof v === 'string')) as Record<string,string>, page: String(n) });
  const input = 'rounded bg-slate-900 border border-slate-700 p-2 text-sm text-slate-200';
  return <div className="space-y-4">
    <form className="flex flex-wrap gap-2" action="/admin/logs">
      <input aria-label="Pseudo ou UUID de l’auteur" className={input} name="actor" defaultValue={filters.actor} placeholder="Pseudo ou UUID de l’auteur" />
      <input aria-label="Action exacte" className={input} name="action" defaultValue={filters.action} placeholder="Action exacte" />
      <label className="text-slate-300 text-sm">Du (UTC) <input className={input} type="date" name="from" defaultValue={filters.from} /></label>
      <label className="text-slate-300 text-sm">Au (UTC) <input className={input} type="date" name="to" defaultValue={filters.to} /></label>
      <button className={input}>Rechercher dans tout l’historique</button>
    </form>
    <LogsClient logs={logs} actionTypes={Array.from(new Set(logs.map(l => l.action))).sort()} />
    <nav className="flex gap-4 text-sky-400" aria-label="Pagination du journal">
      {page > 1 && <a href={href(page - 1)}>Précédent</a>}
      <span className="text-slate-400">Page {page} · {count || 0} événements · heures UTC</span>
      {page * 100 < (count || 0) && <a href={href(page + 1)}>Suivant</a>}
    </nav>
  </div>;
}
