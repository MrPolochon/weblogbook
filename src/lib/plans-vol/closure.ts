import { createAdminClient } from '@/lib/supabase/admin';
import { getCargaisonInfo, TypeCargaison } from '@/lib/aeroports-ptfs';
import { calculerUsureVol, TAUX_PRELEVEMENT_PRET } from '@/lib/compagnie-utils';
import { getMissionById } from '@/lib/armee';
import {
  ensureCompteEntreprise,
  ensureComptePersonnel,
  getComptePersonnelCanonique,
} from '@/lib/felitz/ensure-comptes';

type AdminClient = ReturnType<typeof createAdminClient>;

type PlanPaiement = {
  economy_version?: number;
  deroutement_at?: string | null;
  id: string;
  pilote_id: string;
  copilote_id?: string | null;
  vol_commercial: boolean;
  compagnie_id: string | null;
  revenue_brut: number | null;
  salaire_pilote: number | null;
  temps_prev_min: number;
  heure_depart_estimee?: string | null;
  accepted_at: string | null;
  demande_cloture_at?: string | null;
  numero_vol?: string;
  aeroport_arrivee?: string;
  type_vol?: string;
  nature_transport?: string | null;
  type_cargaison?: string | null;
  type_cargaison_libelle?: string | null;
  location_loueur_compagnie_id?: string | null;
  location_pourcentage_revenu_loueur?: number | null;
  compagnie_avion_id?: string | null;
  siavi_avion_id?: string | null;
  current_afis_user_id?: string | null;
  strip_atd?: string | null;
  // Multi-segments MEDEVAC : si medevac_next_plan_id est défini,
  // la clôture passe le plan en 'en_pause' (et non 'cloture'),
  // l'avion SIAVI reste 'in_flight' (aeroport_actuel mis à jour).
  medevac_mission_id?: string | null;
  medevac_segment_index?: number | null;
  medevac_total_segments?: number | null;
  medevac_next_plan_id?: string | null;
  armee_mission_id?: string | null;
};

type PaiementVolResult = {
  success: boolean;
  message?: string;
  revenus?: {
    brut: number;
    net: number;
    salaire: number;
    taxes: number;
    coefficient: number;
    tempsReel: number;
    ecartPonctualite?: number;
    arriveePrevueAt?: string;
    bonusCargaison?: number;
    remboursementPret?: number;
    taxeAlliance?: number;
    codeshare?: number;
    bonusGroundServices?: number;
    economieVersion?: number;
    carburant?: number;
    aideTransition?: number;
    usureAppliquee?: number;
  };
  missionArmee?: {
    missionId: string;
    reward: number;
    base: number;
    retard: number;
    coefficient: number;
  };
};

/**
 * Parse l'heure ATD (Actual Time of Departure) saisie par l'ATC dans le strip.
 * L'heure est en UTC/Zulu.
 *
 * Formats valides :
 *  - XXhXX / xxHxx  → ex. 14h24, 14H24 (insensible à la casse)
 *  - XXXX           → 4 chiffres HHMM, ex. 1424
 *  - XX:XX          → ex. 14:24
 *
 * Règles :
 *  - Si le champ est vide ou invalide → null (on utilisera accepted_at)
 *  - La date est déduite de acceptedAt
 *  - Si l'heure ATD tombe avant acceptedAt, on essaie le jour suivant (passage minuit)
 *  - Si c'est toujours avant acceptedAt → null (erreur de saisie)
 */
export function parseStripATD(
  stripAtd: string | null | undefined,
  acceptedAt: Date
): Date | null {
  if (!stripAtd || !stripAtd.trim()) return null;

  const raw = stripAtd.trim().toUpperCase();
  let hours: number | null = null;
  let minutes: number | null = null;

  // Format : XXhXX ou XXHXX (insensible à la casse)
  const matchH = raw.match(/^(\d{1,2})[hH](\d{1,2})$/);
  if (matchH) {
    hours = parseInt(matchH[1], 10);
    minutes = parseInt(matchH[2], 10);
  }

  // Format : "14:24" ou "3:05"
  if (hours === null) {
    const matchColon = raw.match(/^(\d{1,2}):(\d{1,2})$/);
    if (matchColon) {
      hours = parseInt(matchColon[1], 10);
      minutes = parseInt(matchColon[2], 10);
    }
  }

  // Format : 4 chiffres HHMM, ex. 1424
  if (hours === null) {
    const matchDigits = raw.match(/^(\d{4})$/);
    if (matchDigits) {
      const num = matchDigits[1];
      hours = parseInt(num.slice(0, 2), 10);
      minutes = parseInt(num.slice(2, 4), 10);
    }
  }

  // Format : 3 chiffres HMM, ex. 930 → 09:30 (ATC sans zéro initial)
  if (hours === null) {
    const match3 = raw.match(/^(\d)(\d{2})$/);
    if (match3) {
      hours = parseInt(match3[1], 10);
      minutes = parseInt(match3[2], 10);
    }
  }

  // Validation
  if (hours === null || minutes === null) return null;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;

  // Construire le datetime en utilisant la date de acceptedAt
  const atd = new Date(acceptedAt);
  atd.setUTCHours(hours, minutes, 0, 0);

  // Si ATD < acceptedAt, tenter le jour suivant (passage minuit)
  if (atd.getTime() < acceptedAt.getTime()) {
    atd.setUTCDate(atd.getUTCDate() + 1);
  }

  // Si toujours < acceptedAt (ne devrait pas arriver, mais sécurité)
  if (atd.getTime() < acceptedAt.getTime()) {
    return null;
  }

  return atd;
}

function calculerTempsReelPlan(plan: PlanPaiement, dateFinVol: Date): number {
  let tempsReelMin = plan.temps_prev_min;
  if (plan.accepted_at) {
    const acceptedAt = new Date(plan.accepted_at);
    const departureTime = parseStripATD(plan.strip_atd, acceptedAt) || acceptedAt;
    const diffMs = dateFinVol.getTime() - departureTime.getTime();
    tempsReelMin = Math.max(1, Math.round(diffMs / 60000));
    const usedAtd = departureTime.getTime() !== acceptedAt.getTime();
    const seuilMin = Math.max(2, Math.floor(plan.temps_prev_min * 0.2));
    const seuilMax = Math.min(1440, plan.temps_prev_min * 4);
    const dureeInvalide =
      diffMs < 0 ||
      (usedAtd && tempsReelMin < seuilMin) ||
      (usedAtd && tempsReelMin > seuilMax);
    if (dureeInvalide) {
      const diffMsBase = dateFinVol.getTime() - acceptedAt.getTime();
      tempsReelMin = Math.max(1, Math.round(diffMsBase / 60000));
    }
  }
  return tempsReelMin;
}

function calculerTimingPonctualitePlan(
  plan: PlanPaiement,
  dateFinVol: Date
): { tempsReelMin: number; ecartPonctualiteMin: number; arriveePrevueAt: Date | null } {
  const tempsReelMin = calculerTempsReelPlan(plan, dateFinVol);
  const departPrevuAt = plan.heure_depart_estimee ? new Date(plan.heure_depart_estimee) : null;
  if (departPrevuAt && Number.isFinite(departPrevuAt.getTime())) {
    const arriveePrevueAt = new Date(departPrevuAt.getTime() + plan.temps_prev_min * 60_000);
    const ecartPonctualiteMin = Math.abs(Math.round((dateFinVol.getTime() - arriveePrevueAt.getTime()) / 60_000));
    return { tempsReelMin, ecartPonctualiteMin, arriveePrevueAt };
  }

  return {
    tempsReelMin,
    ecartPonctualiteMin: Math.abs(tempsReelMin - plan.temps_prev_min),
    arriveePrevueAt: null,
  };
}

