const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, dependencies = {}) {
  const m = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', code)(name => dependencies[name] || require(name), m, m.exports);
  return m.exports;
}
const data = load('src/lib/audit-data.ts');
test('JSON inspection preserves the original body and only records approved fields', async () => {
  const body = { pilote_id: 'pilot', montant: 42, password: 'secret', message: 'private', access_token: 'secret' };
  const request = new Request('https://example.test/api/ifsa?token=secret', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.deepEqual(await data.auditRequestFields(request), { pilote_id: 'pilot', montant: 42 });
  assert.deepEqual(await request.json(), body);
});
test('oversized JSON bodies are omitted without consuming the route body', async () => {
  const body = JSON.stringify({ message: 'x'.repeat(20000) });
  const request = new Request('https://example.test/api/ifsa', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  assert.deepEqual(await data.auditRequestFields(request), { body_omitted: 'size_limit' });
  assert.equal(await request.text(), body);
});
test('nested credentials are masked, business identifiers preserved, data bounded', () => {
  const clean = data.sanitizeAudit({ user_id: 'pilot', a_vie: true, before: { password: 'secret', access_token: 'secret', cookies: ['secret'] }, note: 'x'.repeat(5000) });
  assert.equal(clean.user_id, 'pilot');
  assert.equal(clean.a_vie, true);
  assert.equal(clean.before.access_token, '[masqué]');
  assert.equal(clean.before.cookies, '[masqué]');
  assert.equal(clean.before.password, '[masqué]');
  assert.equal(clean.note.length, 4000);
});
function wrapper(events, user = { id: 'actor' }) {
  return load('src/lib/with-activity-audit.ts', {
    '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) },
    '@/lib/activity-log': { logActivity: async e => { events.push(e); } },
    '@/lib/audit-data': data,
  }).withActivityAudit;
}
test('denied requests retain authenticated actor and never persist body or query secrets', async () => {
  const events = [];
  const handler = wrapper(events)(async request => { assert.equal(await request.text(), 'password=secret'); return new Response(null, { status: 403 }); }, 'licences');
  const response = await handler(new Request('https://example.test/api/licences?token=secret', { method: 'POST', body: 'password=secret' }));
  assert.equal(response.status, 403);
  assert.equal(events[0].userId, 'actor');
  assert.equal(events[0].details.outcome, 'denied');
  assert.equal(events[0].targetId, '/api/licences');
  assert.equal(JSON.stringify(events[0].details).includes('secret'), false);
});
test('exceptions are rethrown and recorded as failures; unauthenticated actors remain unknown', async () => {
  const events = [];
  const handler = wrapper(events, null)(async () => { throw new Error('boom'); }, 'notams');
  await assert.rejects(handler(new Request('https://example.test/api/notams', { method: 'DELETE' })), /boom/);
  assert.equal(events[0].details.http_status, 500);
  assert.equal(events[0].details.outcome, 'failure');
  assert.equal(events[0].userId, null);
});
test('successful responses and route parameters pass through without alteration', async () => {
  const events = [], response = new Response('ok', { status: 201 });
  const context = { params: Promise.resolve({ id: 'license' }) };
  const handler = wrapper(events)(async (_, ctx) => { assert.equal(ctx, context); return response; }, 'licences');
  assert.equal(await handler(new Request('https://example.test/api/licences', { method: 'POST' }), context), response);
  assert.equal(events[0].details.outcome, 'success');
});
test('logger resolves missing actor names and snapshots beneficiary without secrets', async () => {
  let inserted;
  const actorId = '76159f14-0aa7-454e-94d4-a1c6a9d35412', pilotId = 'e144cc96-7d16-4ce9-bdf7-7940485bb953';
  const logger = load('src/lib/activity-log.ts', {
    '@/lib/supabase/admin': { createAdminClient: () => ({ from: table => table === 'profiles' ? { select: () => ({ in: async () => ({ data: [{ id: actorId, identifiant: 'admin' }, { id: pilotId, identifiant: 'pilot' }] }) }) } : { insert: async row => { inserted = row; return { error: null }; } } }) },
    'next/headers': { headers: async () => new Headers() },
    '@/lib/audit-data': data,
  });
  await logger.logActivity({ userId: actorId, action: 'create_licence', details: { user_id: pilotId, password: 'secret' } });
  assert.equal(inserted.user_identifiant, 'admin');
  assert.equal(inserted.details.beneficiary.identifiant, 'pilot');
  assert.equal(inserted.details.password, '[masqué]');
});
