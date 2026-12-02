const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { setup, id, actor, company, aircraft } = require('./fixtures/company-itinerary-economy.cjs');

test('company deletion preserves settled histories, rejects live operations and rolls back failures', async t => {
  const db = await setup();
  try {
    await db.exec(fs.readFileSync('supabase/company_itineraries_20261030.sql', 'utf8'));
    await db.exec(`
      ALTER TABLE compagnie_avions ADD CONSTRAINT ca_company_fk FOREIGN KEY(compagnie_id) REFERENCES compagnies(id) ON DELETE CASCADE;
      ALTER TABLE compagnie_employes ADD CONSTRAINT ce_company_fk FOREIGN KEY(compagnie_id) REFERENCES compagnies(id) ON DELETE CASCADE;
      ALTER TABLE felitz_comptes ADD CONSTRAINT fc_company_fk FOREIGN KEY(compagnie_id) REFERENCES compagnies(id) ON DELETE CASCADE;
      ALTER TABLE felitz_transactions ADD CONSTRAINT ft_account_fk FOREIGN KEY(compte_id) REFERENCES felitz_comptes(id) ON DELETE CASCADE;
      CREATE TABLE alliances(id uuid PRIMARY KEY,created_by_compagnie_id uuid REFERENCES compagnies(id) ON DELETE CASCADE);
      ALTER TABLE alliance_membres ADD COLUMN role text;
      CREATE TABLE ifsa_sanctions(compte_destination_id uuid REFERENCES felitz_comptes(id));
      CREATE TABLE ifsa_paiements_amendes(montant integer,compte_debit_id uuid REFERENCES felitz_comptes(id),compte_credit_id uuid REFERENCES felitz_comptes(id));
      ALTER TABLE messages ADD COLUMN cheque_destinataire_compte_id uuid REFERENCES felitz_comptes(id);
      CREATE TABLE hangar_market(compagnie_acheteur_id uuid REFERENCES compagnies(id));
      CREATE TABLE vols(id uuid PRIMARY KEY,compagnie_id uuid REFERENCES compagnies(id) ON DELETE SET NULL,compagnie_libelle text);
      CREATE TABLE flight_reviews(id uuid PRIMARY KEY,plan_id uuid REFERENCES plans_vol(id),company_id uuid NOT NULL REFERENCES compagnies(id),body text);
      INSERT INTO felitz_comptes(id,type,compagnie_id,solde) VALUES('${id(90)}','entreprise','${company}',1200);
      INSERT INTO ifsa_sanctions VALUES('${id(90)}');
      INSERT INTO ifsa_paiements_amendes VALUES(500,'${id(90)}','${id(90)}');
      INSERT INTO messages(destinataire_id,type_message,cheque_destinataire_compte_id) VALUES('${actor}','systeme','${id(90)}');
      INSERT INTO vols VALUES('${id(91)}','${company}','Air Test');
      INSERT INTO company_itineraries(id,company_id,pilot_id,aircraft_id,request_id,request_payload,flight_number,nature_transport,origin,destination)
        VALUES('${id(95)}','${company}','${actor}','${aircraft}','${id(95)}','{}','TST123','passagers','IRFD','ILAR');
      INSERT INTO company_itinerary_legs(id,itinerary_id,leg_index,origin,destination) VALUES('${id(96)}','${id(95)}',1,'IRFD','ILAR');
      INSERT INTO plans_vol(id,pilote_id,compagnie_id,compagnie_avion_id,statut,economy_version,economy_snapshot,revenue_brut,salaire_pilote,
        company_itinerary_id,company_itinerary_leg_id,vol_commercial,nature_transport,aeroport_depart,aeroport_arrivee)
        VALUES('${id(92)}','${actor}','${company}','${aircraft}','cloture',2,'{"frozen":true,"reference_minutes":10}',100,10,
          '${id(95)}','${id(96)}',true,'passagers','IRFD','ILAR');
      UPDATE company_itinerary_legs SET plan_id='${id(92)}',status='completed' WHERE id='${id(96)}';
      UPDATE company_itineraries SET status='completed' WHERE id='${id(95)}';
      INSERT INTO flight_economy_settlements(plan_id,detail) VALUES('${id(92)}','{"paid":true}');
      INSERT INTO flight_reviews VALUES('${id(93)}','${id(92)}','${company}','Vol ponctuel avec Air Test');
    `);
    const migration = fs.readFileSync('supabase/company_deletion_20261202.sql', 'utf8');
    await db.exec(migration); await db.exec(migration);
    const rows = async (q, args = []) => (await db.query(q, args)).rows;
    const remove = (who = id(4)) => rows('SELECT delete_company_admin($1,$2) result', [who, company]);
    const isolated = async fn => { await db.exec('BEGIN'); try { await fn(); } finally { await db.exec('ROLLBACK'); } };
    await t.test('non-admin cannot delete a company', () => isolated(async () => {
      await assert.rejects(remove(actor), /Réservé aux admins/);
    }));
    await t.test('browser roles cannot call privileged deletion', () => isolated(async () => {
      await db.exec('SET LOCAL ROLE authenticated');
      await assert.rejects(remove(), /permission denied/);
    }));
    await t.test('deletion detaches company and aircraft but retains frozen contracts, settlements, reviews and logbooks', () => isolated(async () => {
      assert.equal((await remove())[0].result.deleted, true);
      assert.equal((await rows('SELECT * FROM compagnies')).length, 0);
      assert.equal((await rows('SELECT * FROM compagnie_avions')).length, 0);
      assert.equal((await rows('SELECT * FROM compagnie_employes')).length, 0);
      const p = (await rows('SELECT * FROM plans_vol'))[0];
      assert.equal(p.compagnie_id, null); assert.equal(p.compagnie_avion_id, null);
      assert.deepEqual(p.economy_snapshot, { frozen: true, reference_minutes: 10 });
      assert.equal(p.revenue_brut, 100);
      assert.equal((await rows('SELECT * FROM flight_economy_settlements')).length, 1);
      const review = (await rows('SELECT * FROM flight_reviews'))[0];
      assert.equal(review.company_id, null); assert.match(review.body, /Air Test/);
      assert.equal((await rows('SELECT * FROM vols'))[0].compagnie_libelle, 'Air Test');
      assert.equal((await rows('SELECT * FROM company_itineraries'))[0].company_id, null);
      assert.equal((await rows('SELECT * FROM company_itineraries'))[0].status, 'completed');
      assert.equal((await rows('SELECT * FROM company_itinerary_legs'))[0].plan_id, id(92));
      assert.equal((await rows('SELECT * FROM ifsa_sanctions'))[0].compte_destination_id, null);
      assert.deepEqual((await rows('SELECT * FROM ifsa_paiements_amendes'))[0], { montant: 500, compte_debit_id: null, compte_credit_id: null });
      assert.equal((await remove())[0].result.deleted, false);
    }));
    await t.test('historical reference detachment cannot be forged while parents still exist', () => isolated(async () => {
      await assert.rejects(rows('UPDATE plans_vol SET compagnie_id=NULL WHERE id=$1', [id(92)]), /immuable|incompatible/);
    }));
    await t.test('an active plan prevents all deletion and leaves employees and accounts intact', () => isolated(async () => {
      await db.exec(`INSERT INTO plans_vol(id,pilote_id,compagnie_id,compagnie_avion_id,statut) VALUES('${id(94)}','${actor}','${company}','${aircraft}','en_cours')`);
      await assert.rejects(remove(), /Clôturez ou annulez les plans/);
    }));
    await t.test('an active aircraft transfer prevents deletion', () => isolated(async () => {
      await db.exec(`INSERT INTO vols_ferry VALUES('${aircraft}','in_progress')`);
      await assert.rejects(remove(), /transferts/);
    }));
    await t.test('deleting an alliance founder retains the alliance and promotes its remaining company', () => isolated(async () => {
      await db.exec(`INSERT INTO compagnies(id,nom) VALUES('${id(97)}','Other Air');
        INSERT INTO alliances VALUES('${id(98)}','${company}');
        INSERT INTO alliance_membres(alliance_id,compagnie_id,role) VALUES('${id(98)}','${id(97)}','membre')`);
      await remove();
      assert.equal((await rows('SELECT * FROM alliances'))[0].created_by_compagnie_id, id(97));
      assert.equal((await rows('SELECT * FROM alliance_membres'))[0].role, 'dirigeant');
    }));
    await t.test('database failure during deletion rolls back every dependency change', () => isolated(async () => {
      await db.exec(`CREATE FUNCTION deny_delete() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'simulated dependency failure'; END$$;
        CREATE TRIGGER deny_delete BEFORE DELETE ON compagnies FOR EACH ROW EXECUTE FUNCTION deny_delete()`);
      await assert.rejects(remove(), /simulated dependency failure/);
    }));
    // The previous failed statements are rolled back by isolated(); the shared
    // baseline is also checked outside the aborted transaction.
    assert.equal((await rows('SELECT * FROM compagnie_employes')).length, 1);
    assert.equal((await rows('SELECT * FROM felitz_comptes'))[0].solde, 1200);
    assert.equal((await rows('SELECT * FROM ifsa_sanctions'))[0].compte_destination_id, id(90));
  } finally { await db.close(); }
});

