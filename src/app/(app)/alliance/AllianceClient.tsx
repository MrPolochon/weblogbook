'use client';

import { useState, useEffect, useCallback } from 'react';
import { fetchJson } from '@/lib/fetch-json';
import {
  Users, Building2, Crown, Settings, Landmark, Loader2,
  Megaphone, Plane, Wallet, ShieldCheck, UserMinus, ArrowRightLeft,
  Send, HandCoins, Star, Check, X, ChevronDown, ChevronUp, MessageSquare,
  ChevronRight, TrendingUp, Globe, Wrench,
} from 'lucide-react';

interface Parametres {
  codeshare_actif: boolean;
  codeshare_pourcent: number;
  taxe_alliance_actif: boolean;
  taxe_alliance_pourcent: number;
  transfert_avions_actif: boolean;
  pret_avions_actif: boolean;
  don_avions_actif: boolean;
  partage_hubs_actif: boolean;
  /** Si false, seul le président peut virer depuis le compte alliance. */
  virement_vice_president_autorise?: boolean;
}

interface Membre {
  id: string;
  compagnie_id: string;
  role: string;
  joined_at: string;
  codeshare_pourcent: number;
  compagnie: { id: string; nom: string } | null;
}

interface Alliance {
  id: string;
  nom: string;
  description?: string;
  logo_url?: string;
  devise?: string;
  created_at: string;
  created_by_compagnie_id: string;
  parametres: Parametres | null;
  nb_membres?: number;
  my_compagnie_id: string | null;
  my_compagnie_nom?: string | null;
  my_compagnie_ids?: string[];
  my_compagnie_noms?: string[];
  my_role: string | null;
}

interface Annonce {
  id: string;
  titre: string;
  contenu: string;
  important: boolean;
  created_at: string;
  auteur_id: string;
}

interface Transfert {
  id: string;
  type_transfert: string;
  compagnie_avion_id: string;
  compagnie_source_id: string;
  compagnie_dest_id: string | null;
  prix: number | null;
  duree_jours: number | null;
  statut: string;
  created_at: string;
  avion_label?: string | null;
  avion_immat?: string;
  avion_type?: string;
}

interface DemandeFonds {
  id: string;
  compagnie_id: string;
  montant: number;
  motif: string;
  statut: string;
  created_at: string;
}

interface Contribution {
  id: string;
  compagnie_id: string;
  montant: number;
  libelle: string;
  created_at: string;
  compagnie_nom?: string | null;
}

interface Invitation {
  id: string;
  compagnie_id: string;
  statut: string;
  message: string | null;
  compagnie: { id: string; nom: string } | null;
}

interface AllianceTransaction {
  id: string;
  type: string;
  montant: number;
  libelle: string | null;
  created_at: string;
}

interface AllianceDetail extends Alliance {
  membres: Membre[];
  compte_alliance: { id: string; vban: string; solde: number } | null;
  annonces: Annonce[];
  invitations_en_attente: Invitation[];
  transferts: Transfert[];
  demandes_fonds: DemandeFonds[];
  contributions: Contribution[];
  transactions_alliance?: AllianceTransaction[];
  my_compagnie_ids?: string[];
  my_all_compagnie_ids?: string[];
  partenaires_reparation?: Array<{
    id: string;
    nom: string;
    prix_alliance_pourcent: number | null;
    alliance_reparation_actif: boolean;
  }>;
}

interface Props {
  compagniesSansAlliance: { id: string; nom: string }[];
  pdgCompagnieIds: string[];
  isAdmin?: boolean;
}

