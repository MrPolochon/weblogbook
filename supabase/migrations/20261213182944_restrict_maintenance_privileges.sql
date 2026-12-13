-- Réserver la maintenance au propriétaire et au serveur.
-- Les applications conservent les droits de lecture et d'écriture existants.
-- Les privilèges sur les objets gérés par Supabase restent hors périmètre.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog, public, pg_temp;

DO $maintenance$
DECLARE
  obj record;
  rights text := 'TRUNCATE, TRIGGER, REFERENCES';
BEGIN
  IF current_setting('server_version_num')::integer >= 170000 THEN
    rights := rights || ', MAINTAIN';
  END IF;

  FOR obj IN
    SELECT oid, relname FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
      AND relowner = current_user::regrole
      AND (has_table_privilege('anon', oid, rights) OR has_table_privilege('authenticated', oid, rights))
    ORDER BY relname
  LOOP
    EXECUTE format('REVOKE %s ON TABLE public.%I FROM PUBLIC, anon, authenticated RESTRICT', rights, obj.relname);
    IF has_table_privilege('anon', obj.oid, rights) OR has_table_privilege('authenticated', obj.oid, rights) THEN
      RAISE EXCEPTION 'Droit de maintenance hérité sur %', obj.relname;
    END IF;
  END LOOP;

  -- USAGE suffit à nextval(). UPDATE permettrait aussi de déplacer le compteur.
  FOR obj IN
    SELECT oid, relname FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind = 'S'
      AND relowner = current_user::regrole
      AND (has_sequence_privilege('anon', oid, 'UPDATE') OR has_sequence_privilege('authenticated', oid, 'UPDATE'))
    ORDER BY relname
  LOOP
    IF EXISTS (
      SELECT FROM unnest(ARRAY['anon', 'authenticated']) AS r
      WHERE has_sequence_privilege(r, obj.oid, 'UPDATE') AND NOT has_sequence_privilege(r, obj.oid, 'USAGE')
    ) THEN
      RAISE EXCEPTION 'Vérifier les usages de nextval sur %', obj.relname;
    END IF;
    EXECUTE format('REVOKE UPDATE ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated RESTRICT', obj.relname);
  END LOOP;

  -- Même périmètre pour les prochains objets créés par le rôle de migration.
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE %s ON TABLES FROM PUBLIC, anon, authenticated', rights);
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE UPDATE ON SEQUENCES FROM PUBLIC, anon, authenticated;
END
$maintenance$;
