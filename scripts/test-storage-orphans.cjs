const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Aucune connexion au projet ou au stockage. Simule une API plafonnée à une ligne.
function fixture(failingTable) {
  const removed = [];
  const tables = {
    document_files: [{ id: '1', storage_path: 'fiche.pdf' }, { id: '2', storage_path: 'dossier/bilan.pdf' }],
    instruction_formation_archives: [{ id: '1', storage_bucket: 'documents', storage_path: 'archive.pdf' }],
    compagnies: [{ id: '1', logo_url: 'https://example.org/cartes-identite/logo%20bleu.png?v=1' }],
  };
  const admin = {
    from(name) {
      let after = '';
      return {
        select() { return this; }, order() { return this; }, limit() { return this; },
        gt(field, id) { assert.equal(field, 'id'); after = id; return this; },
        then(resolve) {
          resolve(name === failingTable ? { error: { message: 'offline' } }
            : { data: (tables[name] || []).filter(row => row.id > after).slice(0, 1) });
        },
      };
    },
    storage: {
      from: bucket => ({
        list: async () => ({ data: [] }),
        remove: async paths => {
          removed.push([bucket, paths]);
          return { data: paths.map(name => ({ name })) };
        },
      }),
    },
  };
  const user = {
    auth: { getUser: async () => ({ data: { user: { id: 'admin' } } }) },
    from: () => ({
      select() { return this; }, eq() { return this; }, single() { return { data: { role: 'admin' } }; },
    }),
  };
  const stubs = {
    '@/lib/supabase/server': { createClient: () => user },
    '@/lib/supabase/admin': { createAdminClient: () => admin },
    '@/lib/rate-limit-shared': { rateLimitShared: () => ({ allowed: true }) },
  };
  const code = ts.transpileModule(fs.readFileSync('src/app/api/admin/storage/orphans/route.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const api = {};
  new Function('exports', 'require', code)(api, name => stubs[name] || require(name));
  const items = ['archive.pdf', 'dossier/bilan.pdf', 'obsolete.pdf'].map(path => ({ bucket: 'documents', path }));
  items.push({ bucket: 'cartes-identite', path: 'logo bleu.png' });
  return { api, removed, request: { json: async () => ({ items }) } };
}

test('nettoyage simulé épargne les archives, les pages suivantes et les URL encodées', async () => {
  const { api, removed, request } = fixture();
  assert.equal((await api.DELETE(request)).status, 200);
  assert.deepEqual(removed, [['documents', ['obsolete.pdf']]]);
});

test('aucun inventaire partiel ni suppression en cas de panne de lecture', async () => {
  const { api, removed, request } = fixture('instruction_formation_archives');
  assert.equal((await api.GET()).status, 503);
  assert.equal((await api.DELETE(request)).status, 503);
  assert.deepEqual(removed, []);
});
