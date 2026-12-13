'use client';

import { useState, useEffect, useCallback, useTransition } from 'react';
import CompanyPerformance from '@/components/CompanyPerformance';
import PilotSalaryEditor from '@/components/PilotSalaryEditor';
import CompanyIdentityRequests from '@/components/CompanyIdentityRequests';
import CompanyDevelopment from '@/components/company/CompanyDevelopment';
import styles from './CompanyWorkspace.module.css';
import { useRouter } from 'next/navigation';
import { Building2, Users, Plane, Crown, Clock, Settings, DollarSign, Save, RefreshCw, ChevronDown, Route, UserPlus, Send, X, Check, Loader2, Search, ImagePlus, Trash2, Radio, LogOut, LayoutGrid, FlaskConical, Leaf, SlidersHorizontal, ArrowUpRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import TarifsLiaisonsClient from './TarifsLiaisonsClient';
import CompagnieHubsClient from './CompagnieHubsClient';
import CompagnieAvionsClient from './CompagnieAvionsClient';
import CompagnieReparationsClient from './CompagnieReparationsClient';
import CompagnieVolsFerryClient from './CompagnieVolsFerryClient';
import CompagniePretClient from './CompagniePretClient';
import CompagnieLocationsClient from './CompagnieLocationsClient';
import CompagnieAutorisationsClient from './CompagnieAutorisationsClient';
import CompagniePrioritesPortesClient from './CompagniePrioritesPortesClient';
import { toLocaleDateStringUTC } from '@/lib/date-utils';
import { toast } from 'sonner';
import { financialInput } from '@/lib/financial-input';

interface CompagnieOption {
  id: string;
  nom: string;
  role: 'employe' | 'pdg' | 'co_pdg';
}

interface Compagnie {
  id: string;
  nom: string;
  code_oaci: string | null;
  callsign_telephonie: string | null;
  vban: string | null;
  pdg_identifiant: string;
  pourcentage_salaire: number;
  prix_billet_pax: number;
  prix_kg_cargo: number;
  logo_url: string | null;
  alliance_id: string | null;
}

interface Employe {
  pourcentage_salaire: number | null;
  id: string;
  piloteId: string;
  identifiant: string;
  heures: number;
  role: string;
}

interface Props {
  compagniesDisponibles: CompagnieOption[];
  selectedCompagnieId: string;
  compagnie: Compagnie;
  employes: Employe[];
  isPdg: boolean;
  isLeader?: boolean;
  soldeCompagnie: number;
}

function formatHeures(minutes: number): string {
  if (!minutes) return '0h';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}min` : `${h}h`;
}

export default function MaCompagnieClient({
  compagniesDisponibles,
  selectedCompagnieId,
  compagnie,
  employes,
  isPdg,
  isLeader: isLeaderProp,
  soldeCompagnie
}: Props) {
  const isLeader = isLeaderProp ?? isPdg;
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [activeSection, setActiveSection] = useState('direction');
  useEffect(() => {
    const syncSection = () => {
      const hash = window.location.hash.slice(1);
      const section = hash === 'flotte' ? 'operations' : hash === 'portes' ? 'reseau' : hash;
      const allowed = isLeader
        ? ['direction', 'equipe', 'operations', 'reseau', 'finances', 'recherche', 'rse', 'services', 'parametres']
        : ['direction', 'equipe', 'operations'];
      setActiveSection(allowed.includes(section) ? section : 'direction');
      if (hash === 'flotte' || (hash === 'portes' && isLeader)) {
        requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: 'start' }));
      }
    };
    syncSection();
    window.addEventListener('hashchange', syncSection);
    return () => window.removeEventListener('hashchange', syncSection);
  }, [isLeader]);

  function selectSection(section: string) {
    setActiveSection(section);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${section}`);
  }
  const [pourcentageSalaire, setPourcentageSalaire] = useState(compagnie.pourcentage_salaire.toString());
  const [prixBillet, setPrixBillet] = useState(compagnie.prix_billet_pax.toString());
  const [prixCargo, setPrixCargo] = useState(compagnie.prix_kg_cargo.toString());
  const [codeOaci, setCodeOaci] = useState(compagnie.code_oaci || '');
  const [callsignTel, setCallsignTel] = useState(compagnie.callsign_telephonie || '');
  const [saving, setSaving] = useState(false);
  const [identityRefresh, setIdentityRefresh] = useState(0);
  useEffect(() => {
    setCodeOaci(compagnie.code_oaci || '');
    setCallsignTel(compagnie.callsign_telephonie || '');
  }, [compagnie.id, compagnie.code_oaci, compagnie.callsign_telephonie]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Logo compagnie
  const [logoUrl, setLogoUrl] = useState<string | null>(compagnie.logo_url);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [logoSuccess, setLogoSuccess] = useState('');

  // Recrutement
  const [showRecrutement, setShowRecrutement] = useState(false);
  const [searchPilote, setSearchPilote] = useState('');
  const [pilotesRecherche, setPilotesRecherche] = useState<Array<{id: string; identifiant: string}>>([]);
  const [selectedPilote, setSelectedPilote] = useState<{id: string; identifiant: string} | null>(null);
  const [messageInvitation, setMessageInvitation] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [invitationsEnvoyees, setInvitationsEnvoyees] = useState<Array<{id: string; pilote: {id: string; identifiant: string}; statut: string; created_at: string}>>([]);
  const [loadingInvitations, setLoadingInvitations] = useState(false);
  const [quittingAlliance, setQuittingAlliance] = useState(false);
  const [roleLoading, setRoleLoading] = useState<string | null>(null);
  const [fireConfirm, setFireConfirm] = useState<{ empId: string; identifiant: string; step: 1 | 2 } | null>(null);
  const [fireLoading, setFireLoading] = useState(false);

  async function handleFireEmployee() {
    if (!fireConfirm) return;
    setFireLoading(true);
    try {
      const res = await fetch(`/api/compagnies/employes?id=${fireConfirm.empId}`, { method: 'DELETE' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Erreur');
      toast.success(`${fireConfirm.identifiant} a ete licencie`);
      setFireConfirm(null);
      startTransition(() => router.refresh());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setFireLoading(false);
    }
  }

  async function handleChangeRole(empId: string, newRole: 'employe' | 'co_pdg') {
    const label = newRole === 'co_pdg' ? 'Promouvoir en co-PDG' : 'Rétrograder en employé';
    if (!confirm(`${label} ?`)) return;
    setRoleLoading(empId);
    try {
      const res = await fetch('/api/compagnies/employes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: empId, role: newRole }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Erreur');
      startTransition(() => router.refresh());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setRoleLoading(null);
    }
  }

  // Charger les invitations envoyées
  const loadInvitations = useCallback(async () => {
    setLoadingInvitations(true);
    try {
      const res = await fetch(`/api/recrutement?type=envoyees&compagnie_id=${compagnie.id}`);
      if (res.ok) {
        const data = await res.json();
        setInvitationsEnvoyees(data.map((inv: any) => ({
          id: inv.id,
          pilote: Array.isArray(inv.pilote) ? inv.pilote[0] : inv.pilote,
          statut: inv.statut,
          created_at: inv.created_at
        })));
      }
    } catch (e) {
      console.error('Erreur chargement invitations:', e);
    } finally {
      setLoadingInvitations(false);
    }
  }, [compagnie.id]);

  useEffect(() => {
    if (isLeader && compagnie.id) {
      loadInvitations();
    }
  }, [isLeader, compagnie.id, loadInvitations]);

  // Recherche de pilotes
  async function handleSearchPilote(query: string) {
    setSearchPilote(query);
    if (query.length < 2) {
      setPilotesRecherche([]);
      return;
    }
    try {
      const res = await fetch(`/api/pilotes/search?q=${encodeURIComponent(query)}`);
      if (res.ok) {
        const data = await res.json();
        // Exclure les pilotes déjà employés
        const employeIds = employes.map(e => e.piloteId);
        setPilotesRecherche(data.filter((p: any) => !employeIds.includes(p.id)));
      }
    } catch (e) {
      console.error('Erreur recherche pilotes:', e);
    }
  }

  async function handleEnvoyerInvitation() {
    if (!selectedPilote) return;
    setSendingInvite(true);
    setError('');

    try {
      const res = await fetch('/api/recrutement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          compagnie_id: compagnie.id,
          pilote_id: selectedPilote.id,
          message_invitation: messageInvitation || null
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');

      setSuccess(data.message || 'Invitation envoyée !');
      setSelectedPilote(null);
      setSearchPilote('');
      setMessageInvitation('');
      setPilotesRecherche([]);
      loadInvitations();
      setTimeout(() => setSuccess(''), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setSendingInvite(false);
    }
  }

  async function handleAnnulerInvitation(invitationId: string) {
    if (!confirm('Annuler cette invitation ?')) return;

    try {
      const res = await fetch(`/api/recrutement?id=${invitationId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');

      setSuccess('Invitation annulée');
      loadInvitations();
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  }

  async function handleUploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setLogoError('Le fichier doit être une image');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setLogoError('Fichier trop volumineux (max 5 MB)');
      return;
    }
    setUploadingLogo(true);
    setLogoError('');
    setLogoSuccess('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('compagnie_id', compagnie.id);
      const res = await fetch('/api/compagnies/logo', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      setLogoUrl(data.logo_url);
      setLogoSuccess(`Logo mis à jour ! ${data.cartes_mises_a_jour} carte(s) mise(s) à jour.`);
      setTimeout(() => setLogoSuccess(''), 5000);
      startTransition(() => router.refresh());
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Erreur upload');
    } finally {
      setUploadingLogo(false);
      // Reset input
      e.target.value = '';
    }
  }

  async function handleDeleteLogo() {
    if (!confirm('Supprimer le logo de la compagnie ? Il sera retiré de toutes les cartes des employés.')) return;
    setUploadingLogo(true);
    setLogoError('');
    try {
      const res = await fetch(`/api/compagnies/logo?compagnie_id=${compagnie.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      setLogoUrl(null);
      setLogoSuccess('Logo supprimé');
      setTimeout(() => setLogoSuccess(''), 3000);
      startTransition(() => router.refresh());
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setUploadingLogo(false);
    }
  }

  function handleCompagnieChange(e: React.ChangeEvent<HTMLSelectElement>) {
    router.push(`/ma-compagnie?c=${e.target.value}#${activeSection}`);
  }

  async function handleQuitterAlliance() {
    if (!compagnie.alliance_id || !confirm('Quitter l\'alliance ? Votre compagnie ne sera plus membre.')) return;
    setQuittingAlliance(true);
    setError('');
    try {
      const res = await fetch(`/api/alliances/${compagnie.alliance_id}/quitter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ compagnie_id: compagnie.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      setSuccess('Vous avez quitté l\'alliance.');
      setTimeout(() => setSuccess(''), 3000);
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setQuittingAlliance(false);
    }
  }

  async function handleSaveSettings() {
    setError('');
    setSuccess('');
    setSaving(true);

    try {
      const res = await fetch(`/api/compagnies/${compagnie.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pourcentage_salaire: financialInput(pourcentageSalaire, 'Salaire (%)', 100, true),
          prix_billet_pax: financialInput(prixBillet, 'Prix du billet', 10_000_000),
          prix_kg_cargo: financialInput(prixCargo, 'Prix du fret', 1_000_000),
          code_oaci: codeOaci || null,
          callsign_telephonie: callsignTel || null,
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');

      setSuccess(data.identity_request
        ? 'Demande transmise à l’IFSA. Continuez à utiliser les appellations actuelles jusqu’à son approbation.'
        : 'Paramètres sauvegardés');
      setCodeOaci(data.code_oaci || '');
      setCallsignTel(data.callsign_telephonie || '');
      setIdentityRefresh(value => value + 1);
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setSaving(false);
    }
  }

  // Les panneaux restent montés pour conserver les formulaires lors de la navigation.
  const navSections: { id: string; label: string; icon: typeof Users; show: boolean }[] = [
    { id: 'direction', label: isLeader ? 'Direction' : 'Vue d’ensemble', icon: Building2, show: true },
    { id: 'equipe', label: 'Équipe', icon: Users, show: true },
    { id: 'operations', label: 'Exploitation', icon: Plane, show: true },
    { id: 'reseau', label: 'Réseau', icon: Route, show: isLeader },
    { id: 'finances', label: 'Finances', icon: DollarSign, show: isLeader },
    { id: 'recherche', label: 'Recherche', icon: FlaskConical, show: isLeader },
    { id: 'rse', label: 'Actions RSE', icon: Leaf, show: isLeader },
    { id: 'services', label: 'Services et contrats', icon: SlidersHorizontal, show: isLeader },
    { id: 'parametres', label: 'Paramètres', icon: Settings, show: isLeader },
  ];

  const totalPilotes = employes.length;
  const totalHeuresMin = employes.reduce((s, e) => s + (e.heures || 0), 0);
  const totalHeuresAffichees = formatHeures(totalHeuresMin);

  return (
    <div className={`${styles.workspace} space-y-5`}>
      {/* === IDENTITÉ DE LA COMPAGNIE === */}
      <header className="card workspace-banner overflow-hidden border-slate-700/70 p-0">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="relative shrink-0">
                {logoUrl ? (
                  <Image
                    src={logoUrl}
                    alt={`Logo ${compagnie.nom}`}
                    width={48}
                    height={48}
                    className="h-12 w-12 rounded-lg border border-slate-600 object-contain bg-white p-1"
                    unoptimized
                  />
                ) : (
                  <div className="h-12 w-12 rounded-lg bg-slate-800/80 flex items-center justify-center">
                    <Building2 className="h-6 w-6 text-sky-400" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {compagniesDisponibles.length > 1 ? (
                    <div className="relative inline-flex items-center">
                      <h1 className="sr-only">{compagnie.nom}</h1>
                      <select
                        aria-label="Compagnie affichée"
                        value={selectedCompagnieId}
                        onChange={handleCompagnieChange}
                        className={`${styles.companySelect} text-xl sm:text-2xl font-bold text-slate-100 bg-transparent border-none cursor-pointer hover:text-sky-300 transition-colors appearance-none pr-7`}
                        style={{ backgroundImage: 'none' }}
                      >
                        {compagniesDisponibles.map(c => (
                          <option key={c.id} value={c.id} className="bg-slate-800 text-slate-100">
                            {c.nom}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="h-5 w-5 text-slate-400 -ml-6 pointer-events-none" />
                    </div>
                  ) : (
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-100 truncate">{compagnie.nom}</h1>
                  )}
                  {isLeader && (
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ring-1 ${isPdg ? 'bg-amber-500/20 text-amber-300 ring-amber-400/30' : 'bg-sky-500/20 text-sky-300 ring-sky-400/30'}`}>
                      <Crown className="h-3.5 w-3.5" />
                      {isPdg ? 'PDG' : 'Co-PDG'}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 flex-wrap text-sm text-slate-400">
                  {compagnie.code_oaci && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-xs font-mono ring-1 ring-sky-400/30">
                      {compagnie.code_oaci}
                    </span>
                  )}
                  {compagnie.callsign_telephonie && (
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      <Radio className="h-3.5 w-3.5 text-sky-400" />
                      {compagnie.callsign_telephonie}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Crown className="h-3.5 w-3.5 text-amber-400" />
                    {compagnie.pdg_identifiant}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {compagnie.alliance_id && <Link href="/alliance" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm text-slate-300 hover:bg-slate-800"><Users aria-hidden className="h-4 w-4" />Alliance</Link>}
              <Link href="/logbook/depot-plan-vol" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-sky-600/60 bg-sky-500/10 px-3 text-sm font-semibold text-sky-200 hover:bg-sky-500/20">Préparer un vol<ArrowUpRight aria-hidden className="h-4 w-4" /></Link>
            </div>
          </div>
        </div>

        {/* Hero stats KPI */}
        {isLeader && (
          <div className="grid grid-cols-2 md:grid-cols-4 border-t border-slate-700/40 divide-x divide-slate-700/40">
            <Link href="/felitz-bank" className="group p-4 transition-colors hover:bg-emerald-500/5">
              <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <DollarSign className="h-3.5 w-3.5" /> Solde
              </p>
              <p className={`mt-1 text-xl font-bold tabular-nums ${soldeCompagnie > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {soldeCompagnie.toLocaleString('fr-FR')} <span className="text-sm font-medium">F$</span>
              </p>
              <p className="text-[10px] text-slate-500 group-hover:text-emerald-300 transition-colors">Voir les transactions →</p>
            </Link>
            <div className="p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" /> Équipe
              </p>
              <p className="mt-1 text-xl font-bold text-sky-300 tabular-nums">{totalPilotes}</p>
              <p className="text-[10px] text-slate-500">{totalHeuresAffichees} cumulées</p>
            </div>
            <div className="p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <DollarSign className="h-3.5 w-3.5" /> Salaire pilotes
              </p>
              <p className="mt-1 text-xl font-bold text-amber-300 tabular-nums">{compagnie.pourcentage_salaire}%</p>
              <p className="text-[10px] text-slate-500">du revenu vol</p>
            </div>
            <div className="p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Plane className="h-3.5 w-3.5" /> Tarifs
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-200 tabular-nums">
                <span className="text-sky-300">{compagnie.prix_billet_pax}</span>
                <span className="text-slate-500 text-xs"> F$/pax · </span>
                <span className="text-amber-300">{compagnie.prix_kg_cargo}</span>
                <span className="text-slate-500 text-xs"> F$/kg</span>
              </p>
              <p className="text-[10px] text-slate-500">par défaut</p>
            </div>
          </div>
        )}
        <nav aria-label="Rubriques de la compagnie" className={styles.navigation}>
          {navSections.filter(s => s.show).map(s => {
            const Icon = s.icon;
            return <a key={s.id} href={'#' + s.id} aria-current={activeSection === s.id ? 'page' : undefined}
              onClick={event => { event.preventDefault(); selectSection(s.id); }} className={styles.navLink}>
              <Icon aria-hidden className="h-4 w-4 shrink-0" />{s.label}
            </a>;
          })}
        </nav>
      </header>

      {(error || success) && activeSection !== 'parametres' && <p role={error ? 'alert' : 'status'} className={'rounded-lg border p-3 text-sm ' + (error ? 'border-red-800 text-red-200' : 'border-emerald-800 text-emerald-200')}>{error || success}</p>}
      <CompanyDevelopment compagnieId={compagnie.id} canManage={isLeader} section={activeSection} onBalanceChange={() => startTransition(() => router.refresh())} />

      <section hidden={activeSection !== 'direction'} data-company-panel id="direction" aria-label="Vue d’ensemble de la compagnie" className="space-y-5 scroll-mt-28">
        {isLeader && <CompanyPerformance id={compagnie.id} balance={soldeCompagnie} />}
        <details className="rounded-xl border border-slate-700/70 bg-slate-900/50 p-4" open={!isLeader}>
          <summary className="cursor-pointer text-sm font-semibold text-slate-300">Identité et coordonnées de la compagnie</summary>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-slate-500">Identité radio</dt><dd className="mt-1 font-mono text-slate-200">{compagnie.code_oaci || 'Code non renseigné'}<span className="mt-1 block font-sans text-xs text-slate-400">{compagnie.callsign_telephonie || 'Radiophonie non renseignée'}</span></dd></div>
            <div><dt className="text-xs text-slate-500">Présidence</dt><dd className="mt-1 text-slate-200">{compagnie.pdg_identifiant}</dd></div>
            <div><dt className="text-xs text-slate-500">VBAN entreprise</dt><dd className="mt-1 break-all font-mono text-xs text-slate-200">{compagnie.vban || 'Non renseigné'}</dd></div>
            <div><dt className="text-xs text-slate-500">Tarifs par défaut</dt><dd className="mt-1 text-slate-200">{compagnie.prix_billet_pax} F$/pax · {compagnie.prix_kg_cargo} F$/kg<span className="mt-1 block text-xs text-slate-400">Salaire pilotes : {compagnie.pourcentage_salaire} %</span></dd></div>
          </dl>
        </details>

      </section>

      {/* === SECTION : EQUIPE === */}
      <section hidden={activeSection !== 'equipe'} data-company-panel id="equipe" className="space-y-6 scroll-mt-28">
      <div className="grid gap-6">
        {/* Liste des pilotes */}
        <div className="card transition-all duration-200 hover:border-slate-600/60 hover:shadow-lg hover:shadow-sky-500/5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
              <Users className="h-5 w-5 text-sky-400" />
              Pilotes ({employes.length})
            </h2>
            {isLeader && (
              <button
                onClick={() => setShowRecrutement(!showRecrutement)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  showRecrutement
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                }`}
              >
                <UserPlus className="h-4 w-4" />
                Recruter
              </button>
            )}
          </div>
          {employes.length > 0 ? (
            <div className="space-y-2 max-h-64 overflow-y-auto stagger-enter">
              {employes.map((emp) => (
                <div
                  key={emp.id}
                  className="flex flex-col gap-2 bg-slate-800/30 rounded-lg p-3 border border-slate-700/30 transition-all duration-200 hover:bg-slate-800/50 hover:border-slate-600/40 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-slate-200 font-medium">{emp.identifiant}</span>
                    {emp.role === 'co_pdg' && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500/20 text-amber-400 border border-amber-500/30">
                        Co-PDG
                      </span>
                    )}
                    <span className="text-xs text-slate-400 flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatHeures(emp.heures)}
                    </span>
                  </div>
                  {isPdg && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {emp.role === 'co_pdg' ? (
                        <button
                          onClick={() => handleChangeRole(emp.id, 'employe')}
                          disabled={roleLoading === emp.id}
                          className="text-xs px-2.5 py-1.5 rounded bg-red-500/10 text-red-400 hover:text-red-300 hover:bg-red-500/20 disabled:opacity-50 min-h-[32px]"
                          title="Rétrograder en employé"
                        >
                          {roleLoading === emp.id ? '…' : 'Rétrograder'}
                        </button>
                      ) : (
                        <button
                          onClick={() => handleChangeRole(emp.id, 'co_pdg')}
                          disabled={roleLoading === emp.id}
                          className="text-xs px-2.5 py-1.5 rounded bg-amber-500/10 text-amber-400 hover:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 min-h-[32px]"
                          title="Promouvoir co-PDG"
                        >
                          {roleLoading === emp.id ? '…' : 'Co-PDG'}
                        </button>
                      )}
                      <button
                        onClick={() => setFireConfirm({ empId: emp.id, identifiant: emp.identifiant, step: 1 })}
                        className="text-xs px-2.5 py-1.5 rounded bg-red-600/20 text-red-500 hover:text-red-400 hover:bg-red-600/30 min-h-[32px]"
                        title="Licencier"
                      >
                        Licencier
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-slate-400 text-sm">Aucun pilote employé.</p>
          )}
        </div>
      </div>

      {/* Modal licenciement double confirmation */}
      {fireConfirm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in" onClick={() => setFireConfirm(null)}>
          <div className="bg-slate-800 rounded-xl border border-slate-700 p-6 max-w-md w-full mx-4 max-h-[90dvh] overflow-y-auto animate-slide-up" onClick={e => e.stopPropagation()}>
            {fireConfirm.step === 1 && (
              <>
                <h3 className="text-lg font-semibold text-slate-100 mb-3">Licencier {fireConfirm.identifiant} ?</h3>
                <p className="text-sm text-slate-400 mb-5">Ce pilote sera retire de la compagnie et perdra son poste.</p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setFireConfirm({ ...fireConfirm, step: 2 })}
                    className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors"
                  >
                    Oui, licencier
                  </button>
                  <button onClick={() => setFireConfirm(null)} className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg font-medium transition-colors">
                    Annuler
                  </button>
                </div>
              </>
            )}
            {fireConfirm.step === 2 && (
              <>
                <h3 className="text-lg font-semibold text-red-400 mb-3">Confirmation finale</h3>
                <p className="text-sm text-slate-300 mb-5">
                  <span className="font-bold text-red-400">{fireConfirm.identifiant}</span> sera definitivement licencie de la compagnie. Cette action est irreversible.
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={handleFireEmployee}
                    disabled={fireLoading}
                    className="flex-1 px-4 py-2 bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white rounded-lg font-bold transition-colors"
                  >
                    {fireLoading ? 'Licenciement…' : 'Confirmer le licenciement'}
                  </button>
                  <button onClick={() => setFireConfirm(null)} disabled={fireLoading} className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg font-medium transition-colors">
                    Retour
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Section Recrutement (toujours dans la section Equipe) */}
      {isLeader && showRecrutement && (
        <div className="card border-emerald-500/30 bg-emerald-500/5 animate-slide-up">
          <h2 className="text-lg font-semibold text-slate-100 mb-4 flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-emerald-400" />
            Recruter un pilote
          </h2>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Formulaire d'invitation */}
            <div className="space-y-4">
              <div>
                <label className="label">Rechercher un pilote</label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchPilote}
                    onChange={(e) => handleSearchPilote(e.target.value)}
                    placeholder="Entrez un identifiant..."
                    className="input w-full pl-10"
                  />
                </div>

                {/* Résultats de recherche */}
                {pilotesRecherche.length > 0 && !selectedPilote && (
                  <div className="mt-2 bg-slate-800 rounded-lg border border-slate-700 max-h-40 overflow-y-auto">
                    {pilotesRecherche.map((pilote) => (
                      <button
                        key={pilote.id}
                        onClick={() => {
                          setSelectedPilote(pilote);
                          setSearchPilote(pilote.identifiant);
                          setPilotesRecherche([]);
                        }}
                        className="w-full px-4 py-2 text-left text-slate-200 hover:bg-slate-700 transition-colors"
                      >
                        {pilote.identifiant}
                      </button>
                    ))}
                  </div>
                )}

                {/* Pilote sélectionné */}
                {selectedPilote && (
                  <div className="mt-2 flex items-center gap-2 bg-emerald-500/20 rounded-lg px-3 py-2">
                    <Check className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-300 font-medium">{selectedPilote.identifiant}</span>
                    <button
                      onClick={() => {
                        setSelectedPilote(null);
                        setSearchPilote('');
                      }}
                      className="ml-auto text-slate-400 hover:text-slate-200"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="label">Message personnalisé (optionnel)</label>
                <textarea
                  value={messageInvitation}
                  onChange={(e) => setMessageInvitation(e.target.value)}
                  placeholder="Bonjour, nous serions ravis de vous accueillir dans notre équipe..."
                  rows={3}
                  className="input w-full resize-none"
                />
              </div>

              <button
                onClick={handleEnvoyerInvitation}
                disabled={!selectedPilote || sendingInvite}
                className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {sendingInvite ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Envoyer l&apos;invitation
              </button>
            </div>

            {/* Invitations en attente */}
            <div>
              <h3 className="text-sm font-medium text-slate-400 mb-3">Invitations envoyées</h3>
              {loadingInvitations ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                </div>
              ) : invitationsEnvoyees.length === 0 ? (
                <p className="text-slate-500 text-sm">Aucune invitation envoyée.</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {invitationsEnvoyees.map((inv) => (
                    <div
                      key={inv.id}
                      className={`flex items-center justify-between p-3 rounded-lg border ${
                        inv.statut === 'en_attente'
                          ? 'bg-amber-500/10 border-amber-500/30'
                          : inv.statut === 'acceptee'
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'bg-red-500/10 border-red-500/30'
                      }`}
                    >
                      <div>
                        <p className="text-slate-200 font-medium">{inv.pilote?.identifiant || 'Inconnu'}</p>
                        <p className="text-xs text-slate-500">
                          {toLocaleDateStringUTC(inv.created_at)} UTC
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-medium px-2 py-1 rounded ${
                          inv.statut === 'en_attente'
                            ? 'bg-amber-500/20 text-amber-300'
                            : inv.statut === 'acceptee'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : inv.statut === 'refusee'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-slate-500/20 text-slate-300'
                        }`}>
                          {inv.statut === 'en_attente' ? 'En attente' :
                           inv.statut === 'acceptee' ? 'Acceptée' :
                           inv.statut === 'refusee' ? 'Refusée' : 'Annulée'}
                        </span>
                        {inv.statut === 'en_attente' && (
                          <button
                            onClick={() => handleAnnulerInvitation(inv.id)}
                            className="text-red-400 hover:text-red-300"
                            title="Annuler"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      </section>
      {/* === FIN SECTION EQUIPE === */}

      <section hidden={activeSection !== 'operations'} data-company-panel id="operations" aria-labelledby="company-operations-title" className="space-y-5 scroll-mt-28">
        <div><h2 id="company-operations-title" className="text-xl font-semibold text-slate-100">Exploitation</h2><p className="mt-1 text-sm text-slate-400">Appareils, autorisations, entretien et vols de repositionnement.</p></div>
      {/* === SECTION : FLOTTE === */}
      <div id="flotte" className="space-y-6 scroll-mt-28">
        {isLeader && <CompagnieLocationsClient compagnieId={compagnie.id} />}
        <CompagnieAutorisationsClient compagnieId={compagnie.id} isPdg={isLeader} />
        <CompagnieAvionsClient compagnieId={compagnie.id} soldeCompagnie={soldeCompagnie} isPdg={isLeader} allianceId={compagnie.alliance_id} />
      </div>


        {isLeader && <>
          <div className="card transition-all duration-200 hover:border-slate-600/60 hover:shadow-lg hover:shadow-amber-500/5">
            <h2 className="text-lg font-semibold text-slate-100 mb-4 flex items-center gap-2">
              <Route className="h-5 w-5 text-amber-400" />
              Tarifs par liaison
            </h2>
            <TarifsLiaisonsClient
              compagnieId={compagnie.id}
              prixBilletDefaut={compagnie.prix_billet_pax}
            />
          </div>

        </>}
        <CompagnieReparationsClient compagnieId={compagnie.id} isPdg={isLeader} />
        {isLeader && <CompagnieVolsFerryClient compagnieId={compagnie.id} />}
      </section>

      {isLeader && <section hidden={activeSection !== 'reseau'} data-company-panel id="reseau" aria-labelledby="company-network-title" className="space-y-5 scroll-mt-28">
        <div><h2 id="company-network-title" className="text-xl font-semibold text-slate-100">Réseau et implantation</h2><p className="mt-1 text-sm text-slate-400">Hubs, hangars et priorités de stationnement de la compagnie.</p></div>
        <CompagnieHubsClient compagnieId={compagnie.id} />
        <div id="portes" className="card scroll-mt-28"><CompagniePrioritesPortesClient compagnieId={compagnie.id} isPdg={isLeader} /></div>
      </section>}

      {/* === SECTION : FINANCES === */}
      {isLeader && (
        <section hidden={activeSection !== 'finances'} data-company-panel id="finances" className="space-y-6 scroll-mt-28">
          <div className="card space-y-4">
            <h2 className="text-lg font-semibold text-slate-100">Salaires des pilotes</h2>
            <p className="text-sm text-slate-400">Par défaut, chaque pilote utilise le taux général de la compagnie ({compagnie.pourcentage_salaire} %). Le PDG et les co-PDG peuvent définir un taux individuel ou vider le champ pour rétablir le taux général. Les devis déjà établis conservent leur salaire convenu.</p>
            {employes.length === 0 && <p className="text-sm text-slate-400">Aucun pilote employé.</p>}
            {employes.map(emp => (
              <div key={emp.id} className="space-y-2 rounded-lg border border-slate-700 bg-slate-800/30 p-3">
                <p className="font-medium text-slate-200">{emp.identifiant} <span className="text-xs text-slate-400">{emp.pourcentage_salaire == null ? `Taux compagnie · ${compagnie.pourcentage_salaire} %` : `Taux personnalisé · ${emp.pourcentage_salaire} %`}</span></p>
                <PilotSalaryEditor key={`${emp.id}:${emp.pourcentage_salaire}`} id={emp.id} name={emp.identifiant} value={emp.pourcentage_salaire} fallback={compagnie.pourcentage_salaire} />
              </div>
            ))}
          </div>
          <CompagniePretClient compagnieId={compagnie.id} />

          <Link
            href="/felitz-bank"
            className="card group flex items-center gap-4 transition-all duration-200 hover:bg-slate-800/70 hover:border-emerald-500/40 hover:shadow-lg hover:shadow-emerald-500/10 hover:-translate-y-0.5"
          >
            <div className="p-3 rounded-lg bg-emerald-500/20 transition-transform duration-200 group-hover:scale-110">
              <DollarSign className="h-6 w-6 text-emerald-400 group-hover:animate-pulse-soft" />
            </div>
            <div className="flex-1">
              <p className="font-semibold text-slate-200">Gérer les finances</p>
              <p className="text-sm text-slate-400">Accéder au compte Felitz Bank de la compagnie</p>
            </div>
            <span className="text-emerald-400 text-xl group-hover:translate-x-1 transition-transform">→</span>
          </Link>
        </section>
      )}

      {isLeader && <section hidden={activeSection !== 'parametres'} data-company-panel id="parametres" aria-labelledby="company-settings-title" className="space-y-4 scroll-mt-28">
        <div><h2 id="company-settings-title" className="text-xl font-semibold text-slate-100">Identité et paramètres</h2><p className="mt-1 text-sm text-slate-400">Réglages par défaut, identité radio et logo de la compagnie.</p></div>
        <div id="company-settings-content">
      {/* Paramètres PDG / Co-PDG */}
      {isLeader && (
        <div className="card border-sky-500/30 bg-sky-500/5 animate-slide-up">
          <h2 className="text-lg font-semibold text-slate-100 mb-4 flex items-center gap-2">
            <Settings className="h-5 w-5 text-sky-400" />
            Paramètres de la compagnie
          </h2>

          {error && <p className="text-red-400 text-sm mb-3">{error}</p>}
          {success && <p className="text-emerald-400 text-sm mb-3">{success}</p>}

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-emerald-400" />
                Salaire pilotes (%)
              </label>
              <input
                type="number"
                value={pourcentageSalaire}
                onChange={(e) => setPourcentageSalaire(e.target.value)}
                min="0"
                max="100"
                className="input w-full"
              />
              <p className="text-xs text-slate-500 mt-1">% du revenu reversé aux pilotes</p>
            </div>
            <div>
              <label className="label flex items-center gap-2">
                <Users className="h-4 w-4 text-sky-400" />
                Prix billet passager (F$)
              </label>
              <input
                type="number"
                value={prixBillet}
                step="0.01"
                onChange={(e) => setPrixBillet(e.target.value)}
                min="0"
                className="input w-full"
              />
            </div>
            <div>
              <label className="label flex items-center gap-2">
                <Plane className="h-4 w-4 text-amber-400" />
                Prix cargo/kg (F$)
              </label>
              <input
                type="number"
                value={prixCargo}
                step="0.01"
                onChange={(e) => setPrixCargo(e.target.value)}
                min="0"
                className="input w-full"
              />
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-700">
            <h3 className="text-sm font-semibold text-slate-200 mb-3 flex items-center gap-2">
              <Radio className="h-4 w-4 text-sky-400" />
              Identité radio (Callsign)
            </h3>
            <p className="text-xs text-slate-400 mb-3">
              Le code OACI sert de préfixe au numéro de vol (ex: AFR4546). Le nom radio est affiché aux contrôleurs ATC (ex: AIRFRANCE).
            </p>
            <p className="text-sm text-amber-200 mb-3">Toute modification du code OACI ou de la radiophonie doit être vérifiée et approuvée par l’IFSA. Tant que l’autorisation n’est pas accordée, la compagnie et ses pilotes doivent utiliser les appellations actuelles, jamais les nouvelles valeurs proposées.</p>
            <p className="text-sm text-slate-300 mb-3">Valeurs actives : {compagnie.code_oaci || 'Code non renseigné'} / {compagnie.callsign_telephonie || 'Radiophonie non renseignée'}</p>
            <CompanyIdentityRequests compagnieId={compagnie.id} refreshKey={identityRefresh} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Code OACI proposé (3 lettres)</label>
                <input
                  type="text"
                  value={codeOaci}
                  onChange={(e) => setCodeOaci(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
                  maxLength={3}
                  placeholder="AFR"
                  className="input w-full font-mono uppercase"
                />
                <p className="text-xs text-slate-500 mt-1">Ex: AFR, DLH, BAW, UAE, SBU</p>
              </div>
              <div>
                <label className="label">Nom radio proposé (téléphonie)</label>
                <input
                  type="text"
                  value={callsignTel}
                  onChange={(e) => setCallsignTel(e.target.value.toUpperCase())}
                  maxLength={30}
                  placeholder="AIRFRANCE"
                  className="input w-full font-mono uppercase"
                />
                <p className="text-xs text-slate-500 mt-1">Ex: AIRFRANCE, LUFTHANSA, SPEEDBIRD</p>
              </div>
            </div>
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={saving}
            className="btn-primary mt-4 flex items-center gap-2"
          >
            {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Sauvegarder
          </button>

          {/* Section Logo */}
          <div className="mt-6 pt-6 border-t border-slate-700">
            <h3 className="text-sm font-semibold text-slate-200 mb-3 flex items-center gap-2">
              <ImagePlus className="h-4 w-4 text-sky-400" />
              Logo de la compagnie
            </h3>
            <p className="text-xs text-slate-400 mb-3">
              Ce logo sera automatiquement appliqué sur les cartes d&apos;identité de tous vos employés et de vous-même.
              Les cartes staff (noires) ne sont pas affectées.
            </p>
            {logoError && <p className="text-red-400 text-sm mb-2">{logoError}</p>}
            {logoSuccess && <p className="text-emerald-400 text-sm mb-2">{logoSuccess}</p>}

            <div className="flex items-center gap-4">
              {logoUrl ? (
                <div className="relative group">
                  <Image
                    src={logoUrl}
                    alt="Logo compagnie"
                    width={80}
                    height={80}
                    className="rounded-lg border border-slate-600 object-contain bg-white p-1"
                    unoptimized
                  />
                  <button
                    onClick={handleDeleteLogo}
                    disabled={uploadingLogo}
                    className="absolute -top-2 -right-2 bg-red-600 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500"
                    title="Supprimer le logo"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <div className="w-20 h-20 rounded-lg border-2 border-dashed border-slate-600 flex items-center justify-center text-slate-500">
                  <ImagePlus className="h-6 w-6" />
                </div>
              )}
              <div>
                <label className="btn-primary text-sm cursor-pointer flex items-center gap-2">
                  {uploadingLogo ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ImagePlus className="h-4 w-4" />
                  )}
                  {logoUrl ? 'Changer le logo' : 'Uploader un logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleUploadLogo}
                    disabled={uploadingLogo}
                  />
                </label>
                <p className="text-xs text-slate-500 mt-1">PNG, JPG, max 5 MB</p>
              </div>
            </div>
          </div>
        </div>
      )}

        </div>
        {compagnie.alliance_id && <div className="rounded-xl border border-red-900/60 bg-red-950/10 p-4"><h3 className="font-semibold text-slate-200">Appartenance à l’alliance</h3><p className="mt-1 text-sm text-slate-400">Quitter l’alliance retire votre compagnie du réseau commun.</p><button type="button" onClick={handleQuitterAlliance} disabled={quittingAlliance} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-800 px-3 text-sm text-red-200 hover:bg-red-900/30 disabled:opacity-50"><LogOut aria-hidden className="h-4 w-4" />{quittingAlliance ? 'En cours…' : 'Quitter l’alliance'}</button></div>}
      </section>}
    </div>
  );
}