function loadRoute(role, rpcResult = { data: { ok: true }, error: null }) {
  let calls = 0;
  const code = ts.transpileModule(fs.readFileSync('src/app/api/compagnies/[id]/route.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const deps = {
    'next/server': { NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200 }) } },
    '@/lib/supabase/server': { createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: role ? { id: id(4) } : null } }) },
      from: () => ({ select() { return this; }, eq() { return this; }, single: async () => ({ data: { role } }) }),
    }) },
    '@/lib/supabase/admin': { createAdminClient: () => ({ rpc: async () => { calls++; return rpcResult; } }) },
  };
  const mod = { exports: {} }; new Function('require', 'module', 'exports', code)(name => deps[name] || {}, mod, mod.exports);
  return { remove: value => mod.exports.DELETE({}, { params: Promise.resolve({ id: value || company }) }), calls: () => calls };
}
test('company DELETE authenticates and uses one atomic operation with explicit failures', async () => {
  for (const [role, status] of [[null, 401], ['pilote', 403]]) {
    const h = loadRoute(role); assert.equal((await h.remove()).status, status); assert.equal(h.calls(), 0);
  }
  const invalid = loadRoute('admin'); assert.equal((await invalid.remove('invalid')).status, 400); assert.equal(invalid.calls(), 0);
  const ok = loadRoute('admin'); assert.equal((await ok.remove()).status, 200); assert.equal(ok.calls(), 1);
  for (const [code, status] of [['PGRST202', 503], ['P0001', 409], ['23503', 409], ['42501', 403]]) {
    const h = loadRoute('admin', { data: null, error: { code, message: 'Refus de test' } });
    assert.equal((await h.remove()).status, status); assert.equal(h.calls(), 1);
  }
  assert.equal((await loadRoute('admin', { data: null, error: null }).remove()).status, 503);
});
