-- Index des clés étrangères à une colonne signalées le 13 décembre 2026.
-- Le jeu audité est petit. Interrompre plutôt que bloquer les écritures
-- si les volumes ont changé ou si une opération longue est en cours.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog, public, pg_temp;

DO $fk$
DECLARE
  item record;
  idx_name text;
BEGIN
  FOR item IN
    SELECT DISTINCT c.conrelid AS rel, t.relname, a.attname, a.attnotnull
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
      AND cardinality(c.conkey) = 1 AND t.relkind = 'r'
      AND (t.relname, a.attname) IN (
        ('aeroschool_forms', 'created_by'),
        ('aeroschool_formulaires', 'created_by'),
        ('aeroschool_question_modules', 'created_by'),
        ('aeroschool_reponses', 'formulaire_id'),
        ('aeroschool_reponses', 'reviewed_by'),
        ('aeroschool_reponses', 'user_id'),
        ('alliance_annonces', 'auteur_id'),
        ('alliance_contributions', 'compagnie_id'),
        ('alliance_demandes_fonds', 'compagnie_id'),
        ('alliance_demandes_fonds', 'traite_par'),
        ('alliance_invitations', 'invite_par_id'),
        ('alliance_membres', 'invited_by'),
        ('alliance_transferts_avions', 'compagnie_avion_id'),
        ('alliance_transferts_avions', 'compagnie_dest_id'),
        ('alliance_transferts_avions', 'compagnie_source_id'),
        ('alliance_transferts_avions', 'created_by'),
        ('armee_briefing', 'updated_by'),
        ('armee_operations_log', 'actor_id'),
        ('atc_reservation_evictions', 'reservation_id'),
        ('atc_reservation_evictions', 'user_id'),
        ('atc_taxes_pending', 'plan_vol_id'),
        ('autorisations_exploitation', 'demandeur_id'),
        ('autorisations_exploitation', 'traite_par_id'),
        ('avions_disponibilite', 'type_avion_id'),
        ('boarding_status', 'ground_crew_id'),
        ('boarding_status', 'team_id'),
        ('cartes_identite', 'updated_by'),
        ('compagnie_avions', 'detruit_par_id'),
        ('compagnie_avions', 'incident_id'),
        ('compagnie_flotte', 'type_avion_id'),
        ('compagnie_gate_preferences', 'gate_id'),
        ('compagnie_identite_demandes', 'demandeur_id'),
        ('compagnie_identite_demandes', 'traite_par_id'),
        ('company_development_codeshares', 'accepted_by'),
        ('company_development_codeshares', 'created_by'),
        ('company_development_codeshares', 'partner_company_id'),
        ('company_development_codeshares', 'proposer_company_id'),
        ('company_development_dossiers', 'actor_id'),
        ('company_development_dossiers', 'company_id'),
        ('company_development_dossiers', 'research_id'),
        ('company_development_inspections', 'aircraft_id'),
        ('company_development_inspections', 'company_id'),
        ('company_global_events', 'catalog_id'),
        ('company_itineraries', 'destination'),
        ('company_itineraries', 'origin'),
        ('company_itinerary_legs', 'actual_destination'),
        ('company_itinerary_legs', 'destination'),
        ('company_itinerary_legs', 'origin'),
        ('company_research_projects', 'actor_id'),
        ('company_research_projects', 'research_id'),
        ('company_rse_catalog', 'research_id'),
        ('company_rse_commitments', 'actor_id'),
        ('company_rse_commitments', 'catalog_id'),
        ('company_rse_hands', 'catalog_id'),
        ('cpdlc_operations', 'message_id'),
        ('deletion_logs', 'deleted_by'),
        ('document_files', 'section_id'),
        ('document_files', 'uploaded_by'),
        ('economy_release_audit', 'actor_id'),
        ('entreprises_reparation', 'alliance_id'),
        ('event_reservations', 'plan_id'),
        ('felitz_virements', 'created_by'),
        ('ground_crew_team_invitations', 'from_user_id'),
        ('ground_crew_teams', 'created_by'),
        ('ground_service_requests', 'accepted_by'),
        ('ground_service_requests', 'completed_by'),
        ('ground_service_requests', 'pilote_id'),
        ('hangar_market', 'acheteur_id'),
        ('hangar_market', 'compagnie_acheteur_id'),
        ('hangar_market', 'flotte_avion_id'),
        ('hangar_market', 'inventaire_avion_id'),
        ('hangar_market_reventes', 'admin_id'),
        ('hangar_market_reventes', 'compagnie_avion_id'),
        ('hangar_market_reventes', 'compagnie_id'),
        ('hangar_market_reventes', 'inventaire_avion_id'),
        ('ifsa_enquetes', 'enqueteur_id'),
        ('ifsa_enquetes', 'ouvert_par_id'),
        ('ifsa_enquetes_notes', 'auteur_id'),
        ('ifsa_paiements_amendes', 'compte_credit_id'),
        ('ifsa_paiements_amendes', 'compte_debit_id'),
        ('ifsa_paiements_amendes', 'paye_par_id'),
        ('ifsa_sanctions', 'amende_payee_par_id'),
        ('ifsa_sanctions', 'cleared_by_id'),
        ('ifsa_sanctions', 'compte_destination_id'),
        ('ifsa_sanctions', 'emis_par_id'),
        ('ifsa_signalements', 'compagnie_signalee_id'),
        ('ifsa_signalements', 'enquete_id'),
        ('ifsa_signalements', 'pilote_signale_id'),
        ('ifsa_signalements', 'traite_par_id'),
        ('incidents_vol', 'compagnie_id'),
        ('incidents_vol', 'examine_par_id'),
        ('incidents_vol', 'plan_vol_id'),
        ('incidents_vol', 'signale_par_id'),
        ('incidents_vol', 'signalement_ifsa_id'),
        ('instruction_exam_request_refusals', 'instructeur_id'),
        ('instruction_exam_requests', 'licence_creee_id'),
        ('instruction_formation_archives', 'instructeur_id'),
        ('instruction_progression_items', 'updated_by'),
        ('instruction_training_completions', 'instructor_id'),
        ('inventaire_avions', 'type_avion_id'),
        ('inventaire_personnel', 'type_avion_id'),
        ('izoc_nat_placements', 'updated_by'),
        ('licences_qualifications', 'created_by'),
        ('messages', 'cheque_destinataire_compte_id'),
        ('notams', 'created_by'),
        ('password_reset_requests', 'handled_by'),
        ('password_reset_requests', 'user_id'),
        ('password_reset_tokens', 'user_id'),
        ('plans_vol', 'company_itinerary_id'),
        ('plans_vol', 'flight_submission_quote_id'),
        ('plans_vol', 'flotte_avion_id'),
        ('plans_vol', 'inventaire_avion_id'),
        ('plans_vol', 'location_id'),
        ('plans_vol', 'location_loueur_compagnie_id'),
        ('plans_vol', 'type_avion_id'),
        ('profiles', 'atc_grade_id'),
        ('radar_beta_requests', 'reviewed_by'),
        ('radar_ingested_positions', 'submitted_by'),
        ('reparation_demandes', 'hangar_id'),
        ('reparation_tarifs', 'type_avion_id'),
        ('siavi_avions', 'type_avion_id'),
        ('siavi_config', 'updated_by'),
        ('siavi_interventions', 'call_id'),
        ('siavi_rapports_medevac', 'created_by'),
        ('siavi_service_payments', 'user_id'),
        ('site_calendar_events', 'created_by'),
        ('superadmin_ip_requests', 'approved_by'),
        ('superadmin_ip_requests', 'approver_id'),
        ('support_tickets', 'user_id'),
        ('tribunal_bulletins', 'author_id'),
        ('vols', 'armee_avion_id'),
        ('vols', 'chef_escadron_id'),
        ('vols', 'compagnie_id'),
        ('vols', 'created_by_user_id'),
        ('vols', 'type_avion_id')
      )
      AND NOT EXISTS (
        SELECT FROM pg_index i JOIN pg_class ix ON ix.oid = i.indexrelid
        JOIN pg_am am ON am.oid = ix.relam
        WHERE i.indrelid = c.conrelid AND i.indisvalid AND i.indisready
          AND am.amname = 'btree' AND i.indkey[0] = a.attnum
          AND (i.indpred IS NULL OR pg_get_expr(i.indpred, i.indrelid) = format('(%I IS NOT NULL)', a.attname))
      )
    ORDER BY t.relname, a.attname
  LOOP
    IF pg_table_size(item.rel) > 33554432 THEN
      RAISE EXCEPTION 'Prévoir un index concurrent pour la grande table %', item.relname;
    END IF;
    idx_name := 'fk_' || left(item.relname, 25) || '_' || left(item.attname, 24)
      || '_' || left(md5(item.relname || '.' || item.attname), 8);
    -- Les valeurs NULL ne participent pas à une recherche de clé par égalité.
    EXECUTE format('CREATE INDEX %I ON public.%I (%I)%s',
      idx_name, item.relname, item.attname,
      CASE WHEN item.attnotnull THEN '' ELSE format(' WHERE %I IS NOT NULL', item.attname) END);
  END LOOP;