function formatUtcHHMM(d: Date): string {
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}z`;
}

async function payerMissionArmee(
  admin: AdminClient,
  plan: PlanPaiement,
  dateFinVol: Date
): Promise<PaiementVolResult['missionArmee'] | { error: string } | null> {
  if (!plan.armee_mission_id) return null;

  const mission = getMissionById(plan.armee_mission_id);
  if (!mission) {
    return { error: 'Mission militaire introuvable pour ce plan.' };
  }

  const tempsReelMin = calculerTempsReelPlan(plan, dateFinVol);
  const retard = Math.max(0, tempsReelMin - plan.temps_prev_min);
  const coefficient = Math.max(0.2, 1 - retard * 0.01);
  const base = Math.floor(Math.random() * (mission.rewardMax - mission.rewardMin + 1)) + mission.rewardMin;
  const reward = Math.max(0, Math.round(base * coefficient));

  const { data: compteMilitaire } = await admin
    .from('felitz_comptes')
    .select('id')
    .eq('type', 'militaire')
    .limit(1)
    .maybeSingle();
  if (!compteMilitaire) {
    return { error: 'Compte militaire introuvable (mission non payée).' };
  }

  await admin.rpc('crediter_compte_safe', { p_compte_id: compteMilitaire.id, p_montant: reward });

  await admin.from('felitz_transactions').insert({
    compte_id: compteMilitaire.id,
    type: 'credit',
    montant: reward,
    libelle: `Mission militaire: ${mission.titre}`,
    reference_id: plan.id,
  });

  await admin.from('armee_missions_log').insert({
    mission_id: mission.id,
    user_id: plan.pilote_id,
    reward,
  });

  await admin.from('messages').insert({
    destinataire_id: plan.pilote_id,
    expediteur_id: null,
    titre: `Mission militaire validée - ${mission.titre}`,
    contenu: `Mission clôturée via plan de vol ${plan.numero_vol || 'N/A'}.\n\nTemps prévu: ${plan.temps_prev_min} min\nTemps réel: ${tempsReelMin} min\nRetard: ${retard} min\nCoefficient: ${Math.round(coefficient * 100)}%\n\nRécompense versée au compte militaire: ${reward.toLocaleString('fr-FR')} F$`,
    type_message: 'notification',
  });

  return { missionId: mission.id, reward, base, retard, coefficient };
}

/**
 * Calcule le coefficient de ponctualité basé sur l'écart entre temps prévu et temps réel.
 * 
 * Règle business :
 * - 0 à 1 min d'écart => 100%
 * - Au-delà => décroissance exponentielle, peut atteindre 0
 * (Écart en valeur absolue : pénalise aussi les vols trop rapides pour limiter le rush cash.)
 */
function calculerCoefficientPonctualite(
  tempsPrevuMin: number,
  tempsReelMin: number,
  typeCargaison?: TypeCargaison | null
): number {
  const ecart = Math.abs(tempsReelMin - tempsPrevuMin);
  return calculerCoefficientPonctualiteDepuisEcart(ecart, typeCargaison);
}

function calculerCoefficientPonctualiteDepuisEcart(
  ecartMinutes: number,
  typeCargaison?: TypeCargaison | null
): number {
  const ecart = Math.abs(ecartMinutes);
  if (ecart <= 1) return 1.0;

  // Multiplicateur de sensibilité pour le cargo
  let sensibilite = 1.0;
  if (typeCargaison) {
    const cargaisonInfo = getCargaisonInfo(typeCargaison);
    sensibilite = cargaisonInfo.sensibiliteRetard;
  }

  // Décroissance exponentielle après 1 minute d'écart
  const k = 0.07 * sensibilite;
  const coeff = Math.exp(-k * (ecart - 1));
  const coeffArrondi = coeff < 0.01 ? 0 : coeff;

  return Math.max(0, Math.min(1, coeffArrondi));
}

/**
 * Distribue les taxes à l'AFIS qui surveille le vol (si applicable).
 * L'AFIS reçoit ses taxes immédiatement via un chèque.
 */
async function distribuerTaxesAFIS(
  admin: AdminClient,
  planVolId: string,
  afisUserId: string,
  taxesTotales: number,
  aeroportArrivee: string,
  numeroVol: string
): Promise<boolean> {
  if (taxesTotales <= 0) return false;

  // Vérifier si l'AFIS est (ou était) en mode AFIS — on accepte même s'il a quitté sa session
  // car le plan a enregistré current_afis_user_id au moment du vol.
  const { data: afisSession } = await admin.from('afis_sessions')
    .select('id, est_afis, aeroport')
    .eq('user_id', afisUserId)
    .maybeSingle();

  // Si l'AFIS est encore en session mais en mode pompier seul, pas de taxes
  if (afisSession && !afisSession.est_afis) {
    return false;
  }

  // Récupérer/garantir le compte canonique AFIS (évite les échecs silencieux avec doublons historiques).
  let compteAfis = await getComptePersonnelCanonique(admin, afisUserId);
  if (!compteAfis) {
    compteAfis = await ensureComptePersonnel(admin, afisUserId);
  }
  if (!compteAfis) return false;

  // Envoyer le chèque via la fonction SQL
  await admin.rpc('pay_siavi_taxes', {
    p_afis_user_id: afisUserId,
    p_vol_id: planVolId,
    p_aeroport: aeroportArrivee,
    p_montant: taxesTotales
  });

  return true;
}

/**
 * Distribue les taxes aéroportuaires aux ATC qui ont contrôlé le vol.
 * - Si l'ATC est en service : accumule dans atc_taxes_pending (chèque à la fin du service)
 * - Si l'ATC est hors service : envoie le chèque immédiatement
 */
async function distribuerTaxesATC(
  admin: AdminClient,
  planVolId: string,
  revenuBrut: number,
  aeroportArrivee: string,
  typeVol: string,
  numeroVol: string
): Promise<{ taxesTotales: number; atcPayes: number }> {
  // Récupérer les taxes de l'aéroport d'arrivée
  const { data: taxesData } = await admin.from('taxes_aeroport')
    .select('taxe_pourcent, taxe_vfr_pourcent')
    .eq('code_oaci', aeroportArrivee)
    .single();

  // Taux par défaut si pas configuré
  const tauxTaxe = typeVol === 'VFR'
    ? (taxesData?.taxe_vfr_pourcent ?? 5)
    : (taxesData?.taxe_pourcent ?? 2);

  const taxesTotales = Math.round(revenuBrut * tauxTaxe / 100);
  if (taxesTotales <= 0) return { taxesTotales: 0, atcPayes: 0 };

  // Récupérer tous les ATC qui ont contrôlé ce vol
  const { data: controles } = await admin.from('atc_plans_controles')
    .select('user_id, aeroport, position')
    .eq('plan_vol_id', planVolId);

  if (!controles || controles.length === 0) {
    return { taxesTotales, atcPayes: 0 };
  }

  // Récupérer toutes les sessions ATC actives en une seule requête (évite le N+1)
  const atcUserIds = controles.map(c => c.user_id);
  const { data: activeSessions } = await admin.from('atc_sessions')
    .select('id, user_id')
    .in('user_id', atcUserIds);
  const activeSessionMap = new Map<string, string>(
    (activeSessions ?? []).map(s => [s.user_id, s.id])
  );

  // Grouper par aéroport pour partager équitablement
  const parAeroport: Record<string, { user_id: string; position: string }[]> = {};
  for (const c of controles) {
    if (!parAeroport[c.aeroport]) parAeroport[c.aeroport] = [];
    parAeroport[c.aeroport].push({ user_id: c.user_id, position: c.position });
  }

  const nbAeroports = Object.keys(parAeroport).length;
  const taxesParAeroport = Math.round(taxesTotales / nbAeroports);

  let atcPayes = 0;

  for (const [aeroport, positions] of Object.entries(parAeroport)) {
    const taxesParPosition = Math.round(taxesParAeroport / positions.length);
    if (taxesParPosition <= 0) continue;

    for (const { user_id } of positions) {
      const sessionId = activeSessionMap.get(user_id);

      if (sessionId) {
        // ATC en service → accumuler les taxes (chèque envoyé à la fin du service)
        await admin.from('atc_taxes_pending').insert({
          user_id,
          session_id: sessionId,
          plan_vol_id: planVolId,
          montant: taxesParPosition,
          aeroport,
          description: `Taxes vol ${numeroVol} - ${tauxTaxe}%`
        });
        atcPayes++;
      } else {
        // ATC hors service → envoyer le chèque immédiatement
        let compteAtc = await getComptePersonnelCanonique(admin, user_id);
        if (!compteAtc) {
          compteAtc = await ensureComptePersonnel(admin, user_id);
        }
        if (!compteAtc) continue;

        await admin.from('messages').insert({
          destinataire_id: user_id,
          expediteur_id: null,
          titre: `Taxes aéroportuaires - Vol ${numeroVol}`,
          contenu: `Vous avez contrôlé le vol ${numeroVol} sur l'aéroport ${aeroport}.\n\nTaxe de ${tauxTaxe}% sur le revenu du vol.\nMontant de votre part: ${taxesParPosition.toLocaleString('fr-FR')} F$\n\nMerci pour votre service !`,
          type_message: 'cheque_taxes_atc',
          cheque_montant: taxesParPosition,
          cheque_encaisse: false,
          cheque_destinataire_compte_id: compteAtc.id,
          cheque_libelle: `Taxes vol ${numeroVol} (${aeroport})`,
          cheque_numero_vol: numeroVol,
          cheque_pour_compagnie: false
        });
        atcPayes++;
      }
    }
  }

  return { taxesTotales, atcPayes };
}

