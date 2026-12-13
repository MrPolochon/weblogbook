-- Les définitions sont lues dans le catalogue de cette base, sans recopier
-- des politiques obsolètes. Appliquer le fichier en une seule transaction.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog, public, pg_temp;

-- Deux politiques historiques de refus visaient PUBLIC au lieu d'anon.
-- Un refus permissif false ne délivre aucun accès aux autres rôles.
DO $roles$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT * FROM pg_policies WHERE schemaname = 'public'
      AND (tablename, policyname) IN (
        ('admin_password_reset_codes', 'admin_password_reset_codes_no_anon'),
        ('password_reset_requests', 'password_reset_requests_no_anon')
      ) AND roles = '{public}'::name[]
  LOOP
    IF p.qual IS DISTINCT FROM 'false' OR p.with_check IS NOT NULL OR p.permissive <> 'PERMISSIVE' THEN
      RAISE EXCEPTION 'Règle de refus inattendue sur %', p.tablename;
    END IF;
    EXECUTE format('ALTER POLICY %I ON public.%I TO anon', p.policyname, p.tablename);
  END LOOP;

  -- Lecture du calendrier ouverte aux visiteurs. Séparer les deux rôles
  -- avant la fusion afin que les droits d'écriture restent réservés aux admins.
  IF EXISTS (SELECT FROM pg_policies WHERE schemaname = 'public'
      AND tablename = 'site_calendar_events' AND policyname = 'site_calendar_select_all'
      AND cmd = 'SELECT' AND qual = 'true' AND permissive = 'PERMISSIVE'
      AND roles @> '{anon,authenticated}'::name[] AND cardinality(roles) = 2) THEN
    ALTER POLICY site_calendar_select_all ON public.site_calendar_events TO anon;
    CREATE POLICY calendar_member_read ON public.site_calendar_events FOR SELECT TO authenticated USING (true);
  END IF;
  IF EXISTS (SELECT FROM pg_policies WHERE schemaname = 'public'
      AND tablename = 'vhf_position_frequencies' AND policyname = 'vhf_freq_admin'
      AND cmd = 'ALL' AND roles = '{public}'::name[]) THEN
    ALTER POLICY vhf_freq_admin ON public.vhf_position_frequencies TO authenticated;
  END IF;
END
$roles$;

-- auth.uid() et is_admin() sont stables et indépendants de la ligne.
-- Ne pas déplacer les tests corrélés tels que is_pdg(compagnie_id).
-- pg_get_expr restitue les expressions déjà optimisées sous SELECT ... AS ...
DO $initplan$
DECLARE
  p record;
  read_expr text;
  check_expr text;
  pattern constant text := '(?<!SELECT )\m(auth\.uid|is_admin)\(\)';
BEGIN
  FOR p IN
    SELECT * FROM pg_policies WHERE schemaname = 'public'
      AND (qual ~ pattern OR with_check ~ pattern)
    ORDER BY tablename, policyname
  LOOP
    read_expr := regexp_replace(p.qual, pattern, '(SELECT \1())', 'g');
    check_expr := regexp_replace(p.with_check, pattern, '(SELECT \1())', 'g');
    EXECUTE format('ALTER POLICY %I ON public.%I%s%s', p.policyname, p.tablename,
      CASE WHEN read_expr IS DISTINCT FROM p.qual THEN ' USING (' || read_expr || ')' ELSE '' END,
      CASE WHEN check_expr IS DISTINCT FROM p.with_check THEN ' WITH CHECK (' || check_expr || ')' ELSE '' END);
  END LOOP;
END
$initplan$;