END
$fk$;

-- Retirer uniquement les doublons physiques stricts d'un index UNIQUE
-- valide sur la même table, avec le même ordre, la même méthode, le même
-- prédicat et les mêmes colonnes incluses. Ni CASCADE ni suppression par âge.
DO $redundant$
DECLARE
  item record;
BEGIN
  FOR item IN
    SELECT ix.relname
    FROM pg_index i JOIN pg_class ix ON ix.oid = i.indexrelid
    WHERE ix.relnamespace = 'public'::regnamespace AND ix.relname IN (
      'ground_crew_team_members_user_idx', 'idx_aeroports_code', 'idx_afis_sessions_user',
      'idx_avions_disponibilite_plan', 'idx_cartes_identite_user', 'idx_felitz_comptes_vban',
      'idx_reparation_tarifs_entreprise', 'idx_siavi_rapports_mission',
      'idx_siavi_rapports_plan'
    )
    AND i.indisvalid AND NOT i.indisunique AND NOT i.indisprimary
    AND NOT i.indisreplident AND NOT i.indisclustered AND NOT i.indisexclusion
    AND NOT EXISTS (SELECT FROM pg_constraint WHERE conindid = i.indexrelid)
    AND EXISTS (
      SELECT FROM pg_index u JOIN pg_class ux ON ux.oid = u.indexrelid
      WHERE u.indrelid = i.indrelid AND u.indisunique AND u.indisvalid AND u.indisready
        AND ux.relam = ix.relam AND u.indnkeyatts = i.indnkeyatts
        AND u.indkey = i.indkey AND u.indclass = i.indclass
        AND u.indcollation = i.indcollation AND u.indoption = i.indoption
        AND pg_get_expr(u.indpred, u.indrelid) IS NOT DISTINCT FROM pg_get_expr(i.indpred, i.indrelid)
        AND pg_get_expr(u.indexprs, u.indrelid) IS NOT DISTINCT FROM pg_get_expr(i.indexprs, i.indrelid)
    )
    ORDER BY ix.relname
  LOOP
    EXECUTE format('DROP INDEX public.%I RESTRICT', item.relname);
  END LOOP;
END
$redundant$;
