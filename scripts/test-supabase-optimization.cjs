const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

const migrations = [
  'supabase/migrations/20261213182233_optimize_access_policies.sql',
  'supabase/migrations/20261213182530_restrict_rpc_permissions.sql',
  'supabase/migrations/20261213182602_index_foreign_keys.sql',
  'supabase/migrations/20261213182944_restrict_maintenance_privileges.sql',
].map(path => fs.readFileSync(path, 'utf8'));

test('optimisation Supabase, isolation par rôle et réapplication sans doublon', async () => {
  const db = new PGlite();
  const admin = '00000000-0000-0000-0000-000000000001';
  const pilot = '00000000-0000-0000-0000-000000000002';
  const value = async sql => Object.values((await db.query(sql)).rows[0])[0];
  const signed = async id => {
    await db.exec('RESET ROLE');
    await db.query("SELECT set_config('test.member', $1, false)", [id]);
    await db.exec('SET ROLE authenticated');
  };
  try {
    await db.exec(`
      CREATE ROLE authenticated;
      CREATE ROLE anon;
      CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth TO authenticated, anon;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
        AS $$ SELECT nullif(current_setting('test.member', true), '')::uuid $$;
      CREATE TABLE profiles(id uuid PRIMARY KEY, identifiant text, role text);
      INSERT INTO profiles VALUES ('${admin}','responsable','admin'), ('${pilot}','pilote','pilote');
      GRANT SELECT ON profiles TO authenticated;
      CREATE FUNCTION is_admin() RETURNS boolean STABLE LANGUAGE sql AS $$
        SELECT EXISTS(SELECT FROM profiles WHERE id=auth.uid() AND role='admin')
      $$;

      CREATE TABLE messages(id int PRIMARY KEY, owner_id uuid, title text);
      INSERT INTO messages VALUES (1, '${admin}', 'A'), (2, '${pilot}', 'B');
      ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE, DELETE ON messages TO authenticated;
      CREATE POLICY admin_all ON messages FOR ALL TO authenticated USING (is_admin());
      CREATE POLICY own_read ON messages FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));
      CREATE POLICY own_insert ON messages FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
      CREATE POLICY own_update ON messages FOR UPDATE TO authenticated
        USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid() AND title <> 'blocked');
      CREATE POLICY unchanged ON messages AS RESTRICTIVE FOR SELECT TO authenticated USING (id <> 99);

      CREATE TABLE site_calendar_events(id int);
      INSERT INTO site_calendar_events VALUES (1);
      ALTER TABLE site_calendar_events ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT ON site_calendar_events TO anon, authenticated;
      CREATE POLICY site_calendar_select_all ON site_calendar_events FOR SELECT TO anon, authenticated USING (true);
      CREATE POLICY site_calendar_admin_write ON site_calendar_events FOR ALL TO authenticated USING (is_admin());
      CREATE TABLE account_badges(id int);
      ALTER TABLE account_badges ENABLE ROW LEVEL SECURITY;
      GRANT ALL ON account_badges TO anon, authenticated, service_role;

      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
      CREATE SEQUENCE numero;
      CREATE TABLE support_tickets (id int, user_id uuid REFERENCES profiles);
      CREATE TABLE aeroports (id int PRIMARY KEY);
      CREATE INDEX idx_aeroports_code ON aeroports(id);
      CREATE TABLE cartes_identite (user_id uuid UNIQUE, photo text);
      CREATE INDEX idx_cartes_identite_user ON cartes_identite(photo);
      CREATE FUNCTION get_classement_pilotes() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$;
      CREATE FUNCTION has_atc_online(text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION guard_major_event_plan() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
        AS $$ BEGIN NEW.title := upper(NEW.title); RETURN NEW; END $$;
      CREATE TRIGGER fill_title BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION guard_major_event_plan();
      CREATE FUNCTION transferer_propriete(text,uuid,uuid,boolean,text,boolean)
      RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
      BEGIN
        IF auth.uid() IS DISTINCT FROM $2 OR NOT $4 OR $5 <> 'oui' OR NOT $6 THEN
          RAISE EXCEPTION 'Propriétaire et confirmations requis';
        END IF;
      END $$;
    `);
    await db.exec(fs.readFileSync('supabase/tribunal_bulletins_20261006.sql', 'utf8'));

    async function verifyPolicies() {
      await signed(pilot);
      assert.equal(await value('SELECT count(*) FROM messages'), 1);
      await db.exec("UPDATE messages SET title='ok' WHERE id=2");
      await assert.rejects(db.exec("UPDATE messages SET title='blocked' WHERE id=2"), /row-level security/);
      await assert.rejects(db.exec(`UPDATE messages SET owner_id='${admin}' WHERE id=2`), /row-level security/);
      assert.equal((await db.query('DELETE FROM messages RETURNING id')).rows.length, 0);
      await assert.rejects(db.exec('INSERT INTO site_calendar_events VALUES (2)'), /row-level security/);
      await signed(admin);
      assert.equal(await value('SELECT count(*) FROM messages'), 2);
      await db.exec("UPDATE messages SET title='blocked' WHERE id=1");
      await db.exec('SET ROLE anon');
      assert.equal(await value('SELECT count(*) FROM site_calendar_events'), 1);
      await assert.rejects(db.exec('INSERT INTO site_calendar_events VALUES (3)'), /row-level security/);
      await db.exec('RESET ROLE');
    }

    await verifyPolicies();
    for (let pass = 0; pass < 2; pass++) {
      for (const sql of migrations) await db.exec('BEGIN;\n' + sql + '\nCOMMIT;');
      await verifyPolicies();
      assert.equal(await value("SELECT count(*) FROM pg_policies WHERE tablename='messages' AND permissive='PERMISSIVE'"), 4);
      assert.equal(await value("SELECT count(*) FROM pg_policies WHERE tablename='messages' AND permissive='RESTRICTIVE'"), 1);
      assert.equal(await value("SELECT count(*) FROM pg_indexes WHERE tablename='support_tickets' AND indexname LIKE 'fk_%'"), 1);
      assert.equal(await value("SELECT to_regclass('idx_aeroports_code') IS NULL"), true);
      assert.equal(await value("SELECT to_regclass('idx_cartes_identite_user') IS NOT NULL"), true);
      assert.equal(await value("SELECT has_table_privilege('authenticated','account_badges','TRUNCATE')"), false);
      assert.equal(await value("SELECT has_table_privilege('service_role','account_badges','INSERT')"), true);
      assert.equal(await value("SELECT has_function_privilege('anon','public.transferer_propriete(text,uuid,uuid,boolean,text,boolean)','EXECUTE')"), false);
      assert.equal(await value("SELECT has_function_privilege('authenticated','public.get_classement_pilotes()','EXECUTE')"), false);
      assert.equal(await value("SELECT has_function_privilege('service_role','public.get_classement_pilotes()','EXECUTE')"), true);
      assert.equal(await value("SELECT has_schema_privilege('anon','ptfs_internal','USAGE')"), false);
      assert.equal(await value("SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosecdef AND has_function_privilege('authenticated',oid,'EXECUTE')"), 0);
      assert.equal(await value("SELECT proconfig IS NOT NULL FROM pg_proc WHERE proname='has_atc_online'"), true);
      const expr = await value("SELECT qual FROM pg_policies WHERE tablename='messages' AND cmd='SELECT' AND permissive='PERMISSIVE'");
      assert.match(expr, /SELECT auth.uid\(\)/);
      assert.doesNotMatch(expr, /SELECT\s*\(\s*SELECT auth.uid/);
    }
    await db.exec('CREATE TABLE future_table(id serial)');
    for (const name of ['support_tickets', 'future_table']) {
      for (const role of ['anon', 'authenticated']) {
        assert.equal(await value(`SELECT has_table_privilege('${role}','${name}','TRUNCATE,TRIGGER,REFERENCES')`), false);
        assert.equal(await value(`SELECT has_table_privilege('${role}','${name}','INSERT')`), true);
      }
      assert.equal(await value(`SELECT has_table_privilege('service_role','${name}','TRUNCATE')`), true);
    }
    for (const seq of ['numero', 'future_table_id_seq']) {
      assert.equal(await value(`SELECT has_sequence_privilege('authenticated','${seq}','UPDATE')`), false);
      assert.equal(await value(`SELECT has_sequence_privilege('service_role','${seq}','UPDATE')`), true);
    }
    await signed(pilot);
    await db.exec('INSERT INTO future_table DEFAULT VALUES');
    await assert.rejects(db.exec('TRUNCATE future_table'), /permission denied/);
    await assert.rejects(db.query("SELECT setval('numero',1)"), /permission denied/);
    const publish = "SELECT publish_tribunal_bulletin('Bulletin test','Information','Information du jour')";
    const transfer = `SELECT transferer_propriete('compagnie','${admin}','${pilot}',true,'oui',true)`;
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query(publish), /permission denied/);
    await signed(pilot);
    await assert.rejects(db.query(publish), /administrateurs/);
    await assert.rejects(db.query(transfer), /Propriétaire/);
    await db.exec(`INSERT INTO messages VALUES (3,'${pilot}','test')`);
    assert.equal(await value('SELECT title FROM messages WHERE id=3'), 'TEST');
    await signed(admin);
    await db.query(transfer);
    await db.query(publish);
    assert.equal(await value('SELECT author_id FROM tribunal_bulletins'), admin);
    await db.exec('INSERT INTO site_calendar_events VALUES (2)');
  } finally {
    await db.close();
  }
});