-- Une règle permissive par rôle et commande sur les tables auditées.
-- Ne jamais mélanger les rôles ni transformer une règle restrictive.
-- La liste des règles anciennes est figée avant toute création.
DO $merge$
DECLARE
  tbl text;
  cmd_name text;
  role_name name;
  sources name[];
  old_name name;
  read_expr text;
  check_expr text;
  ddl text;
  role_sql text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'atc_grade_forbidden', 'atc_grades', 'atc_plans_controles', 'atc_position_min_grades',
    'atc_taxes_pending', 'autorisations_exploitation', 'compagnie_employes',
    'compagnie_flotte', 'compagnie_hubs', 'compagnies', 'compagnies_avions',
    'compagnies_employes', 'compagnies_prix_billets', 'document_files', 'document_sections',
    'felitz_comptes', 'felitz_transactions', 'felitz_virements', 'hangar_market_config',
    'inventaire_avions', 'inventaire_personnel', 'licences_qualifications',
    'marketplace_avions', 'messages', 'plans_vol', 'profiles', 'sid_star_procedures',
    'site_calendar_events', 'tarifs_liaisons', 'taxes_aeroport', 'taxes_aeroports',
    'taxes_aeroportuaires', 'types_avion', 'vhf_position_frequencies', 'vols', 'vols_ferry'
  ] LOOP
    FOR role_name, sources IN
      SELECT roles[1], array_agg(policyname ORDER BY policyname)
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
        AND permissive = 'PERMISSIVE' AND cardinality(roles) = 1
      GROUP BY roles[1]
      HAVING count(*) > 1 AND (bool_or(cmd = 'ALL') OR count(*) > count(DISTINCT cmd))
    LOOP
      role_sql := CASE WHEN role_name = 'public' THEN 'PUBLIC' ELSE quote_ident(role_name) END;
      FOREACH cmd_name IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
        -- Une condition USING implicite vaut true. Pour ALL / UPDATE,
        -- l'absence de WITH CHECK reprend USING *de cette même règle*.
        SELECT string_agg(DISTINCT '(' || coalesce(qual, 'true') || ')', ' OR '),
               string_agg(DISTINCT '(' || coalesce(with_check, qual, 'true') || ')', ' OR ')
        INTO read_expr, check_expr
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = tbl
          AND policyname = ANY(sources) AND cmd IN ('ALL', cmd_name);

        IF read_expr IS NULL THEN CONTINUE; END IF;
        ddl := format('CREATE POLICY %I ON public.%I FOR %s TO %s',
          'ptfs_' || role_name || '_' || lower(cmd_name), tbl, cmd_name, role_sql);
        IF cmd_name <> 'INSERT' THEN ddl := ddl || ' USING (' || read_expr || ')'; END IF;
        IF cmd_name IN ('INSERT', 'UPDATE') THEN ddl := ddl || ' WITH CHECK (' || check_expr || ')'; END IF;
        EXECUTE ddl;
      END LOOP;
      FOREACH old_name IN ARRAY sources LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', old_name, tbl);
      END LOOP;
    END LOOP;
  END LOOP;
END
$merge$;

-- Déjà protégées par RLS sans règle, ces tables sont exclusivement serveur.
-- Conserver le refus implicite, bloquer notamment TRUNCATE (hors RLS) et
-- laisser intacts les privilèges du service. Ignorer toute nouvelle politique.
DO $server_only$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'account_badges', 'api_rate_limits', 'armee_operations_log', 'atc_reservation_evictions',
    'bria_cooldowns', 'compagnie_identite_demandes', 'company_development_catalog_manifest',
    'company_development_codeshares', 'company_development_cycles',
    'company_development_dossiers', 'company_development_inspections',
    'company_development_operations', 'company_development_secrets', 'company_event_catalog',
    'company_global_events', 'company_itineraries', 'company_itinerary_account_deletions',
    'company_itinerary_legs', 'company_research_catalog', 'company_research_projects',
    'company_rse_catalog', 'company_rse_commitments', 'company_rse_hands',
    'company_service_settings', 'cpdlc_messages', 'cpdlc_operations', 'cpdlc_receipts',
    'diversion_settlements', 'economy_release_audit', 'economy_release_settings',
    'email_delivery_events', 'event_reservations', 'flight_economy_admin_closures',
    'flight_economy_settlements', 'flight_economy_tariff_reference',
    'flight_review_batch_adoptions', 'flight_submission_quotes', 'gate_assignment_releases',
    'major_event_configs', 'market_price_adjustments_audit', 'passkey_login_challenges',
    'pf_odw_flights', 'pf_odw_health', 'pf_odw_positions', 'support_ticket_update_resets'
  ] LOOP
    IF EXISTS (
      SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = tbl AND c.relrowsecurity
        AND NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = c.oid)
    ) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);
      EXECUTE format('CREATE POLICY ptfs_server_only ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)', tbl);
    END IF;
  END LOOP;
END
$server_only$;

-- Vérifications bloquantes, y compris pour une réapplication. Ne jamais
-- valider un déploiement qui a perdu les chemins de lecture ou d'écriture.
DO $validate$
BEGIN
  IF EXISTS (
    SELECT FROM pg_policies WHERE schemaname='public'
      AND (qual ~ '(?<!SELECT )auth\.uid\(\)' OR with_check ~ '(?<!SELECT )auth\.uid\(\)')
  ) THEN RAISE EXCEPTION 'Réécriture incomplète de auth.uid()'; END IF;
  IF EXISTS (
    SELECT FROM pg_policies p, unnest(roles) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) op
    WHERE schemaname='public' AND permissive='PERMISSIVE' AND cmd IN ('ALL',op)
    GROUP BY tablename,r,op HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'Règles permissives en double'; END IF;
  IF EXISTS (
    SELECT FROM pg_policies WHERE schemaname='public' AND policyname='ptfs_server_only'
      AND (qual IS DISTINCT FROM 'false' OR with_check IS DISTINCT FROM 'false'
           OR has_table_privilege('anon',format('public.%I',tablename),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
           OR has_table_privilege('authenticated',format('public.%I',tablename),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))
  ) THEN RAISE EXCEPTION 'Droits client inattendus sur une table serveur'; END IF;
  IF to_regclass('public.site_calendar_events') IS NOT NULL AND NOT EXISTS (
    SELECT FROM pg_policies WHERE schemaname='public' AND tablename='site_calendar_events'
      AND 'anon' = ANY(roles) AND cmd = 'SELECT' AND qual = 'true'
  ) THEN RAISE EXCEPTION 'Lecture du calendrier public absente'; END IF;
END
$validate$;