/**
 * Envoie des chèques lors de la clôture d'un vol commercial.
 */
export async function envoyerChequesVol(
  admin: AdminClient,
  plan: PlanPaiement,
  dateFinVol: Date // Date de fin du vol pour le calcul (demande_cloture_at, pas confirmation ATC)
): Promise<PaiementVolResult> {
  const logRef = `[CHEQUE][Vol ${plan.numero_vol || plan.id}][Pilote ${plan.pilote_id}]`;
  console.log(`${logRef} envoyerChequesVol démarré (vol_commercial=${plan.vol_commercial}, compagnie_id=${plan.compagnie_id}, revenue_brut=${plan.revenue_brut})`);

  // The version belongs to the deposited plan, never to the current feature flag.
  // In particular, disabling new sales must not strand an already accepted flight.
  let economyVersion = plan.economy_version;
  if (economyVersion === undefined && plan.vol_commercial) {
    const { data: stored, error } = await admin.from('plans_vol').select('economy_version').eq('id', plan.id).single();
    if (error) return { success: false, message: 'La version du règlement est indisponible. Aucun paiement effectué.' };
    economyVersion = stored?.economy_version ?? 1;
  }
  if (economyVersion === 2) {
    const { data: result, error } = await admin.rpc('settle_flight_economy', { p_plan: plan.id });
    if (error || !result) {
      console.error(`${logRef} Règlement économique annulé:`, error?.message);
      return { success: false, message: error?.message || 'Le règlement a échoué. Aucun paiement partiel effectué.' };
    }
    return { success: true, message: 'Règlement crédité sur Felitz Bank.', revenus: {
      brut: Number(result.gross_revenue), net: Number(result.company_net), salaire: Number(result.salary_total),
      taxes: Number(result.airport_tax), coefficient: Math.max(0, 1 - Number(result.delay_discount_percent) / 100),
      tempsReel: Number(result.actual_minutes), ecartPonctualite: Number(result.delay_minutes),
      remboursementPret: Number(result.loan_repayment), taxeAlliance: Number(result.alliance_tax), codeshare: Number(result.codeshare),
      economieVersion: 2, carburant: Number(result.fuel_cost), aideTransition: Number(result.transition_adjustment), usureAppliquee: Number(result.wear_applied),
    } };
  }

  const missionArmee = await payerMissionArmee(admin, plan, dateFinVol);
  if (missionArmee && 'error' in missionArmee) {
    console.warn(`${logRef} Erreur mission armée: ${missionArmee.error}`);
    return { success: false, message: missionArmee.error };
  }

  if (!plan.vol_commercial || !plan.compagnie_id || !plan.revenue_brut || plan.revenue_brut <= 0) {
    if (!plan.vol_commercial) console.warn(`${logRef} Vol non commercial → pas de chèque`);
    else if (!plan.compagnie_id) console.warn(`${logRef} compagnie_id absent → pas de chèque`);
    else console.warn(`${logRef} revenue_brut=${plan.revenue_brut} nul ou ≤ 0 → pas de chèque`);
    return { success: true, message: 'Vol non commercial ou sans revenus', missionArmee: missionArmee || undefined };
  }

  // Sécurité : vérifier que le plan a été accepté avant de payer
  if (!plan.accepted_at) {
    console.warn(`${logRef} Plan non accepté (accepted_at null) → pas de paiement`);
    return { success: false, message: 'Le plan de vol doit être accepté avant le paiement.' };
  }

  // Ponctualité hors armée : si le pilote a saisi une heure de départ prévue,
  // on compare l'arrivée réelle à l'arrivée planifiée (départ prévu + durée).
  // Sinon, fallback historique : durée réelle vs durée prévue.
  const timingPonctualite = calculerTimingPonctualitePlan(plan, dateFinVol);
  const { tempsReelMin, ecartPonctualiteMin, arriveePrevueAt } = timingPonctualite;

  // Type de cargaison : vols cargo ou passagers avec cargo complémentaire (ponctualité + bonus)
  const typeCargaison = plan.type_cargaison
    ? (plan.type_cargaison as TypeCargaison)
    : null;

  const coefficient = calculerCoefficientPonctualiteDepuisEcart(ecartPonctualiteMin, typeCargaison);

  // Calculer le bonus de cargaison (dangereux/surdimensionné = +1% ; marchandise rare = déjà inclus dans revenue_brut)
  let bonusCargaison = 0;
  if (typeCargaison && typeCargaison !== 'marchandise_rare') {
    const cargaisonInfo = getCargaisonInfo(typeCargaison);
    bonusCargaison = cargaisonInfo.bonusRevenu;
  }

  // Revenu avec coefficient de ponctualité + bonus cargaison
  const revenuAvecCoef = Math.round(plan.revenue_brut * coefficient);
  const montantBonus = Math.round(revenuAvecCoef * bonusCargaison / 100);
  const revenuEffectif = revenuAvecCoef + montantBonus;

  // Vérifier les comptes AVANT de distribuer les taxes (évite de payer des taxes puis de fail)
  const numeroVol = plan.numero_vol || 'N/A';

  const { data: compagnie } = await admin.from('compagnies')
    .select('nom, pdg_id, pourcentage_salaire, alliance_id')
    .eq('id', plan.compagnie_id)
    .single();
  if (!compagnie) {
    console.warn(`${logRef} Compagnie ${plan.compagnie_id} introuvable en BDD → abandon`);
    return { success: false, message: 'Compagnie introuvable' };
  }

  // Salaire : le % compagnie fait foi. 0 % = aucun salaire vol (ignore salaire_pilote éventuellement obsolète en BDD).
  const pctSalaireCompagnie = Math.min(100, Math.max(0, Number(compagnie.pourcentage_salaire) || 0));
  const revBrut = Number(plan.revenue_brut) || 0;
  let salairePlanning = 0;
  // A signed server quote already includes the pilot's individual salary.
  const { data: quotedPlan, error: quoteError } = await admin.from('plans_vol')
    .select('flight_submission_quote_id').eq('id', plan.id).single();
  if (quoteError) return { success: false, message: 'Salaire convenu indisponible' };
  if (quotedPlan?.flight_submission_quote_id) {
    const { data: quote, error } = await admin.from('flight_submission_quotes')
      .select('pricing').eq('id', quotedPlan.flight_submission_quote_id).single();
    if (error || !quote) return { success: false, message: 'Devis de salaire indisponible' };
    salairePlanning = Math.max(0, Math.round(Number(quote.pricing?.salaire_pilote) || 0));
  } else if (pctSalaireCompagnie === 0) {
    console.warn(`${logRef} pourcentage_salaire=0% pour la compagnie → pas de salaire pilote`);
    salairePlanning = 0;
  } else if (revBrut > 0) {
    const depuisPourcent = Math.floor(revBrut * pctSalaireCompagnie / 100);
    const depuisPlan = Math.max(0, Math.round(Number(plan.salaire_pilote) || 0));
    salairePlanning = Math.max(depuisPourcent, depuisPlan);
  }

  const compagnieIdFelitz = plan.compagnie_id;
  if (!compagnieIdFelitz) {
    console.warn(`${logRef} compagnie_id null après vérification (ne devrait pas arriver ici) → abandon`);
    return { success: false, message: 'Compagnie introuvable pour la clôture' };
  }

  const comptePilote = await ensureComptePersonnel(admin, plan.pilote_id);
  if (!comptePilote) {
    console.warn(`${logRef} Compte Felitz du pilote ${plan.pilote_id} introuvable même après ensureComptePersonnel → abandon`);
    return {
      success: false,
      message:
        'Compte Felitz du pilote introuvable. Si le pilote est récent ou migré, vérifiez son profil ; le compte aurait dû être créé automatiquement.',
    };
  }
  console.log(`${logRef} Compte Felitz pilote OK (id=${comptePilote.id})`);

  const copiloteId =
    plan.copilote_id && plan.copilote_id !== plan.pilote_id ? plan.copilote_id : null;
  let compteCopilote: { id: string } | null = null;
  if (copiloteId) {
    compteCopilote = await ensureComptePersonnel(admin, copiloteId);
    if (!compteCopilote) {
      console.warn(`${logRef} Compte Felitz du copilote ${copiloteId} introuvable → abandon`);
      return {
        success: false,
        message:
          'Compte Felitz du copilote introuvable. Le salaire 50/50 ne peut pas être versé tant que le copilote n’a pas de compte.',
      };
    }
    console.log(`${logRef} Compte Felitz copilote OK (id=${compteCopilote.id})`);
  }

  const compteCompagnie = await ensureCompteEntreprise(admin, compagnieIdFelitz);
  if (!compteCompagnie) {
    console.warn(`${logRef} Compte Felitz de la compagnie ${compagnieIdFelitz} introuvable même après ensureCompteEntreprise → abandon`);
    return {
      success: false,
      message:
        'Compte Felitz de la compagnie introuvable. Si la compagnie a été créée hors processus normal, vérifiez qu’elle existe et son VBAN.',
    };
  }
  console.log(`${logRef} Compte Felitz compagnie OK (id=${compteCompagnie.id})`);
  console.log(`${logRef} salairePlanning=${salairePlanning}, coefficient=${coefficient}, revenuEffectif=${revenuEffectif}`);

  if (plan.deroutement_at) {
    // Settlement is one database transaction, locked and idempotent per flight.
    if (plan.location_loueur_compagnie_id) await ensureCompteEntreprise(admin,plan.location_loueur_compagnie_id);
    if (compagnie.alliance_id) {
      const {data: members,error: membersError}=await admin.from('alliance_membres').select('compagnie_id').eq('alliance_id',compagnie.alliance_id);
      if (membersError) return {success:false,message:'Impossible de vérifier les comptes du codeshare.'};
      for (const member of members || []) if (!(await ensureCompteEntreprise(admin,member.compagnie_id))) return {success:false,message:'Compte d’une compagnie partenaire indisponible.'};
    }
    const { data: controllers, error: controllersError } = await admin.from('atc_plans_controles').select('user_id').eq('plan_vol_id',plan.id);
    if (controllersError) return {success:false,message:'Impossible de vérifier les bénéficiaires des taxes.'};
    for (const id of new Set([...(controllers || []).map(c=>c.user_id),...(plan.current_afis_user_id?[plan.current_afis_user_id]:[])])) {
      if (!(await ensureComptePersonnel(admin,id))) return {success:false,message:'Compte du bénéficiaire des taxes indisponible.'};
    }
    const {data: settled,error: settleError}=await admin.rpc('settle_diverted_flight',{
      p_plan:plan.id,p_revenue:Math.round(revenuEffectif/2),p_salary:Math.round(salairePlanning*coefficient),
      p_tax_base:Math.round((coefficient===0?plan.revenue_brut:revenuEffectif)/2),
      p_pilot_account:comptePilote.id,p_copilot_account:compteCopilote?.id ?? null,p_company_account:compteCompagnie.id,
    });
    if(settleError || !settled) {console.error(`${logRef} Paiement déroutement annulé:`,settleError?.message);return {success:false,message:'Le paiement du déroutement a échoué. Aucun règlement partiel n’a été effectué.'};}
    return {success:true,revenus:{brut:plan.revenue_brut,net:Number(settled.net),salaire:Number(settled.salaire),taxes:Number(settled.taxes),coefficient,tempsReel:tempsReelMin,remboursementPret:Number(settled.remboursementPret),taxeAlliance:Number(settled.taxeAlliance),codeshare:Number(settled.codeshare)}};
  }

  const baseTaxes = coefficient === 0 ? plan.revenue_brut : revenuEffectif;

  // Distribuer les taxes aux ATC et/ou AFIS
  const { taxesTotales, atcPayes } = await distribuerTaxesATC(
    admin,
    plan.id,
    baseTaxes,
    plan.aeroport_arrivee || '',
    plan.type_vol || 'IFR',
    numeroVol
  );

  // Si un AFIS surveille ce vol et qu'aucun ATC n'a contrôlé, les taxes vont à l'AFIS
  let afisPayee = false;
  if (plan.current_afis_user_id && taxesTotales > 0 && atcPayes === 0) {
    afisPayee = await distribuerTaxesAFIS(
      admin,
      plan.id,
      plan.current_afis_user_id,
      taxesTotales,
      plan.aeroport_arrivee || '',
      numeroVol
    );
  }

  // Si personne n'a reçu les taxes (ni ATC ni AFIS), ne pas les prélever
  const taxesReellementPrelevees = (atcPayes > 0 || afisPayee) ? taxesTotales : 0;

  // Revenu après taxes
  const revenuApresTaxes = revenuEffectif - taxesReellementPrelevees;

  // Part loueur avant salaire (si location)
  const locationPct = plan.location_pourcentage_revenu_loueur || 0;
  const revenuLoueurBrut = plan.location_loueur_compagnie_id && locationPct > 0
    ? Math.max(0, Math.round(revenuApresTaxes * locationPct / 100))
    : 0;
  const revenuLocataireAvantSalaire = Math.max(0, revenuApresTaxes - revenuLoueurBrut);

  // Salaire payé par la compagnie locataire (salairePlanning inclut le recalcul serveur si besoin)
  let salaireEffectif = Math.round(salairePlanning * coefficient);
  if (salaireEffectif > revenuLocataireAvantSalaire) {
    salaireEffectif = revenuLocataireAvantSalaire;
  }
  let revenuCompagnie = Math.max(0, revenuLocataireAvantSalaire - salaireEffectif);

  // Bonus ground services : +10% salaire pilote, +5% revenu compagnie
  // si au moins 1 service au sol a été complété pendant ce vol.
  let bonusGroundSalaire = 0;
  let bonusGroundCompagnie = 0;
  try {
    const { data: groundDone } = await admin
      .from('ground_service_requests')
      .select('id')
      .eq('plan_vol_id', plan.id)
      .eq('statut', 'completed')
      .limit(1);
    if (groundDone && groundDone.length > 0) {
      bonusGroundSalaire = Math.round(salaireEffectif * 0.10);
      bonusGroundCompagnie = Math.round(revenuCompagnie * 0.05);
      salaireEffectif += bonusGroundSalaire;
      revenuCompagnie += bonusGroundCompagnie;
    }
  } catch {
    // Non bloquant : si la table n'existe pas encore (migration en cours)
  }

  const coeffPct = Math.round(coefficient * 100);

  // Si ponctualité = 0 : le vol n'est pas rentable, débiter les taxes directement
  if (coefficient === 0 && taxesReellementPrelevees > 0) {
    const { data: compteSolde } = await admin.from('felitz_comptes')
      .select('id, solde')
      .eq('id', compteCompagnie.id)
      .single();

    if (compteSolde) {
      const { data: debitOk } = await admin.rpc('debiter_compte_safe', { p_compte_id: compteCompagnie.id, p_montant: taxesReellementPrelevees });

      if (debitOk) {
        await admin.from('felitz_transactions').insert({
          compte_id: compteCompagnie.id,
          type: 'debit',
          montant: taxesReellementPrelevees,
          libelle: `Taxes aéroportuaires (ponctualité 0) - Vol ${numeroVol}`,
          reference_id: null,
        });
      }

      if (compagnie.pdg_id) {
        await admin.from('messages').insert({
          destinataire_id: compagnie.pdg_id,
          expediteur_id: null,
          titre: `Taxes aéroportuaires - Vol ${numeroVol}`,
          contenu: `Le vol ${numeroVol} a un coefficient de ponctualité de 0%.\n\nLes taxes aéroportuaires (${taxesReellementPrelevees.toLocaleString('fr-FR')} F$) ont été déduites directement du compte de la compagnie.`,
          type_message: 'notification'
        });
      }
    }
  }

  // Chèque salaire pilote (y compris 0 F$ si ponctualité 0 % : le vol a bien été clôturé)
  const chequeSalairePonctualiteZero = coefficient === 0 && revBrut > 0;
  console.log(`${logRef} salaireEffectif=${salaireEffectif} (salairePlanning=${salairePlanning}, coeff=${Math.round(coefficient * 100)}%, revenuLocataireAvantSalaire=${revenuLocataireAvantSalaire})`);
  if (salaireEffectif === 0 && !chequeSalairePonctualiteZero) {
    console.warn(`${logRef} salaireEffectif=0 → pas de chèque salaire pilote`);
  }
  if (salaireEffectif > 0 || chequeSalairePonctualiteZero) {
    const partPic = copiloteId && compteCopilote ? Math.ceil(salaireEffectif / 2) : salaireEffectif;
    const partCopilote = copiloteId && compteCopilote ? salaireEffectif - partPic : 0;
    const destinataires = [
      { userId: plan.pilote_id, compteId: comptePilote.id, montant: partPic, roleLabel: copiloteId ? 'commandant de bord (50 %)' : 'pilote' },
    ];
    if (copiloteId && compteCopilote) {
      destinataires.push({
        userId: copiloteId,
        compteId: compteCopilote.id,
        montant: partCopilote,
        roleLabel: 'copilote (50 %)',
      });
    }

    for (const dest of destinataires) {
      let contenuSalaire = chequeSalairePonctualiteZero
        ? `Votre vol ${numeroVol} pour ${compagnie.nom} a été clôturé, mais le coefficient de ponctualité est de 0 % : aucun salaire n'est versé.\n\nTemps prévu: ${plan.temps_prev_min} min\nTemps réel: ${tempsReelMin} min`
        : `Félicitations pour votre vol ${numeroVol} effectué pour ${compagnie.nom} !\n\nRôle : ${dest.roleLabel}\nTemps prévu: ${plan.temps_prev_min} min\nTemps réel: ${tempsReelMin} min`;
      if (arriveePrevueAt) {
        contenuSalaire += `\nArrivée prévue: ${formatUtcHHMM(arriveePrevueAt)}\nArrivée réelle: ${formatUtcHHMM(dateFinVol)}\nÉcart horaire: ${ecartPonctualiteMin} min`;
      } else {
        contenuSalaire += `\nÉcart durée: ${ecartPonctualiteMin} min`;
      }
      contenuSalaire += `\nCoefficient de ponctualité: ${coeffPct}%\nTaxes aéroportuaires: ${taxesReellementPrelevees.toLocaleString('fr-FR')} F$`;
      if (bonusGroundSalaire > 0) {
        contenuSalaire += `\n🛬 Bonus services au sol: +${bonusGroundSalaire.toLocaleString('fr-FR')} F$ (+10% sur le salaire équipage)`;
      }
      if (copiloteId) {
        contenuSalaire += `\nRépartition équipage : 50 % commandant / 50 % copilote (total ${salaireEffectif.toLocaleString('fr-FR')} F$)`;
      }
      contenuSalaire += chequeSalairePonctualiteZero
        ? `\n\nChèque de salaire : 0 F$. L'écart par rapport à l'arrivée prévue (heure de départ UTC + durée) dépasse le seuil de ponctualité.`
        : `\n\nVeuillez encaisser votre chèque de salaire ci-dessous.`;
      if (plan.type_cargaison === 'marchandise_rare' && plan.type_cargaison_libelle) {
        contenuSalaire += `\n\n💎 Marchandise rare transportée : ${plan.type_cargaison_libelle}`;
      }
      const { data: chequeSalaireInsere, error: chequeSalaireError } = await admin.from('messages').insert({
        destinataire_id: dest.userId,
        expediteur_id: null,
        titre: `Salaire vol ${numeroVol}`,
        contenu: contenuSalaire,
        type_message: 'cheque_salaire',
        metadata: { plan_vol_id: plan.id },
        cheque_montant: dest.montant,
        cheque_encaisse: false,
        cheque_destinataire_compte_id: dest.compteId,
        cheque_libelle: `Salaire ${dest.roleLabel} vol ${numeroVol} (coef. ${coeffPct}%)${bonusGroundSalaire > 0 ? ' · dont +10% services au sol' : ''}`,
        cheque_numero_vol: numeroVol,
        cheque_compagnie_nom: compagnie.nom,
        cheque_pour_compagnie: false
      }).select('id, cheque_montant').single();
      if (chequeSalaireError) console.error(`${logRef} [ERREUR] Insertion chèque salaire (${dest.roleLabel}):`, chequeSalaireError);
      else console.log(`${logRef} Chèque salaire créé: id=${chequeSalaireInsere?.id}, montant=${chequeSalaireInsere?.cheque_montant}, role=${dest.roleLabel}`);
    }
  }

  // Vérifier si la compagnie a un prêt actif
  let remboursementPret = 0;
  let pretInfo: { id: string; montant_total_du: number; montant_rembourse: number } | null = null;

  const { data: pretActif } = await admin
    .from('prets_bancaires')
    .select('id, montant_total_du, montant_rembourse')
    .eq('compagnie_id', plan.compagnie_id)
    .eq('statut', 'actif')
    .eq('mode_remboursement', 'vols')
    .maybeSingle();

  if (pretActif && revenuCompagnie > 0) {
    const totalDuVol = Math.round(Number(pretActif.montant_total_du));
    const dejaRembourseVol = Math.round(Number(pretActif.montant_rembourse));
    pretInfo = {
      id: pretActif.id,
      montant_total_du: totalDuVol,
      montant_rembourse: dejaRembourseVol,
    };
    // Entiers F$ (aligné sur l’API prêt) : bigint sérialisés en string → pas de "+ avec strings"
    const resteARembourser = Math.max(0, totalDuVol - dejaRembourseVol);

    if (resteARembourser > 0) {
      // Prélever TAUX_PRELEVEMENT_PRET% des revenus pour rembourser le prêt
      const prelevementMax = Math.round(revenuCompagnie * TAUX_PRELEVEMENT_PRET / 100);
      remboursementPret = Math.min(prelevementMax, resteARembourser);

      if (remboursementPret > 0) {
        const nouveauMontantRembourse = Math.min(
          dejaRembourseVol + remboursementPret,
          totalDuVol
        );
        const pretRembourse = nouveauMontantRembourse >= totalDuVol;

        await admin.from('prets_bancaires')
          .update({
            montant_rembourse: pretRembourse ? totalDuVol : nouveauMontantRembourse,
            statut: pretRembourse ? 'rembourse' : 'actif',
            rembourse_at: pretRembourse ? new Date().toISOString() : null,
          })
          .eq('id', pretActif.id);

        // NB : on n'insère PAS de ligne `felitz_transactions` ici car le
        // chèque crédité plus bas (`cheque_montant`) est déjà NET du
        // remboursement prêt. Insérer un débit séparé créerait un décalage
        // entre la somme des lignes Felitz et le mouvement réel du solde.
        // Le remboursement reste tracé dans la table `prets_bancaires`.
      }
    }
  }

  // Revenu compagnie après remboursement prêt
  const revenuCompagnieNet = revenuCompagnie - remboursementPret;

  // Partage avec le loueur si avion en location
  let revenuLoueur = revenuLoueurBrut;
  let revenuLocataire = revenuCompagnieNet;
  let loueurInfo: { id: string; nom: string; pdg_id: string | null } | null = null;
  if (plan.location_loueur_compagnie_id && plan.location_pourcentage_revenu_loueur) {
    revenuLocataire = Math.max(0, revenuCompagnieNet);
    const { data: loueur } = await admin.from('compagnies')
      .select('id, nom, pdg_id')
      .eq('id', plan.location_loueur_compagnie_id)
      .single();
    loueurInfo = loueur || null;
  }

  // Alliance : taxe + codeshare
  let taxeAlliance = 0;
  let codeshareTotal = 0;
  let taxeAlliancePct = 0;
  let codesharePct = 0;
  let codeshareNbMembres = 0;

  if (revenuLocataire > 0 && plan.compagnie_id) {
    const { data: compAlliance } = await admin.from('compagnies')
      .select('alliance_id')
      .eq('id', plan.compagnie_id)
      .single();

    if (compAlliance?.alliance_id) {
      const { data: allianceParams } = await admin.from('alliance_parametres')
        .select('codeshare_actif, taxe_alliance_actif, taxe_alliance_pourcent')
        .eq('alliance_id', compAlliance.alliance_id)
        .single();

      if (allianceParams) {
        // Taxe alliance : prélèvement automatique vers le compte alliance
        if (allianceParams.taxe_alliance_actif && allianceParams.taxe_alliance_pourcent > 0) {
          taxeAlliancePct = Number(allianceParams.taxe_alliance_pourcent);
          taxeAlliance = Math.round(revenuLocataire * taxeAlliancePct / 100);
          if (taxeAlliance > 0) {
            const { data: allianceAccount } = await admin.from('felitz_comptes')
              .select('id')
              .eq('alliance_id', compAlliance.alliance_id)
              .eq('type', 'alliance')
              .single();
            if (allianceAccount) {
              await admin.rpc('crediter_compte_safe', {
                p_compte_id: allianceAccount.id,
                p_montant: taxeAlliance,
              });
              await admin.from('felitz_transactions').insert({
                compte_id: allianceAccount.id,
                type: 'credit',
                montant: taxeAlliance,
                libelle: `Taxe alliance - Vol ${numeroVol}`,
              });
            }
          }
        }

        // Codeshare : partage des revenus vers les autres membres
        const revenuApresAlliance = revenuLocataire - taxeAlliance;
        if (allianceParams.codeshare_actif && revenuApresAlliance > 0) {
          const { data: myMember } = await admin.from('alliance_membres')
            .select('codeshare_pourcent')
            .eq('alliance_id', compAlliance.alliance_id)
            .eq('compagnie_id', plan.compagnie_id)
            .single();

          if (myMember && Number(myMember.codeshare_pourcent) > 0) {
            codesharePct = Number(myMember.codeshare_pourcent);
            const { data: otherMembers } = await admin.from('alliance_membres')
              .select('compagnie_id')
              .eq('alliance_id', compAlliance.alliance_id)
              .neq('compagnie_id', plan.compagnie_id);

            if (otherMembers && otherMembers.length > 0) {
              codeshareTotal = Math.round(revenuApresAlliance * codesharePct / 100);
              codeshareNbMembres = otherMembers.length;
              const partParMembre = Math.floor(codeshareTotal / otherMembers.length);

              if (partParMembre > 0) {
                for (const member of otherMembers) {
                  const compteMembre = await ensureCompteEntreprise(admin, member.compagnie_id);
                  if (compteMembre) {
                    await admin.rpc('crediter_compte_safe', {
                      p_compte_id: compteMembre.id,
                      p_montant: partParMembre,
                    });
                    await admin.from('felitz_transactions').insert({
                      compte_id: compteMembre.id,
                      type: 'credit',
                      montant: partParMembre,
                      libelle: `Codeshare alliance - Vol ${numeroVol}`,
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  revenuLocataire = Math.max(0, revenuLocataire - taxeAlliance - codeshareTotal);

  // Chèque revenu compagnie (y compris 0 F$ si ponctualité 0 % : trace visible pour le PDG)
  const chequeRevenuPonctualiteZero = coefficient === 0 && revBrut > 0;
  if ((revenuLocataire > 0 || chequeRevenuPonctualiteZero) && !compagnie.pdg_id) {
    console.warn(`[envoyerChequesVol] Vol ${numeroVol} : compagnie ${plan.compagnie_id} sans PDG défini — chèque revenu ${revenuLocataire.toLocaleString('fr-FR')} F$ non distribué`);
  }
  if ((revenuLocataire > 0 || chequeRevenuPonctualiteZero) && compagnie.pdg_id) {
    let contenuMessage = chequeRevenuPonctualiteZero
      ? `Le vol ${numeroVol} a été clôturé, mais le coefficient de ponctualité est de 0 % : aucun revenu n'est versé.\n\nRevenu brut: ${plan.revenue_brut.toLocaleString('fr-FR')} F$`
      : `Le vol ${numeroVol} a été effectué avec succès !\n\nRevenu brut: ${plan.revenue_brut.toLocaleString('fr-FR')} F$`;
    if (arriveePrevueAt) {
      contenuMessage += `\nArrivée prévue: ${formatUtcHHMM(arriveePrevueAt)}\nArrivée réelle: ${formatUtcHHMM(dateFinVol)}\nÉcart horaire: ${ecartPonctualiteMin} min`;
    } else {
      contenuMessage += `\nÉcart durée: ${ecartPonctualiteMin} min`;
    }
    contenuMessage += `\nCoefficient ponctualité: ${coeffPct}%\nTaxes aéroportuaires: ${taxesReellementPrelevees.toLocaleString('fr-FR')} F$\nSalaire équipage${copiloteId ? ' (50/50)' : ''}: ${salaireEffectif.toLocaleString('fr-FR')} F$`;
    if (bonusGroundCompagnie > 0) {
      contenuMessage += `\n🛬 Bonus services au sol compagnie: +${bonusGroundCompagnie.toLocaleString('fr-FR')} F$ (+5%)`;
    }

    if (remboursementPret > 0) {
      const resteApres = (pretInfo?.montant_total_du || 0) - (pretInfo?.montant_rembourse || 0) - remboursementPret;
      contenuMessage += `\n\nRemboursement prêt: -${remboursementPret.toLocaleString('fr-FR')} F$ (${TAUX_PRELEVEMENT_PRET}%)`;
      if (resteApres <= 0) {
        contenuMessage += `\nPrêt intégralement remboursé !`;
      } else {
        contenuMessage += `\nReste à rembourser: ${resteApres.toLocaleString('fr-FR')} F$`;
      }
    }

    if (revenuLoueur > 0 && loueurInfo) {
      contenuMessage += `\n\nPart loueur (${plan.location_pourcentage_revenu_loueur}%): -${revenuLoueur.toLocaleString('fr-FR')} F$ (${loueurInfo.nom})`;
    }

    if (taxeAlliance > 0) {
      contenuMessage += `\n\nTaxe alliance (${taxeAlliancePct}%): -${taxeAlliance.toLocaleString('fr-FR')} F$`;
    }
    if (codeshareTotal > 0) {
      contenuMessage += `\nCodeshare (${codesharePct}%): -${codeshareTotal.toLocaleString('fr-FR')} F$ → ${codeshareNbMembres} membre${codeshareNbMembres > 1 ? 's' : ''}`;
    }

    contenuMessage += chequeRevenuPonctualiteZero
      ? `\n\nRevenu net: 0 F$\n\nL'écart par rapport à l'arrivée prévue (heure de départ UTC + durée) dépasse le seuil de ponctualité.`
      : `\n\nRevenu net: ${revenuLocataire.toLocaleString('fr-FR')} F$\n\nVeuillez encaisser le chèque ci-dessous.`;

    const montantCheque = revenuLocataire + taxeAlliance + codeshareTotal;
    const metadataCheque: { plan_vol_id: string; taxe_alliance?: number; codeshare?: number; numero_vol?: string } = { plan_vol_id: plan.id };
    if (taxeAlliance > 0) metadataCheque.taxe_alliance = taxeAlliance;
    if (codeshareTotal > 0) metadataCheque.codeshare = codeshareTotal;
    if (numeroVol) metadataCheque.numero_vol = numeroVol;

    const { data: chequeCompagnieInsere, error: chequeCompagnieError } = await admin.from('messages').insert({
      destinataire_id: compagnie.pdg_id,
      expediteur_id: null,
      titre: `Revenu vol ${numeroVol} - ${compagnie.nom}`,
      contenu: contenuMessage,
      type_message: 'cheque_revenu_compagnie',
      cheque_montant: montantCheque,
      cheque_encaisse: false,
      cheque_destinataire_compte_id: compteCompagnie.id,
      cheque_libelle: `Revenu vol ${numeroVol} (coef. ${coeffPct}%)${remboursementPret > 0 ? ' - après prêt' : ''}`,
      cheque_numero_vol: numeroVol,
      cheque_compagnie_nom: compagnie.nom,
      cheque_pour_compagnie: true,
      metadata: Object.keys(metadataCheque).length > 0 ? metadataCheque : undefined,
    }).select('id, cheque_montant').single();
    if (chequeCompagnieError) console.error(`${logRef} [ERREUR] Insertion chèque revenu compagnie:`, chequeCompagnieError);
    else console.log(`${logRef} Chèque revenu compagnie créé: id=${chequeCompagnieInsere?.id}, montant=${chequeCompagnieInsere?.cheque_montant}`);
  }

  if (revenuLoueur > 0 && loueurInfo?.pdg_id) {
    const compteLoueur = await ensureCompteEntreprise(admin, loueurInfo.id);
    if (compteLoueur) {
      await admin.from('messages').insert({
        destinataire_id: loueurInfo.pdg_id,
        expediteur_id: null,
        titre: `Revenu location - Vol ${numeroVol} (${compagnie.nom})`,
        metadata: { plan_vol_id: plan.id },
        contenu: `Part loueur: ${revenuLoueur.toLocaleString('fr-FR')} F$\n\nVol ${numeroVol} effectué par ${compagnie.nom}.`,
        type_message: 'cheque_revenu_compagnie',
        cheque_montant: revenuLoueur,
        cheque_encaisse: false,
        cheque_destinataire_compte_id: compteLoueur.id,
        cheque_libelle: `Location vol ${numeroVol}`,
        cheque_numero_vol: numeroVol,
        cheque_compagnie_nom: loueurInfo.nom,
        cheque_pour_compagnie: true
      });
    }
  } else if (remboursementPret > 0 && compagnie.pdg_id) {
    // Si tout le revenu est parti dans le remboursement, informer le PDG
    const resteApres = (pretInfo?.montant_total_du || 0) - (pretInfo?.montant_rembourse || 0) - remboursementPret;
    await admin.from('messages').insert({
      destinataire_id: compagnie.pdg_id,
      expediteur_id: null,
      titre: `Remboursement prêt - Vol ${numeroVol}`,
      contenu: `Le vol ${numeroVol} a été effectué.\n\nRevenu compagnie: ${revenuCompagnie.toLocaleString('fr-FR')} F$\nPrélevé pour le prêt: ${remboursementPret.toLocaleString('fr-FR')} F$ (${TAUX_PRELEVEMENT_PRET}%)\n\n${resteApres <= 0 ? 'Prêt intégralement remboursé !' : `Reste à rembourser: ${resteApres.toLocaleString('fr-FR')} F$`}`,
      type_message: 'notification',
    });
  }

  console.log(`${logRef} envoyerChequesVol terminé ✓ (salaire=${salaireEffectif}, revenuCompagnie=${revenuLocataire}, taxes=${taxesReellementPrelevees})`);
  // Store the actual distribution for future dashboards; never invent historical net income.
  const { error: revenueError } = await admin.from('plans_vol').update({
    revenue_effectif: revenuEffectif,
    revenue_net: revenuLocataire,
  }).eq('id', plan.id);
  if (revenueError) console.error(`${logRef} Traçabilité des revenus indisponible:`, revenueError.message);
  return {
    success: true,
    revenus: {
      brut: plan.revenue_brut,
      net: revenuLocataire,
      salaire: salaireEffectif,
      taxes: taxesReellementPrelevees,
      coefficient,
      tempsReel: tempsReelMin,
      ecartPonctualite: ecartPonctualiteMin,
      arriveePrevueAt: arriveePrevueAt?.toISOString(),
      bonusCargaison: montantBonus > 0 ? montantBonus : undefined,
      remboursementPret: remboursementPret > 0 ? remboursementPret : undefined,
      taxeAlliance: taxeAlliance > 0 ? taxeAlliance : undefined,
      codeshare: codeshareTotal > 0 ? codeshareTotal : undefined,
      bonusGroundServices: bonusGroundSalaire > 0 ? bonusGroundSalaire : undefined,
    },
    missionArmee: missionArmee || undefined,
  };
}

export async function finaliserCloturePlan(
  admin: AdminClient,
  plan: PlanPaiement,
  confirmationAt: Date
): Promise<{ success: boolean; paiementResult: Awaited<ReturnType<typeof envoyerChequesVol>>; usureAppliquee: number; error?: string }> {
  const dateCalculTemps = plan.demande_cloture_at ? new Date(plan.demande_cloture_at) : confirmationAt;

  const paiementResult = await envoyerChequesVol(admin, plan, dateCalculTemps);
  if (!paiementResult.success) {
    console.error('Erreur paiement vol:', paiementResult.message);
    // La route confirm_cloture peut avoir déjà mis statut = cloture avant cet appel : on annule pour permettre un nouvel essai
    if (plan.economy_version === 2 && plan.demande_cloture_at && paiementResult.message?.includes('Durée de vol anormalement courte')) {
      // An invalid early request must not pin every later ATC/cron retry to the
      // same impossible arrival time. A valid first request remains immutable.
      await admin.from('plans_vol').update({ demande_cloture_at: null }).eq('id', plan.id).eq('statut', 'en_attente_cloture').eq('demande_cloture_at', plan.demande_cloture_at);
    } else if (plan.economy_version !== 2) {
      await admin
        .from('plans_vol')
        .update({ statut: 'en_attente_cloture', cloture_at: null })
        .eq('id', plan.id)
        .eq('statut', 'cloture');
    }
    return {
      success: false,
      paiementResult,
      usureAppliquee: 0,
      error: paiementResult.message || 'Paiement de clôture impossible (comptes Felitz ou plan non éligible).',
    };
  }

  // Version 2 closes, applies wear, books every movement and publishes the review
  // in one idempotent transaction. Repeating the legacy wear would damage aircraft.
  if (paiementResult.revenus?.economieVersion === 2) {
    return { success: true, paiementResult, usureAppliquee: paiementResult.revenus.usureAppliquee ?? 0 };
  }

  let usureAppliquee = 0;
  if (plan.compagnie_avion_id) {
    const { data: avion } = await admin
      .from('compagnie_avions')
      .select('id, usure_percent')
      .eq('id', plan.compagnie_avion_id)
      .single();

    if (avion) {
      let tempsReelMin = plan.temps_prev_min;
      if (plan.accepted_at && plan.demande_cloture_at) {
        const acceptedAt = new Date(plan.accepted_at);
        const demandeCloture = new Date(plan.demande_cloture_at);
        const diffMs = demandeCloture.getTime() - acceptedAt.getTime();
        tempsReelMin = Math.max(1, Math.round(diffMs / 60000));
      }

      usureAppliquee = calculerUsureVol(tempsReelMin);
      const nouvelleUsure = Math.max(0, avion.usure_percent - usureAppliquee);
      const nouveauStatut = nouvelleUsure === 0 ? 'bloque' : 'ground';

      await admin
        .from('compagnie_avions')
        .update({
          usure_percent: nouvelleUsure,
          aeroport_actuel: plan.aeroport_arrivee,
          statut: nouveauStatut,
        })
        .eq('id', avion.id);
    }
  }

  // -- MEDEVAC: usure flotte SIAVI + revenu --
  // Pour un segment intermédiaire (medevac_next_plan_id défini), on ne passe PAS
  // l'avion en 'ground' : la mission continue, l'avion reste 'in_flight' mais
  // son aeroport_actuel est mis à jour.
  const estSegmentIntermediaire = Boolean(plan.medevac_next_plan_id);
  if (plan.siavi_avion_id) {
    const { data: siaviAvion } = await admin
      .from('siavi_avions')
      .select('id, usure_percent, immatriculation, statut')
      .eq('id', plan.siavi_avion_id)
      .single();

    if (siaviAvion) {
      const timingPonctualite = calculerTimingPonctualitePlan(plan, dateCalculTemps);
      const { tempsReelMin, ecartPonctualiteMin, arriveePrevueAt } = timingPonctualite;

      usureAppliquee = calculerUsureVol(tempsReelMin);
      const nouvelleUsure = Math.max(0, Number(siaviAvion.usure_percent) - usureAppliquee);
      // Si segment intermédiaire : l'avion continue de voler (reste in_flight)
      // Si dernier segment ou vol simple : ground (ou bloque si usure=0)
      const nouveauStatut = estSegmentIntermediaire
        ? (siaviAvion.statut === 'in_flight' ? 'in_flight' : siaviAvion.statut)
        : (nouvelleUsure === 0 ? 'bloque' : 'ground');

      await admin
        .from('siavi_avions')
        .update({
          usure_percent: nouvelleUsure,
          aeroport_actuel: plan.aeroport_arrivee,
          statut: nouveauStatut,
        })
        .eq('id', siaviAvion.id);

      // Version 2 pays the whole crew once, atomically with the final report.
      const { data: remunerationPlan, error: remunerationError } = await admin.from('plans_vol').select('medevac_remuneration_version').eq('id', plan.id).single();
      if (remunerationError || !remunerationPlan) throw new Error('Impossible de vérifier la rémunération MEDEVAC.');
      if (remunerationPlan.medevac_remuneration_version !== 2) {
      // Calcul revenu MEDEVAC via décote exponentielle.
      // Hors armée, l'écart se base sur l'arrivée prévue si l'heure de départ a été saisie.
      const { data: config } = await admin.from('siavi_config')
        .select('revenu_base_medevac, decote_exponentielle_k, revenu_plancher, pourcentage_salaire_pilote')
        .eq('id', 1)
        .single();
      if (config) {
        const base = Number(config.revenu_base_medevac) || 35000;
        const k = Number(config.decote_exponentielle_k) || 0.02;
        const plancher = Number(config.revenu_plancher) || 5000;
        const revenu = Math.max(plancher, Math.round(base * Math.exp(-k * ecartPonctualiteMin)));
        const pctPilote = Number(config.pourcentage_salaire_pilote) || 40;
        const salairePilote = Math.round(revenu * pctPilote / 100);
        const revenuSiavi = revenu - salairePilote;

        const { data: compteSiavi } = await admin.from('felitz_comptes')
          .select('id')
          .eq('type', 'siavi')
          .single();

        if (compteSiavi) {
          await admin.rpc('crediter_compte_safe', { p_compte_id: compteSiavi.id, p_montant: revenuSiavi });
          await admin.from('felitz_transactions').insert({
            compte_id: compteSiavi.id,
            type: 'credit',
            montant: revenuSiavi,
            libelle: `Revenu MEDEVAC vol ${plan.numero_vol || 'N/A'}`
          });
        }

        if (salairePilote > 0) {
          const comptePilote = await ensureComptePersonnel(admin, plan.pilote_id);
          if (comptePilote) {
            await admin.from('messages').insert({
              destinataire_id: plan.pilote_id,
              expediteur_id: null,
              titre: `Salaire MEDEVAC - Vol ${plan.numero_vol || 'N/A'}`,
              contenu: `Vol MEDEVAC effectué avec succès !\n\nTemps prévu: ${plan.temps_prev_min} min\nTemps réel: ${tempsReelMin} min${arriveePrevueAt ? `\nArrivée prévue: ${formatUtcHHMM(arriveePrevueAt)}\nArrivée réelle: ${formatUtcHHMM(dateCalculTemps)}\nÉcart horaire: ${ecartPonctualiteMin} min` : `\nÉcart durée: ${ecartPonctualiteMin} min`}\n\nRevenu total: ${revenu.toLocaleString('fr-FR')} F$\nVotre part (${pctPilote}%): ${salairePilote.toLocaleString('fr-FR')} F$`,
              type_message: 'cheque_salaire',
              metadata: { plan_vol_id: plan.id },
              cheque_montant: salairePilote,
              cheque_encaisse: false,
              cheque_destinataire_compte_id: comptePilote.id,
              cheque_libelle: `Salaire MEDEVAC ${plan.numero_vol || ''}`,
              cheque_numero_vol: plan.numero_vol || null,
              cheque_pour_compagnie: false
            });
          }
        }
      }
      }
    }
  }

  // Malus boarding incomplet : si le boarding n'est pas terminé à la clôture,
  // on applique un malus proportionnel au % de pax non embarqués × 0.3 (max 30%).
  // Ce malus est purement informatif ici — le paiement brut a déjà été calculé.
  // On libère les gate_assignments liés à ce plan.
  try {
    await admin.from('gate_assignments')
      .update({ status: 'released' })
      .eq('plan_vol_id', plan.id)
      .in('status', ['reserved', 'occupied']);
  } catch {
    // Non bloquant
  }

  // Annuler toutes les demandes GC en attente pour ce plan (non bloquant).
  // Évite que les badges "N demandes en attente" du dashboard GC restent
  // affichés après la clôture d'un plan de vol.
  try {
    await admin.from('ground_service_requests')
      .update({ statut: 'rejected' })
      .eq('plan_vol_id', plan.id)
      .in('statut', ['pending', 'accepted', 'in_progress']);
  } catch {
    // Non bloquant
  }

  // Pour un segment MEDEVAC intermédiaire, on passe à 'en_pause' (pas 'cloture')
  // afin que le pilote voie la page de pause + bouton "Reprendre le vol".
  // Le statut 'cloture' sera mis au moment où le segment suivant sera activé.
  const statutFinal = estSegmentIntermediaire ? 'en_pause' : 'cloture';
  const { error } = await admin.from('plans_vol').update({
    statut: statutFinal,
    cloture_at: confirmationAt.toISOString()
  }).eq('id', plan.id);

  if (error) {
    return { success: false, paiementResult, usureAppliquee, error: error.message };
  }

  // Mettre à jour last_flight_arrival sur l'aéroport d'arrivée (bonus d'isolement).
  // S'applique à tous les vols clôturés (commerciaux, MEDEVAC, ferry, privés).
  // On ignore les segments intermédiaires MEDEVAC (le vol n'est pas vraiment terminé).
  if (!estSegmentIntermediaire && plan.aeroport_arrivee) {
    try {
      await admin.rpc('enregistrer_arrivee_vol', { p_code_oaci: plan.aeroport_arrivee });
    } catch (e) {
      // Non bloquant : si la RPC n'existe pas (migration non appliquée), on log et on continue
      console.warn('enregistrer_arrivee_vol RPC indisponible:', e);
    }
  }

  return { success: true, paiementResult, usureAppliquee };
}

const PLAN_CLOTURE_SELECT =
  'id, economy_version, pilote_id, copilote_id, vol_commercial, compagnie_id, revenue_brut, salaire_pilote, temps_prev_min, heure_depart_estimee, accepted_at, demande_cloture_at, numero_vol, aeroport_arrivee, type_vol, nature_transport, type_cargaison, type_cargaison_libelle, location_loueur_compagnie_id, location_pourcentage_revenu_loueur, compagnie_avion_id, siavi_avion_id, current_afis_user_id, strip_atd, deroutement_at, medevac_mission_id, medevac_segment_index, medevac_total_segments, medevac_next_plan_id, armee_mission_id';

/**
 * Clôture les vols déjà demandés par le pilote, restés en attente ATC
 * alors qu’ils sont en autosurveillance ou sans contrôleur.
 */
export async function finaliserCloturesEnAttenteSansControleur(
  admin: AdminClient,
): Promise<{ finalized: number; errors: number }> {
  const { data, error } = await admin
    .from('plans_vol')
    .select(PLAN_CLOTURE_SELECT)
    .eq('statut', 'en_attente_cloture')
    .or('automonitoring.eq.true,current_holder_user_id.is.null');
  if (error) {
    console.error('[cloture-auto] lecture:', error.message);
    return { finalized: 0, errors: 1 };
  }

  let finalized = 0;
  let errors = 0;
  const now = new Date();
  for (const row of data || []) {
    const result = await finaliserCloturePlan(admin, row as PlanPaiement, now);
    if (result.success) finalized += 1;
    else {
      errors += 1;
      console.error('[cloture-auto] plan', row.id, result.error);
    }
  }
  return { finalized, errors };
}
