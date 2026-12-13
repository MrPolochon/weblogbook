-- Aucune modification des comptes, des rôles des membres ni des données.
-- Appliquer le fichier en une seule transaction.
SET LOCAL lock_timeout = '2s';
SET LOCAL search_path = pg_catalog, public, pg_temp;

-- Ces cinq corps utilisent déjà des noms de tables qualifiés.
DO $path$
DECLARE
  fn regprocedure;
  signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.handle_atc_session_insert()', 'public.has_afis_online(text)',
    'public.has_atc_online(text)', 'public.is_aeroport_siavi(text)',
    'public.update_siavi_temps_total()'
  ] LOOP
    fn := to_regprocedure(signature);
    IF fn IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, pg_temp', fn);
    END IF;
  END LOOP;
END
$path$;

-- Les déclencheurs continuent de fonctionner sans privilège EXECUTE du client.
-- Les deux autres fonctions sont appelées avec service_role par le site et le worker.
DO $rpc$
DECLARE
  signature text;
  fn regprocedure;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.claim_major_event_plan()', 'public.guard_event_reservation()',
    'public.guard_flight_economy_snapshot()', 'public.guard_major_event_plan()',
    'public.guard_new_flight_development_restrictions()', 'public.guard_reserved_atc_position()',
    'public.protect_major_calendar_structure()', 'public.snapshot_cheque_flight_origin()',
    'public.get_classement_pilotes()', 'public.pf_odw_purge_finished_flights(integer)'
  ] LOOP
    fn := to_regprocedure(signature);
    IF fn IS NULL THEN CONTINUE; END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
    -- Les anciennes fonctions comportent des références non qualifiées.
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp', fn);
  END LOOP;
END
$rpc$;

-- Conserver les appels signés, le JWT et les contrôles métier existants.
-- Les implémentations privilégiées ne sont plus dans le schéma de l'API.
-- Ne pas exposer ptfs_internal dans la configuration PostgREST.
CREATE SCHEMA IF NOT EXISTS ptfs_internal;
REVOKE ALL ON SCHEMA ptfs_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA ptfs_internal TO authenticated, service_role;

DO $move$
DECLARE
  signature text;
  fn regprocedure;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'publish_tribunal_bulletin(text,text,text)',
    'transferer_propriete(text,uuid,uuid,boolean,text,boolean)'
  ] LOOP
    fn := to_regprocedure('public.' || signature);
    IF fn IS NULL OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = fn) THEN CONTINUE; END IF;
    -- Les vérifications de l'admin et du PDG doivent rester dans le corps
    -- privilégié, même pour un appel SQL sans passer par le point d'entrée.
    IF (SELECT prosrc NOT LIKE '%auth.uid()%' FROM pg_proc WHERE oid = fn) THEN
      RAISE EXCEPTION 'Contrôle utilisateur absent dans %', signature;
    END IF;
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('ALTER FUNCTION %s SET SCHEMA ptfs_internal', fn);
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', fn);
  END LOOP;
END
$move$;

-- Même signature et mêmes paramètres nommés pour les clients existants.
DO $entrypoints$
BEGIN
  IF to_regprocedure('ptfs_internal.publish_tribunal_bulletin(text,text,text)') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.publish_tribunal_bulletin(p_title text, p_category text, p_content text)
    RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
    AS $publish$
    BEGIN
      IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Connexion requise' USING ERRCODE = '42501'; END IF;
      RETURN ptfs_internal.publish_tribunal_bulletin(p_title, p_category, p_content);
    END
    $publish$;
    REVOKE EXECUTE ON FUNCTION public.publish_tribunal_bulletin(text,text,text) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.publish_tribunal_bulletin(text,text,text) TO authenticated, service_role;
  END IF;
  IF to_regprocedure('ptfs_internal.transferer_propriete(text,uuid,uuid,boolean,text,boolean)') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION public.transferer_propriete(
      p_type text, p_id uuid, p_destinataire uuid,
      p_confirmation_1 boolean, p_confirmation_2 text, p_confirmation_3 boolean
    ) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
    AS $transfer$
    BEGIN
      IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Connexion requise' USING ERRCODE = '42501'; END IF;
      PERFORM ptfs_internal.transferer_propriete(
        p_type, p_id, p_destinataire, p_confirmation_1, p_confirmation_2, p_confirmation_3
      );
    END
    $transfer$;
    REVOKE EXECUTE ON FUNCTION public.transferer_propriete(text,uuid,uuid,boolean,text,boolean) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.transferer_propriete(text,uuid,uuid,boolean,text,boolean) TO authenticated, service_role;
  END IF;
END
$entrypoints$;

NOTIFY pgrst, 'reload schema';
