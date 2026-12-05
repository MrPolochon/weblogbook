const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function load(file, dependencies) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function('require', 'module', 'exports', code)(name => dependencies[name], mod, mod.exports);
  return mod.exports;
}

function route({ user = { id: 'pilot' }, file = { storage_path: 'sop/tokyo.pdf', nom_original: 'Tokyo SOP.pdf' }, error = null, signingError = null } = {}) {
  const calls = [];
  const query = { select() { return this; }, eq() { return this; }, async single() { return { data: file, error }; } };
  const client = { auth: { getUser: async () => ({ data: { user } }) }, from: () => { calls.push('metadata'); return query; } };
  const admin = { storage: { from(bucket) {
    calls.push({ bucket });
    return { async createSignedUrl(path, expiry) { calls.push({ path, expiry }); return { data: signingError ? null : { signedUrl: 'https://storage.test/signed-document' }, error: signingError }; } };
  } } };
  const { GET } = load('src/app/api/documents/download/[id]/route.ts', {
    '@/lib/supabase/server': { createClient: async () => client },
    '@/lib/supabase/admin': { createAdminClient: () => { calls.push('admin'); return admin; } },
    'next/server': { NextResponse: { json: (body, init) => Response.json(body, init), redirect: url => new Response(null, { status: 307, headers: { Location: url } }) } },
  });
  return { calls, get: () => GET(new Request('https://site.test/api/documents/download/test'), { params: Promise.resolve({ id: 'test' }) }) };
}

test('SOP requires authentication before file lookup or signing', async () => {
  const h = route({ user: null });
  assert.equal((await h.get()).status, 401); assert.deepEqual(h.calls, []);
});

test('missing SOP returns 404 and never signs a storage object', async () => {
  const h = route({ file: null, error: { code: 'PGRST116' } });
  assert.equal((await h.get()).status, 404); assert.deepEqual(h.calls, ['metadata']);
});

test('database and storage outages are distinguished from a deleted SOP', async () => {
  const database = route({ file: null, error: { code: '08006' } });
  assert.equal((await database.get()).status, 503);
  assert.deepEqual(database.calls, ['metadata']);
  const storage = route({ signingError: { message: 'Unavailable' } });
  assert.equal((await storage.get()).status, 503);
});

test('each SOP opening generates a fresh signed link with enough time for PDF range requests', async () => {
  const h = route();
  const response = await h.get();
  assert.equal(response.status, 307);
  assert.equal(response.headers.get('Location'), 'https://storage.test/signed-document');
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(h.calls.at(-1), { path: 'sop/tokyo.pdf', expiry: 900 });
});

test('SOP links use document navigation in another tab instead of the Next router', () => {
  const jsx = (type, props) => ({ type, props });
  const { default: DocumentTree } = load('src/components/DocumentTree.tsx', {
    react: { useState: value => [value, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'lucide-react': {},
  });
  const tree = DocumentTree({ sections: [{ id: 'sop', nom: 'SOP', ordre: 0, parent_id: null, document_files: [{ id: 'tokyo', nom_original: 'Tokyo SOP.pdf', taille_bytes: 1000, created_at: '' }] }] });
  const nodes = [];
  function walk(node) {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (typeof node.type === 'function') return walk(node.type(node.props));
    nodes.push(node); walk(node.props?.children);
  }
  walk(tree);
  const link = nodes.find(node => node.props?.href);
  assert.equal(link.type, 'a');
  assert.equal(link.props.href, '/api/documents/download/tokyo');
  assert.equal(link.props.target, '_blank');
  assert.match(link.props.rel, /noopener/);
});
