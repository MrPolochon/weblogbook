-- Apply after flight_economy_20261030 and company_itineraries_20261030.
-- Historical plans, settlements, reviews and pilot logbooks survive deletion.
BEGIN;

-- Only a database FK action may detach historical company/aircraft references.
-- A caller cannot detach a still-existing parent or alter economic contracts.
CREATE OR REPLACE FUNCTION public.is_flight_history_detachment(p_old jsonb,p_new jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_old->>'statut' IN ('cloture','annule','refuse')
 AND p_old IS DISTINCT FROM p_new
 AND (p_old-ARRAY['compagnie_id','compagnie_avion_id'])=(p_new-ARRAY['compagnie_id','compagnie_avion_id'])
 AND (p_old->'compagnie_id' IS NOT DISTINCT FROM p_new->'compagnie_id'
   OR (p_new->>'compagnie_id' IS NULL AND p_old->>'compagnie_id' IS NOT NULL
       AND NOT EXISTS(SELECT 1 FROM compagnies WHERE id=(p_old->>'compagnie_id')::uuid)))
 AND (p_old->'compagnie_avion_id' IS NOT DISTINCT FROM p_new->'compagnie_avion_id'
   OR (p_new->>'compagnie_avion_id' IS NULL AND p_old->>'compagnie_avion_id' IS NOT NULL
       AND NOT EXISTS(SELECT 1 FROM compagnie_avions WHERE id=(p_old->>'compagnie_avion_id')::uuid)));
$$;
REVOKE ALL ON FUNCTION public.is_flight_history_detachment(jsonb,jsonb) FROM PUBLIC,anon,authenticated;

-- Replace only the relevant single-column FKs, including installations where
-- a previous migration gave the constraint a different name.
DO $$
DECLARE r record; spec record;
BEGIN
 FOR spec IN SELECT * FROM (VALUES
   ('plans_vol','compagnie_id','compagnies','SET NULL'),
   ('plans_vol','compagnie_avion_id','compagnie_avions','SET NULL'),
   ('flight_reviews','company_id','compagnies','SET NULL'),
   ('flight_economy_tariff_reference','company_id','compagnies','CASCADE'),
   ('ifsa_paiements_amendes','compte_debit_id','felitz_comptes','SET NULL'),
   ('ifsa_paiements_amendes','compte_credit_id','felitz_comptes','SET NULL'),
   ('ifsa_sanctions','compte_destination_id','felitz_comptes','SET NULL')
 ) AS f(tab,col,parent,action)
 LOOP
   IF to_regclass('public.'||spec.tab) IS NULL THEN CONTINUE; END IF;
   FOR r IN SELECT c.conname FROM pg_constraint c JOIN pg_attribute a
     ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
     WHERE c.contype='f' AND c.conrelid=to_regclass('public.'||spec.tab)
       AND array_length(c.conkey,1)=1 AND a.attname=spec.col
   LOOP EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I',spec.tab,r.conname); END LOOP;
   IF spec.action='SET NULL' THEN
     EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I DROP NOT NULL',spec.tab,spec.col);
   END IF;
   EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE %s',
     spec.tab,spec.tab||'_'||spec.col||'_fkey',spec.col,spec.parent,spec.action);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.delete_company_admin(p_actor uuid,p_company uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE company_name text; account_ids uuid[]; alliance record; successor uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM profiles WHERE id=p_actor AND role='admin') THEN
   RAISE EXCEPTION 'Réservé aux admins' USING ERRCODE='42501';
 END IF;
 SELECT nom INTO company_name FROM compagnies WHERE id=p_company FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'deleted',false); END IF;
 -- The company lock also serializes new FK references during this transaction.
 PERFORM 1 FROM compagnie_avions WHERE compagnie_id=p_company ORDER BY id FOR UPDATE;
 PERFORM 1 FROM plans_vol WHERE compagnie_id=p_company OR compagnie_avion_id IN
   (SELECT id FROM compagnie_avions WHERE compagnie_id=p_company) ORDER BY id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM plans_vol WHERE
   (compagnie_id=p_company OR compagnie_avion_id IN (SELECT id FROM compagnie_avions WHERE compagnie_id=p_company))
   AND statut NOT IN ('cloture','annule','refuse')) THEN
   RAISE EXCEPTION 'Clôturez ou annulez les plans de vol de la compagnie et de ses appareils avant de la supprimer.';
 END IF;
 IF EXISTS(SELECT 1 FROM company_itinerary_legs l JOIN company_itineraries i ON i.id=l.itinerary_id
   WHERE l.status='active' AND (i.company_id=p_company OR i.aircraft_id IN
     (SELECT id FROM compagnie_avions WHERE compagnie_id=p_company))) THEN
   RAISE EXCEPTION 'Clôturez ou annulez le tronçon actif de l’itinéraire avant de supprimer cette compagnie.';
 END IF;
 IF EXISTS(SELECT 1 FROM vols_ferry WHERE avion_id IN (SELECT id FROM compagnie_avions WHERE compagnie_id=p_company)
   AND statut IN ('planned','in_progress')) THEN
   RAISE EXCEPTION 'Terminez ou annulez les transferts d’appareils avant de supprimer cette compagnie.';
 END IF;

 -- Preserve an alliance shared with other companies rather than cascading it.
 FOR alliance IN SELECT id FROM alliances WHERE created_by_compagnie_id=p_company ORDER BY id FOR UPDATE LOOP
   SELECT compagnie_id INTO successor FROM alliance_membres WHERE alliance_id=alliance.id AND compagnie_id<>p_company
     ORDER BY CASE WHEN role='dirigeant' THEN 0 ELSE 1 END,compagnie_id LIMIT 1 FOR UPDATE;
   IF successor IS NOT NULL THEN
     UPDATE alliances SET created_by_compagnie_id=successor WHERE id=alliance.id;
     UPDATE alliance_membres SET role='dirigeant' WHERE alliance_id=alliance.id AND compagnie_id=successor;
   END IF;
 END LOOP;
 SELECT coalesce(array_agg(id),'{}'::uuid[]) INTO account_ids FROM felitz_comptes WHERE compagnie_id=p_company;
 UPDATE ifsa_sanctions SET compte_destination_id=NULL WHERE compte_destination_id=ANY(account_ids);
 UPDATE messages SET cheque_destinataire_compte_id=NULL WHERE cheque_destinataire_compte_id=ANY(account_ids);
 UPDATE hangar_market SET compagnie_acheteur_id=NULL WHERE compagnie_acheteur_id=p_company;
 -- Logbooks already store compagnie_libelle. Do not delete historical plans:
 -- their FK references detach while their quotes, reviews and settlements stay.
 DELETE FROM compagnies WHERE id=p_company;
 RETURN jsonb_build_object('ok',true,'deleted',true,'nom',company_name);
