// Never persist credentials, cookies or arbitrary request bodies in the audit trail.
const SECRET = /password|passwd|secret|token|authorization|cookie|api.?key|verification.?code|otp/i;
export function sanitizeAudit(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[profondeur limitée]';
  if (typeof value === 'string') return value.slice(0, 4000);
  if (Array.isArray(value)) return value.slice(0, 100).map(v => sanitizeAudit(v, depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.entries(value).slice(0, 100).map(([key, v]) => [key, SECRET.test(key) ? '[masqué]' : sanitizeAudit(v, depth + 1)]),
  );
  return value;
}

export function auditOutcome(status: number) {
  return status < 400 ? 'success' : status === 401 || status === 403 ? 'denied' : 'failure';
}

const AUDIT_FIELDS = new Set(['id', 'user_id', 'pilote_id', 'cible_pilote_id', 'cible_compagnie_id', 'compagnie_id', 'avion_id', 'type_avion_id', 'licence_id', 'sanction_id', 'vol_id', 'action', 'type', 'type_vol', 'type_sanction', 'cible_type', 'a_vie', 'statut', 'role', 'montant', 'montant_amende', 'duree_jours', 'date_delivrance', 'date_expiration', 'aeroport_depart', 'aeroport_arrivee']);
export async function auditRequestFields(request: Request): Promise<Record<string, unknown>> {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  let body: Record<string, unknown> = {};
  // Bound JSON inspection. Never read multipart attachments or authentication data.
  if (request.headers.get('content-type')?.includes('application/json') && request.body) {
    const reader = request.clone().body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > 16384) return { body_omitted: 'size_limit' };
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed;
    } catch { /* Invalid JSON is handled by the route. */ }
    finally { void reader.cancel().catch(() => {}); }
  }
  return Object.fromEntries(Object.entries({ ...query, ...body }).filter(([key, value]) => AUDIT_FIELDS.has(key) && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null)).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 200) : value]));
}
