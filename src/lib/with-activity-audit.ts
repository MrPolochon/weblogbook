import { createClient } from '@/lib/supabase/server';
import { logActivity } from '@/lib/activity-log';
import { auditOutcome, auditRequestFields } from '@/lib/audit-data';

/** Request outcome, separate from business events: a 2xx means the handler accepted
 * the request, not necessarily that an asynchronous business operation completed. */
export function withActivityAudit<A extends [Request, ...any[]]>(
  handler: (...args: A) => Promise<Response | undefined>, resource: string,
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    const request = args[0];
    const started = Date.now();
    const fields = await auditRequestFields(request);
    let userId: string | null = null;
    try {
      const client = await createClient();
      const { data } = await client.auth.getUser();
      userId = data.user?.id ?? null;
    } catch { /* The handler retains its own authentication checks. */ }
    let status = 500;
    try {
      const response = await handler(...args) ?? Response.json({ error: 'Erreur serveur' }, { status: 500 });
      status = response.status;
      return response;
    } finally {
      await logActivity({ userId, request, action: `request_${request.method.toLowerCase()}_${resource}`, targetType: resource,
        targetId: new URL(request.url).pathname,
        details: { ...fields, user_id: fields.user_id || fields.pilote_id || fields.cible_pilote_id, event_kind: 'request', outcome: auditOutcome(status), http_status: status, duration_ms: Date.now() - started },
      });
    }
  };
}