END $$;
REVOKE ALL ON FUNCTION public.delete_company_admin(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.delete_company_admin(uuid,uuid) TO service_role;

-- Updated history guards follow below; all other original validations remain.

CREATE OR REPLACE FUNCTION public.guard_flight_economy_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE minimum numeric; valid_first boolean;
BEGIN
 IF TG_OP='UPDATE' AND public.is_flight_history_detachment(to_jsonb(OLD),to_jsonb(NEW)) THEN RETURN NEW; END IF;
 IF OLD.economy_version=2 THEN
   IF NEW.statut IS DISTINCT FROM 'cloture' AND EXISTS(SELECT 1 FROM flight_economy_settlements WHERE plan_id=OLD.id) THEN
     RAISE EXCEPTION 'Un vol réglé et clôturé ne peut plus être rouvert ou annulé';
   END IF;
   IF NEW.economy_version IS DISTINCT FROM OLD.economy_version OR NEW.economy_snapshot IS DISTINCT FROM OLD.economy_snapshot OR
      NEW.revenue_brut IS DISTINCT FROM OLD.revenue_brut OR NEW.salaire_pilote IS DISTINCT FROM OLD.salaire_pilote OR
      NEW.nb_pax_genere IS DISTINCT FROM OLD.nb_pax_genere OR NEW.cargo_kg_genere IS DISTINCT FROM OLD.cargo_kg_genere OR
      NEW.heure_depart_estimee IS DISTINCT FROM OLD.heure_depart_estimee OR NEW.compagnie_avion_id IS DISTINCT FROM OLD.compagnie_avion_id OR
      NEW.compagnie_id IS DISTINCT FROM OLD.compagnie_id OR NEW.pilote_id IS DISTINCT FROM OLD.pilote_id OR
      (OLD.accepted_at IS NOT NULL AND NEW.copilote_id IS DISTINCT FROM OLD.copilote_id) THEN
      RAISE EXCEPTION 'Le devis économique de ce vol est immuable';
   END IF;
   IF OLD.accepted_at IS NOT NULL THEN NEW.accepted_at:=OLD.accepted_at; END IF;
   minimum:=least((OLD.economy_snapshot->>'reference_minutes')::numeric,greatest(2,floor((OLD.economy_snapshot->>'reference_minutes')::numeric*.2)));
   valid_first:=OLD.demande_cloture_at IS NOT NULL AND OLD.accepted_at IS NOT NULL AND
     extract(epoch FROM(OLD.demande_cloture_at-flight_economy_actual_departure(OLD.accepted_at,OLD.strip_atd,OLD.demande_cloture_at)))/60>=minimum;
   IF coalesce(valid_first,false) THEN NEW.demande_cloture_at:=OLD.demande_cloture_at;
   ELSIF NEW.demande_cloture_at IS NOT NULL THEN NEW.demande_cloture_at:=now(); END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_company_itinerary_plan() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE it company_itineraries%ROWTYPE; leg company_itinerary_legs%ROWTYPE;
 occupied text[]:=ARRAY['depose','en_attente','en_attente_copilote','accepte','en_cours','automonitoring','en_attente_cloture','en_pause','planifie_suivant'];
BEGIN
 IF TG_OP='UPDATE' AND public.is_flight_history_detachment(to_jsonb(OLD),to_jsonb(NEW)) THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' AND NEW.pilote_id IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('flight-actor:'||NEW.pilote_id::text,0));
   IF EXISTS(SELECT 1 FROM company_itinerary_account_deletions WHERE pilot_id=NEW.pilote_id AND expires_at>now()) THEN RAISE EXCEPTION 'Suppression du compte en cours'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND (NEW.company_itinerary_id IS DISTINCT FROM OLD.company_itinerary_id OR NEW.company_itinerary_leg_id IS DISTINCT FROM OLD.company_itinerary_leg_id) THEN RAISE EXCEPTION 'Liaison au parcours immuable'; END IF;
 IF NEW.compagnie_avion_id IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.company_itinerary_id IS NULL AND NOT NEW.statut=ANY(occupied) THEN RETURN NEW; END IF;
 -- Serializes reservation creation and standard submissions on the same plane.
 PERFORM 1 FROM compagnie_avions WHERE id=NEW.compagnie_avion_id FOR UPDATE;
 SELECT * INTO it FROM company_itineraries WHERE aircraft_id=NEW.compagnie_avion_id AND status IN ('planned','active','paused','diverted');
 IF NEW.company_itinerary_id IS NULL THEN
   IF it.id IS NOT NULL AND NEW.statut=ANY(occupied) THEN RAISE EXCEPTION 'Appareil réservé à un itinéraire avec correspondance'; END IF;
   RETURN NEW;
 END IF;
 SELECT * INTO it FROM company_itineraries WHERE id=NEW.company_itinerary_id FOR UPDATE;
 SELECT * INTO leg FROM company_itinerary_legs WHERE id=NEW.company_itinerary_leg_id AND itinerary_id=it.id;
 IF it.id IS NULL OR leg.id IS NULL OR it.pilot_id IS DISTINCT FROM NEW.pilote_id OR it.aircraft_id IS DISTINCT FROM NEW.compagnie_avion_id OR it.company_id IS DISTINCT FROM NEW.compagnie_id OR NOT coalesce(NEW.vol_commercial,false) OR coalesce(NEW.vol_ferry,false) OR NEW.nature_transport IS DISTINCT FROM it.nature_transport THEN RAISE EXCEPTION 'Plan incompatible avec l’itinéraire'; END IF;
 IF TG_OP='INSERT' OR (NEW.statut=ANY(occupied) AND NOT OLD.statut=ANY(occupied)) THEN
   IF it.status NOT IN ('planned','paused') OR leg.status<>'planned' OR leg.leg_index<>it.next_leg_index OR leg.plan_id IS NOT NULL OR NEW.aeroport_depart IS DISTINCT FROM leg.origin OR NEW.aeroport_arrivee IS DISTINCT FROM leg.destination THEN RAISE EXCEPTION 'Ce tronçon ne peut pas être activé'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.aeroport_depart IS DISTINCT FROM OLD.aeroport_depart THEN RAISE EXCEPTION 'Départ du tronçon immuable'; END IF;
 RETURN NEW;
END $$;

COMMIT;