const TABS = [
  { key: 'dashboard', label: 'Dashboard', icon: Star },
  { key: 'membres', label: 'Membres', icon: Users },
  { key: 'flotte', label: 'Flotte', icon: Plane },
  { key: 'finances', label: 'Finances', icon: Wallet },
  { key: 'annonces', label: 'Annonces', icon: Megaphone },
  { key: 'parametres', label: 'Paramètres', icon: Settings },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const ROLE_LABELS: Record<string, string> = {
  president: 'Président',
  vice_president: 'Vice-Président',
  secretaire: 'Secrétaire',
  membre: 'Membre',
};
const ROLE_COLORS: Record<string, string> = {
  president: 'text-amber-400',
  vice_president: 'text-sky-400',
  secretaire: 'text-emerald-400',
  membre: 'text-slate-400',
};

export default function AllianceClient({ compagniesSansAlliance, pdgCompagnieIds, isAdmin }: Props) {
  const [alliances, setAlliances] = useState<Alliance[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AllianceDetail | null>(null);
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedCompagnieId, setSelectedCompagnieId] = useState<string | null>(null);

  const mesCompagniesIds = detail?.my_all_compagnie_ids ?? [];
  const mesCompagnies = detail ? detail.membres.filter(m => mesCompagniesIds.includes(m.compagnie_id)) : [];
  const activeCompagnieId = selectedCompagnieId && mesCompagniesIds.includes(selectedCompagnieId) ? selectedCompagnieId : (mesCompagniesIds[0] ?? null);
  const activeMembre = activeCompagnieId ? detail?.membres.find(m => m.compagnie_id === activeCompagnieId) : null;
  const activeRole = activeMembre?.role ?? detail?.my_role ?? null;

  const isLeader = activeRole === 'president' || activeRole === 'vice_president';
  const isPresident = activeRole === 'president';
  const isPresidentInAlliance = mesCompagnies.some(m => m.role === 'president');
  const virementViceAutorise = detail?.parametres?.virement_vice_president_autorise !== false;
  const canVirementCompteAlliance = mesCompagnies.some(
    m => m.role === 'president' || (m.role === 'vice_president' && virementViceAutorise)
  );

  const loadList = useCallback(async () => {
    setLoading(true); setError('');
    try { const data = await fetchJson<Alliance[]>('/api/alliances'); if (!Array.isArray(data)) throw new Error('Liste des alliances indisponible.'); setAlliances(data); }
    catch (e) { setError(e instanceof Error ? e.message : 'Chargement impossible.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadList(); }, [loadList]);

  const loadDetail = useCallback(async (id: string) => {
    try { setDetail(await fetchJson<AllianceDetail>(`/api/alliances/${id}`)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Alliance indisponible.'); }
  }, []);

  useEffect(() => {
    if (alliances.length === 1 && !detail) loadDetail(alliances[0].id);
  }, [alliances, detail, loadDetail]);

  useEffect(() => {
    if (detail && detail.my_all_compagnie_ids?.length) {
      setSelectedCompagnieId(prev => {
        if (prev && detail.my_all_compagnie_ids!.includes(prev)) return prev;
        return detail.my_all_compagnie_ids![0];
      });
    }
  }, [detail]);

  function flash(msg: string, isError = false) {
    if (isError) { setError(msg); setSuccess(''); }
    else { setSuccess(msg); setError(''); }
    setTimeout(() => { setError(''); setSuccess(''); }, 5000);
  }

  async function api(url: string, method: string, body?: unknown) {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur');
      return data;
    } finally { setBusy(false); }
  }

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="h-8 w-8 animate-spin text-slate-400" /></div>;

  if (!detail && alliances.length === 0) {
    return (
      <div className="space-y-8 animate-fade-in">
        <Header />
        {error && <Alert type="error">{error}<button type="button" className="ml-3 underline" onClick={() => void loadList()}>Réessayer</button></Alert>}
        {success && <Alert type="success">{success}</Alert>}
        <div className="rounded-2xl border border-slate-700/40 bg-slate-800/20 p-10 text-center flex flex-col items-center gap-4">
          <div className="h-16 w-16 rounded-2xl bg-violet-500/10 ring-2 ring-violet-500/20 flex items-center justify-center">
            <Globe className="h-8 w-8 text-violet-400" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-200 mb-1">Aucune alliance active</h2>
            <p className="text-slate-500 text-sm max-w-sm mx-auto">Vous n&apos;êtes rattaché à aucune alliance. Un administrateur peut en créer une, ou un président d&apos;alliance peut vous inviter via votre compagnie.</p>
          </div>
        </div>
        <PendingInvitations pdgCompagnieIds={pdgCompagnieIds} onAccepted={async (allianceId) => {
          const res = await fetch('/api/alliances');
          const data = await res.json();
          const list = Array.isArray(data) ? data : [];
          setAlliances(list);
          if (allianceId) {
            await loadDetail(allianceId);
          } else if (list.length === 1) {
            await loadDetail(list[0].id);
          }
        }} />
      </div>
    );
  }

  if (!detail && alliances.length > 0) {
    return (
      <div className="space-y-8 animate-fade-in stagger-enter">
        <Header />
        <PendingInvitations pdgCompagnieIds={pdgCompagnieIds} onAccepted={async (allianceId) => {
          const res = await fetch('/api/alliances');
          const data = await res.json();
          const list = Array.isArray(data) ? data : [];
          setAlliances(list);
          if (allianceId) await loadDetail(allianceId);
        }} />
        {alliances.map(a => (
          <button
            key={a.id}
            onClick={() => loadDetail(a.id)}
            className="group w-full text-left rounded-xl border border-slate-700/40 bg-slate-800/20 p-4 transition-all duration-200 hover:bg-slate-800/50 hover:border-violet-500/40 hover:shadow-lg hover:shadow-violet-500/5 hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-4">
              {/* Logo ou avatar initiales */}
              {a.logo_url ? (
                <img
                  src={a.logo_url}
                  alt={`Logo ${a.nom}`}
                  width={48}
                  height={48}
                  loading="lazy"
                  className="h-12 w-12 rounded-xl object-contain bg-white/5 border border-slate-700/50 p-0.5 shrink-0"
                />
              ) : (
                <div className="h-12 w-12 rounded-xl bg-violet-500/15 ring-1 ring-violet-500/25 flex items-center justify-center shrink-0">
                  <span className="text-violet-300 font-bold text-xl leading-none">
                    {a.nom.charAt(0).toUpperCase()}
                  </span>
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                  <span className="font-semibold text-slate-100 text-base truncate">{a.nom}</span>
                  {a.my_role && (
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${ROLE_COLORS[a.my_role] || 'text-slate-400'} bg-slate-700/60 ring-1 ring-slate-600/50`}>
                      {ROLE_LABELS[a.my_role] || a.my_role}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="flex items-center gap-1 text-xs text-slate-500">
                    <Building2 className="h-3 w-3" />
                    {a.nb_membres ?? 0} compagnie{(a.nb_membres || 0) > 1 ? 's' : ''}
                  </span>
                  {(a.my_compagnie_noms?.length ?? 0) > 0 && (
                    <span className="text-xs text-slate-600">
                      via {a.my_compagnie_noms?.join(', ') ?? a.my_compagnie_nom}
                    </span>
                  )}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-600 group-hover:text-violet-400 group-hover:translate-x-0.5 transition-all shrink-0" />
            </div>
          </button>
        ))}
      </div>
    );
  }

  if (!detail) return null;

  const isPdgOfActive = activeCompagnieId ? pdgCompagnieIds.includes(activeCompagnieId) : false;

  // KPIs derives pour le strip du header
  const transfertsEnCours = detail.transferts.filter(t => !['accepte', 'refuse', 'annule', 'termine', 'completee'].includes(t.statut)).length;
  const demandesFondsEnAttente = detail.demandes_fonds.filter(d => d.statut === 'en_attente').length;
  const annoncesImportantes = detail.annonces.filter(a => a.important).length;
  const invitationsEnAttente = detail.invitations_en_attente?.length ?? 0;

  // Map de compteurs par onglet pour les badges
  const tabCounts: Partial<Record<TabKey, number>> = {
    membres: invitationsEnAttente,
    flotte: transfertsEnCours,
    finances: demandesFondsEnAttente,
    annonces: annoncesImportantes,
  };

  return (
    <div className="space-y-6 animate-fade-in stagger-enter">
      {alliances.length > 1 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-slate-500">Alliance :</span>
          <select
            value={detail.id}
            onChange={(e) => loadDetail(e.target.value)}
            className="rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm font-medium"
          >
            {alliances.map(a => (
              <option key={a.id} value={a.id}>
                {a.nom}
                {(a.my_compagnie_noms?.length ?? 0) > 0 ? ` (via ${a.my_compagnie_noms?.join(', ')})` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* === HERO HEADER === */}
      <header className="card workspace-banner overflow-hidden p-0 border-violet-700/40 transition-shadow hover:shadow-xl hover:shadow-violet-500/10">
        <div className="bg-gradient-to-br from-violet-500/15 via-slate-800/10 to-fuchsia-500/10 p-5 sm:p-6">
          <div className="flex items-start justify-between flex-wrap gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="relative shrink-0">
                {detail.logo_url ? (
                  <img
                    src={detail.logo_url}
                    alt={`Logo ${detail.nom}`}
                    width={64}
                    height={64}
                    loading="lazy"
                    className="h-16 w-16 rounded-xl border border-slate-600 object-contain bg-white p-1 ring-2 ring-violet-500/30"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-xl bg-violet-500/15 ring-2 ring-violet-500/30 flex items-center justify-center">
                    <Users className="h-8 w-8 text-violet-300 animate-pulse-soft" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 truncate">{detail.nom}</h1>
                {detail.description && <p className="text-slate-400 text-sm mt-0.5 line-clamp-2 max-w-xl">{detail.description}</p>}
                {detail.devise && <p className="text-slate-500 text-xs italic mt-1">« {detail.devise} »</p>}
              </div>
            </div>
            <div className="flex flex-col items-end gap-2">
              {activeRole && (
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ring-1 ${ROLE_COLORS[activeRole] || 'text-slate-300'} bg-slate-800/80 ring-slate-700/60`}>
                  {activeRole === 'president' && <Crown className="h-3.5 w-3.5 animate-pulse-soft" />}
                  {activeRole === 'vice_president' && <ShieldCheck className="h-3.5 w-3.5" />}
                  {ROLE_LABELS[activeRole] || activeRole}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Strip KPI */}
        <div className="grid grid-cols-2 md:grid-cols-4 border-t border-slate-700/40 divide-y divide-slate-700/40 min-[480px]:divide-y-0 min-[480px]:divide-x">
          <button type="button" onClick={() => setTab('membres')} className="p-4 text-left transition-colors hover:bg-violet-500/5">
            <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5" /> Membres
            </p>
            <p className="mt-1 text-xl font-bold text-violet-300 tabular-nums">{detail.membres.length}</p>
            <p className="text-[10px] text-slate-500">
              {invitationsEnAttente > 0 ? <span className="text-amber-400">{invitationsEnAttente} invitation{invitationsEnAttente > 1 ? 's' : ''} en attente</span> : 'compagnie' + (detail.membres.length > 1 ? 's' : '')}
            </p>
          </button>
          {detail.compte_alliance && (
            <button type="button" onClick={() => setTab('finances')} className="p-4 text-left transition-colors hover:bg-emerald-500/5">
              <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5" /> Compte alliance
              </p>
              <p className={`mt-1 text-xl font-bold tabular-nums ${detail.compte_alliance.solde > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {detail.compte_alliance.solde.toLocaleString('fr-FR')} <span className="text-sm font-medium">F$</span>
              </p>
              <p className="text-[10px] text-slate-500 font-mono truncate">VBAN: {detail.compte_alliance.vban}</p>
            </button>
          )}
          <button type="button" onClick={() => setTab('flotte')} className="p-4 text-left transition-colors hover:bg-sky-500/5">
            <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <Plane className="h-3.5 w-3.5" /> Flotte alliance
            </p>
            <p className="mt-1 text-xl font-bold text-sky-300 tabular-nums">
              {transfertsEnCours}
              {transfertsEnCours > 0 && <span className="ml-1 text-xs text-amber-400 animate-pulse">en cours</span>}
            </p>
            <p className="text-[10px] text-slate-500">transfert{transfertsEnCours > 1 ? 's' : ''} actif{transfertsEnCours > 1 ? 's' : ''}</p>
          </button>
          <button type="button" onClick={() => setTab('annonces')} className="p-4 text-left transition-colors hover:bg-amber-500/5">
            <p className="text-xs uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <Megaphone className="h-3.5 w-3.5" /> Annonces
            </p>
            <p className="mt-1 text-xl font-bold text-amber-300 tabular-nums">{detail.annonces.length}</p>
            <p className="text-[10px] text-slate-500">
              {annoncesImportantes > 0 ? <span className="text-amber-400">{annoncesImportantes} importante{annoncesImportantes > 1 ? 's' : ''}</span> : 'message' + (detail.annonces.length > 1 ? 's' : '')}
            </p>
          </button>
        </div>
      </header>

      {mesCompagnies.length > 1 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate-500 uppercase tracking-wider font-medium">Vue depuis :</span>
          {mesCompagnies.map(m => {
            const isActive = m.compagnie_id === activeCompagnieId;
            const role = ROLE_LABELS[m.role] || m.role;
            return (
              <button
                key={m.compagnie_id}
                onClick={() => setSelectedCompagnieId(m.compagnie_id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all border ${
                  isActive
                    ? 'bg-violet-600/20 border-violet-500/50 text-violet-300 shadow-sm shadow-violet-500/10 scale-[1.02]'
                    : 'bg-slate-800/50 border-slate-700/50 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                {m.compagnie?.nom || m.compagnie_id}
                <span className={`text-[10px] px-1.5 py-0.5 rounded ${isActive ? ROLE_COLORS[m.role] || '' : 'text-slate-500'}`}>
                  {role}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {error && <Alert type="error">{error}<button type="button" className="ml-3 underline" onClick={() => void loadList()}>Réessayer</button></Alert>}
      {success && <Alert type="success">{success}</Alert>}

      {/* === NAV TABS PILLS STICKY === */}
      <nav className="sticky top-0 z-20 -mx-4 sm:-mx-5 lg:-mx-6 px-4 sm:px-5 lg:px-6 py-2 bg-slate-950/80 backdrop-blur-md border-y border-slate-800/60">
        <div className="flex gap-2 overflow-x-auto scrollbar-thin">
          {TABS.filter(t => t.key !== 'parametres' || isLeader || isAdmin).map(t => {
            const Icon = t.icon;
            const isActive = tab === t.key;
            const count = tabCounts[t.key] ?? 0;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ring-1 transition-all duration-200 ${
                  isActive
                    ? 'bg-violet-500/20 text-violet-300 ring-violet-400/40 shadow-md shadow-violet-500/10 scale-[1.03]'
                    : 'bg-slate-800/60 text-slate-300 ring-slate-700 hover:bg-slate-700/60 hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                {count > 0 && (
                  <span className={`ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold ${isActive ? 'bg-slate-950/60 text-violet-200' : 'bg-violet-600 text-white'}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <div key={tab} className="card animate-fade-in">
        {tab === 'dashboard' && <DashboardTab detail={detail} />}
        {tab === 'membres' && <MembresTab detail={detail} isPresident={!!isPresident} isLeader={!!isLeader} onRefresh={() => loadDetail(detail.id)} flash={flash} api={api} busy={busy} compagniesSansAlliance={compagniesSansAlliance} />}
        {tab === 'flotte' && <FlotteTab detail={detail} pdgCompagnieIds={pdgCompagnieIds} selectedCompagnieId={activeCompagnieId} onRefresh={() => loadDetail(detail.id)} flash={flash} api={api} busy={busy} />}
        {tab === 'finances' && <FinancesTab detail={detail} isLeader={!!isLeader} canVirementCompteAlliance={canVirementCompteAlliance} isPdg={isPdgOfActive} pdgCompagnieIds={pdgCompagnieIds} selectedCompagnieId={activeCompagnieId} onRefresh={() => loadDetail(detail.id)} flash={flash} api={api} busy={busy} />}
        {tab === 'annonces' && <AnnoncesTab detail={detail} isLeader={!!isLeader} onRefresh={() => loadDetail(detail.id)} flash={flash} api={api} busy={busy} />}
        {tab === 'parametres' && <ParametresTab detail={detail} isPresidentInAlliance={isPresidentInAlliance} onRefresh={() => loadDetail(detail.id)} flash={flash} api={api} busy={busy} />}
      </div>
    </div>
  );
}

function Header() {
  return (
    <div className="flex items-start gap-3">
      <div className="h-12 w-12 rounded-xl bg-violet-500/15 ring-2 ring-violet-500/30 flex items-center justify-center shrink-0">
        <Users className="h-6 w-6 text-violet-300 animate-pulse-soft" />
      </div>
      <div>
        <h1 className="text-2xl font-bold text-slate-100">Alliance</h1>
        <p className="text-slate-400 mt-1 text-sm">Créez ou rejoignez une alliance pour collaborer entre compagnies.</p>
      </div>
    </div>
  );
}

function Alert({ type, children }: { type: 'error' | 'success'; children: React.ReactNode }) {
  return (
    <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm border ${type === 'error' ? 'bg-red-900/20 border-red-700/30 text-red-300' : 'bg-emerald-900/20 border-emerald-700/30 text-emerald-300'}`}>
      {children}
    </div>
  );
}

function PendingInvitations({ pdgCompagnieIds, onAccepted }: { pdgCompagnieIds: string[]; onAccepted: (allianceId: string) => void }) {
  const [invites, setInvites] = useState<Array<{ id: string; alliance_id: string; alliance_nom: string; message: string | null }>>([]);
  const [loadingInvites, setLoadingInvites] = useState(true);
  const [busy, setBusy] = useState(false);
  const [respondError, setRespondError] = useState('');

  useEffect(() => {
    if (pdgCompagnieIds.length === 0) { setLoadingInvites(false); return; }
    setLoadingInvites(true);
    fetch('/api/alliances/invitations-pending')
      .then(r => r.ok ? r.json() : [])
      .then(d => setInvites(Array.isArray(d) ? d : []))
      .catch(() => setInvites([]))
      .finally(() => setLoadingInvites(false));
  }, [pdgCompagnieIds]);

  if (loadingInvites) return null;
  if (invites.length === 0) return null;

  async function respond(invId: string, allianceId: string, action: string) {
    setBusy(true);
    setRespondError('');
    try {
      const res = await fetch(`/api/alliances/${allianceId}/invitations`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invitation_id: invId, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRespondError(data.error || 'Erreur lors du traitement');
        return;
      }
      setInvites(prev => prev.filter(i => i.id !== invId));
      if (action === 'accepter') onAccepted(allianceId);
    } catch {
      setRespondError('Erreur de connexion');
    } finally { setBusy(false); }
  }

  return (
    <section className="rounded-xl border-2 border-amber-500/60 bg-gradient-to-b from-amber-900/20 to-amber-900/5 p-6 shadow-lg shadow-amber-500/10">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-full bg-amber-500/20 animate-pulse">
          <Send className="h-5 w-5 text-amber-400" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-amber-300">Invitations en attente</h2>
          <p className="text-xs text-slate-400">Vous avez {invites.length} invitation{invites.length > 1 ? 's' : ''} d&apos;alliance</p>
        </div>
      </div>
      {respondError && <p className="text-red-400 text-sm mb-2">{respondError}</p>}
      <div className="space-y-3">
        {invites.map(inv => (
          <div key={inv.id} className="flex items-center justify-between flex-wrap gap-3 py-3 px-4 rounded-lg bg-slate-800/50 border border-slate-700/50">
            <div>
              <span className="text-slate-200 font-semibold text-base">{inv.alliance_nom}</span>
              {inv.message && <p className="text-slate-400 text-sm mt-0.5">{inv.message}</p>}
            </div>
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => respond(inv.id, inv.alliance_id, 'accepter')} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50 flex items-center gap-1.5 transition shadow-lg shadow-emerald-600/20"><Check className="h-4 w-4" />Accepter</button>
              <button disabled={busy} onClick={() => respond(inv.id, inv.alliance_id, 'refuser')} className="px-4 py-2 rounded-lg bg-red-600/40 hover:bg-red-600/60 text-red-200 text-sm font-medium disabled:opacity-50 flex items-center gap-1.5 transition"><X className="h-4 w-4" />Refuser</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function MemberAvatar({ nom, role }: { nom: string; role: string }) {
  const initials = nom
    .split(/[\s-]+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase() || '?';
  const bg =
    role === 'president'
      ? 'bg-amber-500/20 text-amber-300 ring-amber-500/30'
      : role === 'vice_president'
      ? 'bg-sky-500/20 text-sky-300 ring-sky-500/30'
      : role === 'secretaire'
      ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/30'
      : 'bg-slate-700/50 text-slate-400 ring-slate-600/30';
  return (
    <div
      className={`h-8 w-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ring-1 ${bg}`}
      title={nom}
    >
      {initials}
    </div>
  );
}

function DashboardTab({ detail }: { detail: AllianceDetail }) {
  const president = detail.membres.find(m => m.role === 'president');
  const importantAnnonces = detail.annonces.filter(a => a.important).slice(0, 3);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-violet-500/10 border border-violet-500/20 p-4 text-center">
          <p className="text-2xl font-bold text-violet-300 tabular-nums">{detail.membres.length}</p>
          <p className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1">
            <Building2 className="h-3 w-3" /> Compagnies
          </p>
        </div>
        <div className="rounded-xl bg-sky-500/10 border border-sky-500/20 p-4 text-center">
          <p className="text-2xl font-bold text-sky-300 tabular-nums">{detail.annonces.length}</p>
          <p className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1">
            <Megaphone className="h-3 w-3" /> Annonces
          </p>
        </div>
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-4 text-center">
          <p className="text-2xl font-bold text-amber-300 tabular-nums">{detail.transferts.length}</p>
          <p className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1">
            <ArrowRightLeft className="h-3 w-3" /> Transferts
          </p>
        </div>
        {detail.compte_alliance ? (
          <div className={`rounded-xl border p-4 text-center ${detail.compte_alliance.solde >= 0 ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-red-500/10 border-red-500/20'}`}>
            <p className={`text-xl font-bold tabular-nums ${detail.compte_alliance.solde >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
              {detail.compte_alliance.solde.toLocaleString('fr-FR')}
              <span className="text-sm font-medium ml-1">F$</span>
            </p>
            <p className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1">
              <Wallet className="h-3 w-3" /> Solde
            </p>
          </div>
        ) : (
          <div className="rounded-xl bg-slate-700/20 border border-slate-700/30 p-4 text-center">
            <p className="text-2xl font-bold text-slate-500">—</p>
            <p className="text-xs text-slate-500 mt-1 flex items-center justify-center gap-1">
              <Wallet className="h-3 w-3" /> Compte
            </p>
          </div>
        )}
      </div>

      {/* Président highlight */}
      {president && (
        <div className="flex items-center gap-3 p-3 rounded-xl bg-amber-900 border border-amber-700">
          <Crown className="h-5 w-5 text-amber-400 shrink-0" />
          <div>
            <p className="text-xs text-amber-400/80 uppercase tracking-wide font-medium">Président de l&apos;alliance</p>
            <p className="text-slate-200 font-semibold">{president.compagnie?.nom || 'Inconnu'}</p>
          </div>
        </div>
      )}

      {(detail.partenaires_reparation?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-orange-800 bg-slate-900 p-4 space-y-3">
          <h3 className="font-medium text-slate-200 flex items-center gap-2">
            <Wrench className="h-4 w-4 text-orange-400" />
            Entreprises de réparation partenaires
          </h3>
          <p className="text-xs text-slate-400">
            Les compagnies membres bénéficient du tarif alliance chez ces ateliers.
          </p>
          <ul className="space-y-2">
            {detail.partenaires_reparation!.map((ent) => (
              <li key={ent.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2">
                <span className="text-sm font-medium text-slate-100">{ent.nom}</span>
                <span className="text-xs text-sky-300 font-semibold">
                  {ent.prix_alliance_pourcent ?? 80}% du tarif
                </span>
              </li>
            ))}
          </ul>
          <a href="/reparation?demander=1" className="inline-flex text-sm font-semibold text-orange-300 hover:text-orange-200">
            Demander une réparation →
          </a>
        </div>
      )}

      {/* Annonces importantes */}
      {importantAnnonces.length > 0 && (
        <div>
          <h3 className="font-medium text-slate-200 mb-3 flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-amber-400" />
            Annonces importantes
          </h3>
          <div className="space-y-2">
            {importantAnnonces.map(a => (
              <div key={a.id} className="p-4 rounded-xl bg-amber-900/15 border border-amber-700/25">
                <div className="flex items-center gap-2 mb-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                  <p className="font-semibold text-amber-200 text-sm">{a.titre}</p>
                  <p className="text-slate-500 text-xs ml-auto">{new Date(a.created_at).toLocaleDateString('fr-FR')}</p>
                </div>
                <p className="text-slate-300 text-sm whitespace-pre-wrap">{a.contenu}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Membres avec avatars */}
      <div>
        <h3 className="font-medium text-slate-200 mb-3 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-violet-400" />
          Compagnies membres ({detail.membres.length})
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {detail.membres.map(m => {
            const nom = m.compagnie?.nom || m.compagnie_id;
            return (
              <div
                key={`${m.id}-${m.compagnie_id}`}
                className="flex items-center gap-3 py-2 px-3 rounded-xl bg-slate-800/30 border border-slate-700/30 hover:bg-slate-800/50 transition-colors"
              >
                <MemberAvatar nom={nom} role={m.role} />
                <span className="text-slate-200 text-sm font-medium truncate flex-1">{nom}</span>
                <span className={`text-xs font-medium shrink-0 ${ROLE_COLORS[m.role] || 'text-slate-500'}`}>
                  {ROLE_LABELS[m.role] || m.role}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-slate-700/20 border border-slate-700/30 p-3 text-center">
      <p className="text-2xl font-bold text-slate-100 tabular-nums">{value}</p>
      <p className="text-xs text-slate-400 mt-0.5">{label}</p>
    </div>
  );
}

function MembresTab({ detail, isPresident, isLeader, onRefresh, flash, api, busy, compagniesSansAlliance }: {
  detail: AllianceDetail; isPresident: boolean; isLeader: boolean;
  onRefresh: () => void; flash: (m: string, e?: boolean) => void;
  api: (u: string, m: string, b?: unknown) => Promise<unknown>; busy: boolean;
  compagniesSansAlliance: { id: string; nom: string }[];
}) {
  const [invCompId, setInvCompId] = useState('');
  const [invMsg, setInvMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{ id: string; nom: string }[]>([]);

  async function searchCompagnies(q: string) {
    setSearchQuery(q);
    if (q.length < 2) { setSearchResults([]); return; }
    try {
      const res = await fetch(`/api/compagnies/search?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = await res.json();
        setSearchResults(Array.isArray(data) ? data : []);
      }
    } catch { setSearchResults([]); }
  }

  return (
    <div className="space-y-6">
      <h3 className="font-medium text-slate-200">Membres ({detail.membres.length})</h3>
      <div className="space-y-2">
        {detail.membres.map(m => {
          const nom = m.compagnie?.nom || m.compagnie_id;
          return (
            <div key={`${m.id}-${m.compagnie_id}`} className="flex flex-col gap-2 py-2.5 px-3 rounded-xl bg-slate-700/20 border border-slate-700/20 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-700/30 transition-colors">
              <div className="flex items-center gap-3 flex-wrap">
                <MemberAvatar nom={nom} role={m.role} />
                <span className="text-slate-200 font-medium">{nom}</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${ROLE_COLORS[m.role] || ''} bg-slate-700/50 ring-1 ring-slate-600/30`}>{ROLE_LABELS[m.role] || m.role}</span>
              </div>
              {isPresident && m.role !== 'president' && (
                <div className="flex gap-2 items-center flex-wrap">
                  <select onChange={async (e) => {
                    if (!e.target.value) return;
                    const roleName = ROLE_LABELS[e.target.value] || e.target.value;
                    if (!confirm(`Nommer ${m.compagnie?.nom} comme ${roleName} ?`)) { e.target.value = ''; return; }
                    try { await api(`/api/alliances/${detail.id}/membres`, 'PATCH', { action: 'changer_role', membre_id: m.id, nouveau_role: e.target.value }); flash(`${m.compagnie?.nom} est maintenant ${roleName}`); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
                    e.target.value = '';
                  }} className="flex-1 sm:flex-none text-xs rounded border border-slate-600 bg-slate-800 text-slate-300 px-2 py-2 min-h-[36px]" defaultValue="">
                    <option value="">Changer le rôle...</option>
                    {['vice_president', 'secretaire', 'membre'].filter(r => r !== m.role).map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                  </select>
                  <button disabled={busy} onClick={async () => {
                    if (!confirm(`Expulser ${m.compagnie?.nom} de l'alliance ?`)) return;
                    try { await api(`/api/alliances/${detail.id}/membres`, 'PATCH', { action: 'expulser', membre_id: m.id }); flash('Membre expulsé'); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
                  }} className="p-2.5 min-h-[36px] min-w-[36px] rounded bg-red-600/30 text-red-300 hover:bg-red-600/50 disabled:opacity-50 flex items-center justify-center" title="Expulser">
                    <UserMinus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isPresident && (
        <div className="pt-4 border-t border-amber-700/30">
          <h4 className="text-sm font-medium text-amber-300 mb-1 flex items-center gap-1.5">
            <Crown className="h-4 w-4" /> Transférer la présidence
          </h4>
          <p className="text-xs text-slate-500 mb-3">Vous deviendrez Vice-Président après le transfert. Tous les membres de l&apos;alliance seront notifiés.</p>
          <div className="flex gap-2 flex-wrap">
            {detail.membres.filter(m => m.role !== 'president').map(m => (
              <button key={m.id} disabled={busy} onClick={async () => {
                if (!confirm(`⚠️ Transférer la présidence à ${m.compagnie?.nom} ?\n\nVous deviendrez Vice-Président. Cette action est irréversible sans l'accord du nouveau Président.`)) return;
                try { await api(`/api/alliances/${detail.id}/membres`, 'PATCH', { action: 'transferer_presidence', membre_id: m.id }); flash('Présidence transférée avec succès'); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
              }} className="px-3 py-1.5 text-xs rounded-lg bg-amber-600/20 text-amber-300 hover:bg-amber-600/40 disabled:opacity-50 border border-amber-700/30 transition">
                <Crown className="h-3 w-3 inline mr-1" />{m.compagnie?.nom}
              </button>
            ))}
          </div>
        </div>
      )}

      {isLeader && (
        <div className="pt-4 border-t border-slate-700">
          <h4 className="text-sm font-medium text-slate-300 mb-2">Inviter une compagnie</h4>
          <div className="space-y-2">
            <input type="text" value={searchQuery} onChange={e => searchCompagnies(e.target.value)} placeholder="Rechercher une compagnie..." className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm" />
            {searchResults.length > 0 && (
              <div className="max-h-32 overflow-y-auto rounded border border-slate-600 bg-slate-800">
                {searchResults.map(c => (
                  <button key={c.id} onClick={() => { setInvCompId(c.id); setSearchQuery(c.nom); setSearchResults([]); }} className="w-full text-left px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700">{c.nom}</button>
                ))}
              </div>
            )}
            {compagniesSansAlliance.length > 0 && !searchQuery && (
              <select value={invCompId} onChange={e => setInvCompId(e.target.value)} className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm">
                <option value="">Ou choisir dans la liste...</option>
                {compagniesSansAlliance.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
              </select>
            )}
            <input type="text" value={invMsg} onChange={e => setInvMsg(e.target.value)} placeholder="Message (optionnel)" className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm" />
            <button disabled={busy || !invCompId} onClick={async () => {
              try {
                await api(`/api/alliances/${detail.id}/invitations`, 'POST', { compagnie_id: invCompId, message: invMsg || undefined });
                flash('Invitation envoyée'); setInvCompId(''); setInvMsg(''); setSearchQuery(''); onRefresh();
              } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
            }} className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium disabled:opacity-50 flex items-center gap-2">
              <Send className="h-4 w-4" /> Inviter
            </button>
          </div>

          {detail.invitations_en_attente.length > 0 && (
            <div className="mt-4">
              <h4 className="text-sm font-medium text-slate-400 mb-2">Invitations en cours</h4>
              {detail.invitations_en_attente.map(inv => (
                <div key={inv.id} className="text-sm text-slate-300 py-1">{inv.compagnie?.nom || inv.compagnie_id} — <span className="text-amber-400">en attente</span></div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FlotteTab({ detail, pdgCompagnieIds, selectedCompagnieId, onRefresh, flash, api, busy }: {
  detail: AllianceDetail; pdgCompagnieIds: string[];
  selectedCompagnieId: string | null;
  onRefresh: () => void;
  flash: (m: string, e?: boolean) => void;
  api: (u: string, m: string, b?: unknown) => Promise<unknown>; busy: boolean;
}) {
  const pending = detail.transferts.filter(t => t.statut === 'en_attente');
  const completed = detail.transferts.filter(t => t.statut !== 'en_attente' && t.statut !== 'annule');
  const isPdgOfSelected = selectedCompagnieId ? pdgCompagnieIds.includes(selectedCompagnieId) : false;

  return (
    <div className="space-y-6">
      {pending.length > 0 && (
        <div>
          <h3 className="font-medium text-slate-200 mb-2 flex items-center gap-2"><ArrowRightLeft className="h-4 w-4 text-sky-400" />Transferts en attente</h3>
          {pending.map(t => {
            const source = detail.membres.find(m => m.compagnie_id === t.compagnie_source_id);
            const dest = t.compagnie_dest_id ? detail.membres.find(m => m.compagnie_id === t.compagnie_dest_id) : null;
            const isDestSpecifique = !!t.compagnie_dest_id;
            const isMeDest = isDestSpecifique && selectedCompagnieId === t.compagnie_dest_id && isPdgOfSelected;
            const canClaim = !isDestSpecifique && isPdgOfSelected;
            return (
              <div key={t.id} className="p-3 rounded-lg bg-slate-700/20 mb-2 flex items-center justify-between flex-wrap gap-2">
                <div className="text-sm text-slate-300">
                  <span className="font-medium text-slate-200">{t.type_transfert.toUpperCase()}</span>
                  {' '}{source?.compagnie?.nom || '?'} → {dest?.compagnie?.nom || (isDestSpecifique ? '?' : 'Tout le monde')}
                  {t.avion_label && <span className="block text-xs text-slate-400 mt-0.5">✈️ {t.avion_label}</span>}
                  {t.prix ? ` — ${t.prix.toLocaleString('fr-FR')} F$` : ''}
                  {t.duree_jours ? ` — ${t.duree_jours}j` : ''}
                </div>
                {(isMeDest || canClaim) && (
                  <div className="flex gap-2 items-center flex-wrap">
                    <button disabled={busy} onClick={async () => {
                      try {
                        await api(`/api/alliances/${detail.id}/transferts`, 'PATCH', {
                          transfert_id: t.id,
                          action: 'accepter',
                          ...(canClaim && selectedCompagnieId && { compagnie_dest_id: selectedCompagnieId }),
                        });
                        flash(t.type_transfert === 'vente' ? 'Achat effectué' : 'Transfert accepté');
                        onRefresh();
                      } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
                    }} className="px-2 py-1 text-xs rounded bg-emerald-600 text-white disabled:opacity-50">
                      <Check className="h-3 w-3 inline" /> {t.type_transfert === 'vente' ? 'Acheter' : 'Récupérer'}
                    </button>
                    {isMeDest && (
                      <button disabled={busy} onClick={async () => {
                        try { await api(`/api/alliances/${detail.id}/transferts`, 'PATCH', { transfert_id: t.id, action: 'refuser' }); flash('Transfert refusé'); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
                      }} className="px-2 py-1 text-xs rounded bg-red-600/50 text-red-200 disabled:opacity-50"><X className="h-3 w-3 inline" /> Refuser</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {completed.length > 0 && (
        <div>
          <h3 className="font-medium text-slate-200 mb-2">Historique des transferts</h3>
          <div className="max-h-64 overflow-y-auto space-y-1">
            {completed.map(t => (
              <div key={t.id} className="text-sm text-slate-400 py-1">
                {t.type_transfert}
                {t.avion_label ? ` — ${t.avion_label}` : ''}
                {' '}— {t.statut} — {new Date(t.created_at).toLocaleDateString('fr-FR')}
                {t.prix ? ` — ${t.prix.toLocaleString('fr-FR')} F$` : ''}
              </div>
            ))}
          </div>
        </div>
      )}

      {detail.transferts.length === 0 && <p className="text-slate-500 text-sm">Aucun transfert d&apos;avion pour le moment.</p>}
      <p className="text-slate-500 text-xs">Pour proposer un transfert d&apos;avion, rendez-vous dans votre compagnie et utilisez le menu de l&apos;avion.</p>
    </div>
  );
}

function FinancesTab({ detail, isLeader, canVirementCompteAlliance, isPdg, pdgCompagnieIds, selectedCompagnieId, onRefresh, flash, api, busy }: {
  detail: AllianceDetail; isLeader: boolean; canVirementCompteAlliance: boolean; isPdg: boolean;
  pdgCompagnieIds: string[];
  selectedCompagnieId: string | null;
  onRefresh: () => void; flash: (m: string, e?: boolean) => void;
  api: (u: string, m: string, b?: unknown) => Promise<unknown>; busy: boolean;
}) {
  const [contribMontant, setContribMontant] = useState('');
  const [contribLibelle, setContribLibelle] = useState('');
  const [contribSource, setContribSource] = useState<'compagnie' | 'personnel'>('compagnie');
  const [fondsMontant, setFondsMontant] = useState('');
  const [fondsMotif, setFondsMotif] = useState('');
  const [showContrib, setShowContrib] = useState(false);
  const [showDemande, setShowDemande] = useState(false);
  const [showVirementAlliance, setShowVirementAlliance] = useState(false);
  const [virementVban, setVirementVban] = useState('');
  const [virementMontant, setVirementMontant] = useState('');
  const [virementLibelle, setVirementLibelle] = useState('');

  const activeCompId = selectedCompagnieId ?? detail.my_compagnie_ids?.[0] ?? '';
  const selectedMember = detail.membres.find(m => m.compagnie_id === activeCompId);
  const [myCodeshare, setMyCodeshare] = useState(selectedMember?.codeshare_pourcent ?? 0);

  useEffect(() => {
    const m = detail.membres.find(x => x.compagnie_id === activeCompId);
    setMyCodeshare(m?.codeshare_pourcent ?? 0);
  }, [activeCompId, detail.membres]);

  const pendingDemandes = detail.demandes_fonds.filter(d => d.statut === 'en_attente');
  const codeshareActif = detail.parametres?.codeshare_actif ?? false;

  return (
    <div className="space-y-6">
      {detail.compte_alliance && (
        <div className="space-y-3">
          <div className="p-4 rounded-lg bg-violet-900/20 border border-violet-700/30 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <Landmark className="h-6 w-6 text-violet-400" />
              <div>
                <p className="text-slate-200 font-semibold">{detail.compte_alliance.solde.toLocaleString('fr-FR')} F$</p>
                <p className="text-slate-400 text-xs">VBAN : {detail.compte_alliance.vban}</p>
              </div>
            </div>
            {canVirementCompteAlliance && (
              <button
                type="button"
                onClick={() => setShowVirementAlliance(!showVirementAlliance)}
                className="px-3 py-1.5 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 text-violet-200 text-sm flex items-center gap-1.5 transition"
              >
                <Send className="h-4 w-4" />
                Virement vers un VBAN
                {showVirementAlliance ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            )}
          </div>
          {isLeader && !canVirementCompteAlliance && (
            <p className="text-xs text-amber-500/90 px-1">
              Les virements depuis le compte alliance sont réservés au président. Le président peut autoriser les vice-présidents dans l&apos;onglet Paramètres.
            </p>
          )}
          {canVirementCompteAlliance && showVirementAlliance && (
            <div className="p-4 rounded-lg bg-slate-700/30 border border-violet-600/20 space-y-3">
              <p className="text-xs text-slate-400">
                Vous pouvez envoyer des fonds du compte alliance vers n&apos;importe quel VBAN Felitz (compte perso, entreprise, autre alliance, etc.).
              </p>
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-slate-300">VBAN destinataire</label>
                <input
                  type="text"
                  value={virementVban}
                  onChange={(e) => setVirementVban(e.target.value)}
                  placeholder="MIXOU… ENTERMIXOU… MIXALLIANCE…"
                  className="w-full px-3 py-2 rounded-lg border border-slate-600 bg-slate-800 text-slate-200 font-mono text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-2 items-end">
                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">Montant (F$)</label>
                  <input
                    type="number"
                    min={1}
                    value={virementMontant}
                    onChange={(e) => setVirementMontant(e.target.value)}
                    className="w-32 px-3 py-2 rounded-lg border border-slate-600 bg-slate-800 text-slate-200 text-sm"
                  />
                </div>
                <div className="flex-1 min-w-[120px]">
                  <label className="text-xs font-medium text-slate-300 block mb-1">Libellé (optionnel)</label>
                  <input
                    type="text"
                    value={virementLibelle}
                    onChange={(e) => setVirementLibelle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-600 bg-slate-800 text-slate-200 text-sm"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy || !virementVban.trim() || !virementMontant || Number(virementMontant) <= 0}
                  onClick={async () => {
                    try {
                      await api('/api/felitz/virement', 'POST', {
                        compte_source_id: detail.compte_alliance!.id,
                        vban_destination: virementVban.trim(),
                        montant: parseInt(virementMontant, 10),
                        libelle: virementLibelle.trim() || undefined,
                      });
                      flash('Virement effectué');
                      setVirementVban('');
                      setVirementMontant('');
                      setVirementLibelle('');
                      setShowVirementAlliance(false);
                      onRefresh();
                    } catch (err) {
                      flash(err instanceof Error ? err.message : 'Erreur', true);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium disabled:opacity-50"
                >
                  Envoyer
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!codeshareActif && (
        <p className="text-sm text-slate-500">Le codeshare n&apos;est pas activé pour cette alliance. Le président peut l&apos;activer dans les paramètres.</p>
      )}
      {codeshareActif && (
        <div className="p-4 rounded-lg bg-sky-900/20 border border-sky-700/30 space-y-4">
          <div>
            <h4 className="text-sm font-medium text-sky-300 flex items-center gap-2"><ArrowRightLeft className="h-4 w-4" />Codeshare — Partage des revenus</h4>
            <p className="text-xs text-slate-400 mt-1">Chaque PDG définit le % de ses revenus de vol reversé aux autres membres de l&apos;alliance.</p>
          </div>

          {!isPdg && (
            <p className="text-sm text-slate-500">Seuls les PDG de compagnies membres peuvent définir leur % codeshare. Si vous êtes PDG d&apos;une autre compagnie dans une autre alliance, sélectionnez-la dans la liste des alliances.</p>
          )}
          {isPdg && (
            <div>
              <p className="text-xs font-medium text-slate-300 mb-2 uppercase tracking-wide">Mon % de codeshare</p>
              <div className="flex items-center gap-3 p-3 rounded-lg bg-sky-800/20 border border-sky-700/40">
                <Building2 className="h-4 w-4 text-sky-400 flex-shrink-0" />
                <span className="text-sm text-slate-200 flex-1">{selectedMember?.compagnie?.nom || 'Ma compagnie'}</span>
                <input type="number" min={0} max={100} value={myCodeshare} onChange={e => setMyCodeshare(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                  className="w-20 rounded border border-slate-600 bg-slate-800 text-slate-200 px-2 py-1.5 text-sm text-right" />
                <span className="text-sm text-slate-400">%</span>
                <button disabled={busy || myCodeshare === (selectedMember?.codeshare_pourcent ?? 0)} onClick={async () => {
                  try { await api(`/api/alliances/${detail.id}/membres`, 'PATCH', { action: 'set_codeshare', codeshare_pourcent: myCodeshare, compagnie_id: activeCompId || undefined }); flash('Codeshare mis à jour'); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
                }} className="px-3 py-1.5 text-xs rounded bg-sky-600 text-white font-medium disabled:opacity-50 hover:bg-sky-500 transition">Enregistrer</button>
              </div>
            </div>
          )}

          {detail.membres.length > 1 && (
            <div>
              <p className="text-xs font-medium text-slate-300 mb-2 uppercase tracking-wide">% de partage de chaque compagnie</p>
              <div className="space-y-1">
                {detail.membres.map(m => (
                  <div key={`${m.id}-${m.compagnie_id}`} className="flex items-center justify-between gap-2 py-2 px-3 rounded-lg bg-slate-700/20">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-slate-500" />
                      <span className="text-sm text-slate-200">{m.compagnie?.nom || m.compagnie_id}</span>
                      {m.compagnie_id === activeCompId && <span className="text-[10px] bg-sky-600/30 text-sky-300 px-1.5 py-0.5 rounded">vous</span>}
                    </div>
                    <span className={`text-sm font-medium ${m.codeshare_pourcent > 0 ? 'text-sky-300' : 'text-slate-500'}`}>
                      {m.codeshare_pourcent}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {isPdg && (
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setShowContrib(!showContrib)} className="px-3 py-1.5 rounded-lg bg-emerald-600/20 text-emerald-300 text-sm flex items-center gap-1">
            <HandCoins className="h-4 w-4" /> Contribuer {showContrib ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
          <button onClick={() => setShowDemande(!showDemande)} className="px-3 py-1.5 rounded-lg bg-amber-600/20 text-amber-300 text-sm flex items-center gap-1">
            <MessageSquare className="h-4 w-4" /> Demander des fonds {showDemande ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>
      )}

      {showContrib && (
        <div className="p-4 rounded-lg bg-slate-700/20 space-y-3">
          <h4 className="text-sm font-medium text-slate-300">Contribuer au compte alliance</h4>
          <p className="text-xs text-slate-500">Depuis : <strong className="text-slate-300">{selectedMember?.compagnie?.nom || 'Compagnie sélectionnée'}</strong></p>
          <div className="flex gap-1 p-1 bg-slate-700/50 rounded-lg w-fit">
            <button type="button" onClick={() => setContribSource('compagnie')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${contribSource === 'compagnie' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              <Building2 className="h-3 w-3 inline mr-1" />Compte compagnie
            </button>
            <button type="button" onClick={() => setContribSource('personnel')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${contribSource === 'personnel' ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              <Wallet className="h-3 w-3 inline mr-1" />Compte personnel
            </button>
          </div>
          <div className="flex gap-2 flex-wrap">
            <input type="number" min="1" value={contribMontant} onChange={e => setContribMontant(e.target.value)} placeholder="Montant" className="rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 w-32 text-sm" />
            <input type="text" value={contribLibelle} onChange={e => setContribLibelle(e.target.value)} placeholder="Libellé (opt.)" className="rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 flex-1 text-sm" />
            <button disabled={busy || !contribMontant || Number(contribMontant) <= 0} onClick={async () => {
              const payload: Record<string, unknown> = { action: 'contribuer', montant: Number(contribMontant), libelle: contribLibelle || undefined, source: contribSource };
              if (contribSource === 'compagnie' && activeCompId) payload.compagnie_id = activeCompId;
              try { await api(`/api/alliances/${detail.id}/fonds`, 'POST', payload); flash(`${Number(contribMontant).toLocaleString('fr-FR')} F$ contribués depuis le compte ${contribSource === 'personnel' ? 'personnel' : 'compagnie'}`); setContribMontant(''); setContribLibelle(''); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
            }} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium disabled:opacity-50">Contribuer</button>
          </div>
        </div>
      )}

      {showDemande && (
        <div className="p-4 rounded-lg bg-slate-700/20 space-y-2">
          <h4 className="text-sm font-medium text-slate-300">Demander des fonds</h4>
          <p className="text-xs text-slate-500">Pour : <strong className="text-slate-300">{selectedMember?.compagnie?.nom || 'Compagnie sélectionnée'}</strong></p>
          <div className="flex gap-2 flex-wrap">
            <input type="number" min="1" value={fondsMontant} onChange={e => setFondsMontant(e.target.value)} placeholder="Montant" className="rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 w-32 text-sm" />
            <input type="text" value={fondsMotif} onChange={e => setFondsMotif(e.target.value)} placeholder="Motif *" className="rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 flex-1 text-sm" />
            <button disabled={busy || !fondsMontant || Number(fondsMontant) <= 0 || !fondsMotif.trim()} onClick={async () => {
              const payload: Record<string, unknown> = { action: 'demande_fonds', montant: Number(fondsMontant), motif: fondsMotif };
              if (activeCompId) payload.compagnie_id = activeCompId;
              try { await api(`/api/alliances/${detail.id}/fonds`, 'POST', payload); flash('Demande soumise'); setFondsMontant(''); setFondsMotif(''); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
            }} className="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-medium disabled:opacity-50">Envoyer</button>
          </div>
        </div>
      )}

      {isLeader && pendingDemandes.length > 0 && (
        <div>
          <h3 className="font-medium text-slate-200 mb-2">Demandes en attente</h3>
          {pendingDemandes.map(d => {
            const comp = detail.membres.find(m => m.compagnie_id === d.compagnie_id);
            return (
              <div key={d.id} className="p-3 rounded-lg bg-amber-900/10 border border-amber-700/20 mb-2 flex items-center justify-between flex-wrap gap-2">
                <div className="text-sm">
                  <span className="text-slate-200 font-medium">{comp?.compagnie?.nom || d.compagnie_id}</span>
                  <span className="text-slate-400"> — {d.montant.toLocaleString('fr-FR')} F$ — {d.motif}</span>
                </div>
                <div className="flex gap-2">
                  <button disabled={busy} onClick={async () => {
                    try { await api(`/api/alliances/${detail.id}/fonds`, 'PATCH', { demande_id: d.id, decision: 'accepter' }); flash('Fonds approuvés'); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
                  }} className="px-2 py-1 text-xs rounded bg-emerald-600 text-white disabled:opacity-50"><Check className="h-3 w-3 inline" /></button>
                  <button disabled={busy} onClick={async () => {
                    try { await api(`/api/alliances/${detail.id}/fonds`, 'PATCH', { demande_id: d.id, decision: 'refuser' }); flash('Demande refusée'); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
                  }} className="px-2 py-1 text-xs rounded bg-red-600/50 text-red-200 disabled:opacity-50"><X className="h-3 w-3 inline" /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detail.contributions.length > 0 && (
        <div>
          <h3 className="font-medium text-slate-200 mb-2">Historique contributions</h3>
          <div className="max-h-48 overflow-y-auto space-y-1">
            {detail.contributions.map(c => {
              const nom = c.compagnie_nom ?? detail.membres.find(m => m.compagnie_id === c.compagnie_id)?.compagnie?.nom ?? '?';
              return <div key={c.id} className="text-sm text-slate-400">{nom} — +{c.montant.toLocaleString('fr-FR')} F$ — {c.libelle} — {new Date(c.created_at).toLocaleDateString('fr-FR')}</div>;
            })}
          </div>
        </div>
      )}

      {isLeader && (detail.transactions_alliance?.length ?? 0) > 0 && (
        <div>
          <h3 className="font-medium text-slate-200 mb-2 flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-violet-400" /> Historique des virements et opérations
          </h3>
          <div className="max-h-64 overflow-y-auto space-y-1">
            {(detail.transactions_alliance || []).map(t => (
              <div key={t.id} className="flex items-center justify-between text-sm py-1.5 px-2 rounded bg-slate-700/20">
                <span className="text-slate-300 truncate flex-1">{t.libelle || '—'}</span>
                <span className={`font-medium whitespace-nowrap ml-2 ${t.type === 'credit' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {t.type === 'credit' ? '+' : '-'}{t.montant.toLocaleString('fr-FR')} F$
                </span>
                <span className="text-xs text-slate-500 ml-2">{new Date(t.created_at).toLocaleDateString('fr-FR')}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AnnoncesTab({ detail, isLeader, onRefresh, flash, api, busy }: {
  detail: AllianceDetail; isLeader: boolean;
  onRefresh: () => void; flash: (m: string, e?: boolean) => void;
  api: (u: string, m: string, b?: unknown) => Promise<unknown>; busy: boolean;
}) {
  const [titre, setTitre] = useState('');
  const [contenu, setContenu] = useState('');
  const [important, setImportant] = useState(false);
  const canPost = isLeader || detail.my_role === 'secretaire';

  return (
    <div className="space-y-6">
      {canPost && (
        <div className="p-4 rounded-lg bg-slate-700/20 space-y-2">
          <h4 className="text-sm font-medium text-slate-300">Publier une annonce</h4>
          <input type="text" value={titre} onChange={e => setTitre(e.target.value)} placeholder="Titre" className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm" />
          <textarea value={contenu} onChange={e => setContenu(e.target.value)} placeholder="Contenu" rows={3} className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm" />
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={important} onChange={e => setImportant(e.target.checked)} className="rounded border-slate-600" />
              Important
            </label>
            <button disabled={busy || !titre.trim() || !contenu.trim()} onClick={async () => {
              try { await api(`/api/alliances/${detail.id}/annonces`, 'POST', { titre, contenu, important }); flash('Annonce publiée'); setTitre(''); setContenu(''); setImportant(false); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
            }} className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium disabled:opacity-50 flex items-center gap-2">
              <Megaphone className="h-4 w-4" /> Publier
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {detail.annonces.length === 0 && <p className="text-slate-500 text-sm">Aucune annonce.</p>}
        {detail.annonces.map(a => (
          <div key={a.id} className={`p-4 rounded-lg border ${a.important ? 'bg-amber-900/10 border-amber-700/30' : 'bg-slate-700/10 border-slate-700/30'}`}>
            <div className="flex items-center gap-2 mb-1">
              {a.important && <ShieldCheck className="h-4 w-4 text-amber-400" />}
              <span className="font-medium text-slate-200">{a.titre}</span>
              <span className="text-xs text-slate-500">{new Date(a.created_at).toLocaleDateString('fr-FR')}</span>
            </div>
            <p className="text-sm text-slate-300 whitespace-pre-wrap">{a.contenu}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ParametresTab({ detail, isPresidentInAlliance, onRefresh, flash, api, busy }: {
  detail: AllianceDetail; isPresidentInAlliance: boolean; onRefresh: () => void;
  flash: (m: string, e?: boolean) => void;
  api: (u: string, m: string, b?: unknown) => Promise<unknown>; busy: boolean;
}) {
  const p = detail.parametres;
  const [form, setForm] = useState({
    codeshare_actif: p?.codeshare_actif ?? false,
    codeshare_pourcent: p?.codeshare_pourcent ?? 0,
    taxe_alliance_actif: p?.taxe_alliance_actif ?? false,
    taxe_alliance_pourcent: p?.taxe_alliance_pourcent ?? 0,
    transfert_avions_actif: p?.transfert_avions_actif ?? false,
    pret_avions_actif: p?.pret_avions_actif ?? false,
    don_avions_actif: p?.don_avions_actif ?? false,
    partage_hubs_actif: p?.partage_hubs_actif ?? false,
    virement_vice_president_autorise: p?.virement_vice_president_autorise !== false,
  });

  const [editNom, setEditNom] = useState(detail.nom);
  const [editDesc, setEditDesc] = useState(detail.description || '');
  const [editDevise, setEditDevise] = useState(detail.devise || '');

  function toggle(key: keyof typeof form) {
    setForm(f => ({ ...f, [key]: !f[key] }));
  }
  function setNum(key: 'codeshare_pourcent' | 'taxe_alliance_pourcent', v: number) {
    setForm(f => ({ ...f, [key]: Math.min(100, Math.max(0, v)) }));
  }

  const items: { key: keyof typeof form; label: string; desc: string; sub?: 'codeshare_pourcent' | 'taxe_alliance_pourcent'; subLabel?: string }[] = [
    { key: 'codeshare_actif', label: 'Codeshare', desc: 'Chaque PDG définit un % de ses revenus de vol qui sera redistribué aux autres membres de l\'alliance. Le % se configure dans l\'onglet Finances.' },
    { key: 'taxe_alliance_actif', label: 'Taxe alliance', desc: 'Prélève automatiquement un % des revenus de chaque vol pour alimenter le compte de l\'alliance.', sub: 'taxe_alliance_pourcent', subLabel: '% taxe' },
    { key: 'transfert_avions_actif', label: 'Vente d\'avions entre membres', desc: 'Permet aux compagnies membres de se vendre des avions entre elles contre des F$.' },
    { key: 'pret_avions_actif', label: 'Prêt d\'avions entre membres', desc: 'Les locations d\'avions entre membres de l\'alliance deviennent gratuites (pas de loyer journalier).' },
    { key: 'don_avions_actif', label: 'Don d\'avions entre membres', desc: 'Permet aux compagnies membres de donner gratuitement des avions à d\'autres membres.' },
    { key: 'partage_hubs_actif', label: 'Partage de hubs', desc: 'Les compagnies peuvent réparer leurs avions dans les hubs des autres membres de l\'alliance.' },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h3 className="font-medium text-slate-200">Informations générales</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Nom</label>
            <input type="text" value={editNom} onChange={e => setEditNom(e.target.value)} className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Devise</label>
            <input type="text" value={editDevise} onChange={e => setEditDevise(e.target.value)} className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-500 mb-1">Description</label>
            <textarea value={editDesc} onChange={e => setEditDesc(e.target.value)} rows={2} className="w-full rounded-lg border border-slate-600 bg-slate-800 text-slate-200 px-3 py-2 text-sm" />
          </div>
        </div>
        <button disabled={busy} onClick={async () => {
          try { await api(`/api/alliances/${detail.id}`, 'PATCH', { nom: editNom, description: editDesc, devise: editDevise }); flash('Informations mises à jour'); onRefresh(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
        }} className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium disabled:opacity-50">Enregistrer</button>
      </div>

      <div className="pt-4 border-t border-slate-700 space-y-3">
        <h3 className="font-medium text-slate-200">Options de l&apos;alliance</h3>
        {items.map(item => (
          <div key={item.key} className="rounded-lg bg-slate-700/20 px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-200">{item.label}</span>
              <button onClick={() => toggle(item.key)} className={`w-10 h-5 rounded-full transition flex-shrink-0 ${form[item.key] ? 'bg-violet-500' : 'bg-slate-600'} relative`}>
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${form[item.key] ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-1">{item.desc}</p>
            {item.sub && form[item.key] && (
              <div className="flex items-center gap-2 mt-2 pt-2 border-t border-slate-700/50">
                <span className="text-xs text-slate-400">{item.subLabel}</span>
                <input type="number" min={0} max={100} value={form[item.sub]} onChange={e => setNum(item.sub!, Number(e.target.value) || 0)} className="w-20 rounded border border-slate-600 bg-slate-800 text-slate-200 px-2 py-1 text-sm text-right" />
              </div>
            )}
          </div>
        ))}
        {isPresidentInAlliance && (
          <div className="rounded-lg bg-amber-900/10 border border-amber-700/20 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-sm font-medium text-slate-200">Virements compte alliance par les vice-présidents</span>
                <p className="text-xs text-slate-500 mt-1">Si activé, les vice-présidents peuvent effectuer des virements depuis le compte Felitz de l&apos;alliance, comme le président. Si désactivé, seul le président peut les faire.</p>
              </div>
              <button type="button" onClick={() => setForm(f => ({ ...f, virement_vice_president_autorise: !f.virement_vice_president_autorise }))} className={`w-10 h-5 rounded-full transition flex-shrink-0 ${form.virement_vice_president_autorise ? 'bg-amber-500' : 'bg-slate-600'} relative`}>
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${form.virement_vice_president_autorise ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
          </div>
        )}

        <button disabled={busy} onClick={async () => {
          try {
            const payload: Record<string, unknown> = { ...form };
            if (!isPresidentInAlliance) delete payload.virement_vice_president_autorise;
            await api(`/api/alliances/${detail.id}/parametres`, 'PATCH', payload);
            flash('Paramètres enregistrés');
            onRefresh();
          } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
        }} className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-medium disabled:opacity-50">Enregistrer les paramètres</button>
      </div>

      {detail.my_role === 'president' && (
        <div className="pt-4 border-t border-red-700/30 space-y-2">
          <h3 className="font-medium text-red-400">Zone dangereuse</h3>
          <button disabled={busy} onClick={async () => {
            if (!confirm('Dissoudre l\'alliance ? Cette action est irréversible.')) return;
            try { await api(`/api/alliances/${detail.id}`, 'DELETE'); flash('Alliance dissoute'); window.location.reload(); } catch (err) { flash(err instanceof Error ? err.message : 'Erreur', true); }
          }} className="px-4 py-2 rounded-lg bg-red-600/30 text-red-300 text-sm font-medium hover:bg-red-600/50 disabled:opacity-50">
            Dissoudre l&apos;alliance
          </button>
        </div>
      )}
    </div>
  );
}
