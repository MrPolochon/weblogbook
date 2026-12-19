import { createAdminClient } from '@/lib/supabase/admin';
import { headers } from 'next/headers';
import { sanitizeAudit } from '@/lib/audit-data';

export interface LogEntry {
  userId?: string | null;
  userIdentifiant?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ip?: string | null;
  request?: Request;
}

export async function logActivity(entry: LogEntry): Promise<void> {
  try {
    const admin = createAdminClient();
    const ids = [entry.userId, entry.details?.user_id].filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));
    const { data: profiles } = ids.length ? await admin.from('profiles').select('id, identifiant, role, roblox_username').in('id', ids) : { data: [] };
    const actor = profiles?.find(p => p.id === entry.userId);
    const beneficiary = profiles?.find(p => p.id === entry.details?.user_id);
    let context: Record<string, unknown> = {};
    let ip = entry.ip;
    try {
      const h = entry.request?.headers ?? await headers();
      ip ??= h.get('x-forwarded-for')?.split(',')[0].trim() || h.get('x-real-ip');
      context = { user_agent: h.get('user-agent'), deployment_request_id: h.get('x-vercel-id') };
      if (entry.request) Object.assign(context, { method: entry.request.method, path: new URL(entry.request.url).pathname });
    } catch { /* Jobs outside a request have no HTTP context. */ }
    const { error } = await admin.from('activity_logs').insert({
      user_id: entry.userId || null,
      user_identifiant: actor?.identifiant || entry.userIdentifiant || null,
      action: entry.action,
      target_type: entry.targetType || null,
      target_id: entry.targetId || null,
      details: sanitizeAudit({ ...entry.details, actor: actor || { id: entry.userId || null }, beneficiary: beneficiary || null, context }),
      ip: ip || null,
    });
    if (error) console.error('[activity-log] Insert failed:', error.code);
  } catch (e) {
    console.error('[activity-log] Failed to log:', e);
  }
}

export function getClientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const real = request.headers.get('x-real-ip');
  if (real) return real;
  return null;
}
