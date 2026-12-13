import Link from 'next/link';
import AdminDirectory from './AdminDirectory';
import AdminOperations from '@/components/AdminOperations';
import {
  Users, Clock, Building2, Plane, FileText, Shield, Award, Landmark,
  Receipt, UserPlus, Store, MapPin, AlertTriangle, GraduationCap, Lock,
  Package, KeyRound, Wrench, Handshake, LayoutDashboard, Activity,
  Settings, Route, Flame, ImageIcon, HardDrive, ScrollText,   Radio,
  CalendarDays,
  TrendingUp, CheckCircle2, Bot,
} from 'lucide-react';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

interface LinkItem {
  href: string;
  label: string;
  desc?: string;
  icon: typeof Users;
  countKey?: string;
}

interface Section {
  title: string;
  icon: typeof Users;
  color: string;
  links: LinkItem[];
}

const sections: Section[] = [
  {
    title: 'Actions requises',
    icon: Activity,
    color: 'amber',
    links: [
      { href: '/admin/plans-vol', label: 'Plans de vol', desc: 'Non clôturés & historique', icon: AlertTriangle, countKey: 'plansNonClotures' },
      { href: '/admin/vols', label: 'Vols en attente', desc: 'Validation des vols', icon: Clock, countKey: 'volsEnAttente' },
      { href: '/admin/password-reset-requests', label: 'Mots de passe', desc: 'Demandes de réinitialisation', icon: KeyRound, countKey: 'passwordResetRequests' },
      { href: '/admin/aeroschool', label: 'AeroSchool', desc: 'Questionnaires à corriger', icon: GraduationCap, countKey: 'aeroschoolResponses' },
      { href: '/admin/hangar-market', label: 'Hangar Market', desc: 'Demandes de revente', icon: Store, countKey: 'demandesRevente' },
      { href: '/admin/incidents', label: 'Incidents de vol', desc: 'Crash & urgences a examiner', icon: Flame, countKey: 'incidentsEnAttente' },
    ],
  },
  {
    title: 'Utilisateurs & Organisations',
    icon: Users,
    color: 'sky',
    links: [
      { href: '/admin/pilotes', label: 'Pilotes', desc: 'Gestion des comptes', icon: Users },
      { href: '/admin/compagnies', label: 'Compagnies', desc: 'Créer & gérer', icon: Building2 },
      { href: '/admin/employes', label: 'Employés', desc: 'Affectation aux compagnies', icon: UserPlus },
      { href: '/admin/alliances', label: 'Alliances', desc: 'Créer & superviser', icon: Handshake },
      { href: '/admin/reparation', label: 'Entreprises de réparation', desc: 'Créer & gérer', icon: Wrench },
    ],
  },
  {
    title: 'Flotte & Aviation',
    icon: Plane,
    color: 'violet',
    links: [
      { href: '/admin/types-avion', label: 'Types d\'avion', desc: 'Modèles & prix', icon: Plane },
      { href: '/admin/avions', label: 'Avions', desc: 'Flotte globale', icon: MapPin },
      { href: '/admin/inventaire', label: 'Inventaires', desc: 'Tous les pilotes', icon: Package },
    ],
  },
  {
    title: 'Opérations militaires',
    icon: Shield,
    color: 'emerald',
    links: [
      { href: '/admin/militaire', label: 'Vols militaires', desc: 'Suivi des missions', icon: Shield },
      { href: '/admin/armee', label: 'Configuration armée', desc: 'Grades & paramètres', icon: Shield },
    ],
  },
  {
    title: 'Économie & Finance',
    icon: Landmark,
    color: 'amber',
    links: [
      { href: '/admin/felitz-bank', label: 'Felitz Bank', desc: 'Comptes & transactions', icon: Landmark },
      { href: '/admin/taxes', label: 'Taxes', desc: 'Taxes aéroportuaires', icon: Receipt },
      { href: '/admin/economie', label: 'Économie & RSE', desc: 'Ouverture et contrôle', icon: TrendingUp },
    ],
  },
  {
    title: 'Configuration',
    icon: Settings,
    color: 'slate',
    links: [
      { href: '/admin/documents', label: 'Documents', desc: 'Gestion des documents', icon: FileText },
      { href: '/admin/dossiers-formation', label: 'DOSSIER FORMATION', desc: 'Archives PDF fin de formation', icon: Package },
      { href: '/admin/licences', label: 'Licences', desc: 'Licences & qualifications', icon: Award },
      { href: '/admin/sid-star', label: 'SID / STAR', desc: 'Procédures de départ et d\'arrivée', icon: Route },
      { href: '/admin/cartographie-temporaire', label: 'Cartographie temporaire', desc: 'Edition et validation des cartes', icon: MapPin },
      { href: '/admin/securite', label: 'Sécurité', desc: 'Connexions & IPs', icon: Lock },
      { href: '/admin/storage', label: 'Storage', desc: 'Images & logos stockés', icon: ImageIcon },
      { href: '/admin/storage-overview', label: 'Espace disque', desc: 'Vue d\'ensemble du stockage', icon: HardDrive },
      { href: '/admin/logs', label: 'Journal d\'activité', desc: 'Toutes les actions du site', icon: ScrollText },
      { href: '/admin/atis-bots', label: 'Bots ATIS', desc: 'Diagnostic & déploiement multi-bot', icon: Radio },
      { href: '/admin/radar-beta', label: 'Radar beta', desc: 'Prototype radar ATC', icon: Activity },
      { href: '/admin/support-bot', label: 'PTFR Assistance', desc: 'Tickets Discord, équipe et configuration', icon: Bot },
      { href: '/app/calendrier', label: 'Calendrier site', desc: 'Événements PTFR (édition admin)', icon: CalendarDays },
      { href: '/admin/evenements-majeurs', label: 'Événements majeurs', desc: 'Manifestes, slots et réservations ATC', icon: CalendarDays },
    ],
  },
];

interface AdminStats {
  counts: Record<string, number>;
  totalPilotes: number | null;
  totalCompagnies: number | null;
  totalVolsValides: number | null;
}

async function getAdminData(): Promise<AdminStats> {
  const counts: Record<string, number> = {};
  let totalPilotes: number | null = null;
  let totalCompagnies: number | null = null;
  let totalVolsValides: number | null = null;
  try {
    const admin = createAdminClient();
    const results = await Promise.allSettled([
      admin.from('password_reset_requests').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
      admin.from('vols').select('*', { count: 'exact', head: true }).eq('statut', 'en_attente'),
      admin.from('plans_vol').select('*', { count: 'exact', head: true }).in('statut', ['depose', 'en_attente']).or('created_by_atc.is.null,created_by_atc.eq.false'),
      admin.from('aeroschool_responses').select('*', { count: 'exact', head: true }).neq('status', 'reviewed'),
      admin.from('hangar_market_reventes').select('*', { count: 'exact', head: true }).eq('statut', 'en_attente'),
      admin.from('incidents_vol').select('*', { count: 'exact', head: true }).in('statut', ['en_attente', 'en_examen']),
      admin.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'pilote'),
      admin.from('compagnies').select('*', { count: 'exact', head: true }),
      admin.from('vols').select('*', { count: 'exact', head: true }).eq('statut', 'validé'),
    ]);
    const keys = ['passwordResetRequests', 'volsEnAttente', 'plansNonClotures', 'aeroschoolResponses', 'demandesRevente', 'incidentsEnAttente'];
    const totals = results.map(result => result.status === 'fulfilled' && !result.value.error
      ? result.value.count ?? null : null);
    keys.forEach((key, i) => {
      const count = totals[i];
      if (count !== null) counts[key] = count;
    });
    [totalPilotes, totalCompagnies, totalVolsValides] = totals.slice(6);
  } catch {
    console.warn('[admin] Statistiques indisponibles');
  }
  return { counts, totalPilotes, totalCompagnies, totalVolsValides };
}

const COLOR_MAP: Record<string, { bg: string; text: string; border: string; iconBg: string }> = {
  amber: { bg: 'bg-amber-500/5', text: 'text-amber-400', border: 'border-amber-500/20', iconBg: 'bg-amber-500/10' },
  sky: { bg: 'bg-sky-500/5', text: 'text-sky-400', border: 'border-sky-500/20', iconBg: 'bg-sky-500/10' },
  violet: { bg: 'bg-violet-500/5', text: 'text-violet-400', border: 'border-violet-500/20', iconBg: 'bg-violet-500/10' },
  emerald: { bg: 'bg-emerald-500/5', text: 'text-emerald-400', border: 'border-emerald-500/20', iconBg: 'bg-emerald-500/10' },
  slate: { bg: 'bg-slate-500/5', text: 'text-slate-400', border: 'border-slate-500/20', iconBg: 'bg-slate-500/10' },
};

export default async function AdminPage() {
  const { counts, totalPilotes, totalCompagnies, totalVolsValides } = await getAdminData();
  const totalPending = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-8">
      <div className="workspace-banner">
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between flex-wrap gap-4">
            <div>
              <div className="flex items-center gap-3 mb-1">
                <div className="p-2.5 rounded-xl bg-white/8 border border-white/10">
                  <LayoutDashboard className="h-6 w-6 text-sky-400" />
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Administration</h1>
              </div>
              <p className="text-slate-400 text-sm">Suivi du réseau et demandes à traiter</p>
            </div>
            {totalPending > 0 && (
              <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30">
                <Activity className="h-5 w-5 text-amber-400 shrink-0 animate-pulse-soft" />
                <div>
                  <p className="text-amber-200 font-semibold text-sm">{totalPending} action{totalPending > 1 ? 's' : ''} en attente</p>
                  <p className="text-amber-400/70 text-xs mt-0.5 flex flex-wrap gap-x-2">
                    {(counts.plansNonClotures ?? 0) > 0 && <span>Plans: {counts.plansNonClotures}</span>}
                    {(counts.volsEnAttente ?? 0) > 0 && <span>Vols: {counts.volsEnAttente}</span>}
                    {(counts.aeroschoolResponses ?? 0) > 0 && <span>AeroSchool: {counts.aeroschoolResponses}</span>}
                    {(counts.incidentsEnAttente ?? 0) > 0 && <span>Incidents: {counts.incidentsEnAttente}</span>}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Stats rapides */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-5">
            <div className="flex items-center gap-3 rounded-xl bg-white/5 border border-white/8 px-4 py-3">
              <div className="p-1.5 rounded-lg bg-sky-500/15">
                <Users className="h-4 w-4 text-sky-400" />
              </div>
              <div>
                <p className="text-xl font-bold text-sky-300 tabular-nums">{totalPilotes?.toLocaleString('fr-FR') ?? '—'}</p>
                <p className="text-xs text-slate-500">Pilotes</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white/5 border border-white/8 px-4 py-3">
              <div className="p-1.5 rounded-lg bg-violet-500/15">
                <Building2 className="h-4 w-4 text-violet-400" />
              </div>
              <div>
                <p className="text-xl font-bold text-violet-300 tabular-nums">{totalCompagnies?.toLocaleString('fr-FR') ?? '—'}</p>
                <p className="text-xs text-slate-500">Compagnies</p>
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 flex items-center gap-3 rounded-xl bg-white/5 border border-white/8 px-4 py-3">
              <div className="p-1.5 rounded-lg bg-emerald-500/15">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              </div>
              <div>
                <p className="text-xl font-bold text-emerald-300 tabular-nums">{totalVolsValides?.toLocaleString('fr-FR') ?? '—'}</p>
                <p className="text-xs text-slate-500">Vols validés</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {(Object.keys(counts).length < 6 || [totalPilotes, totalCompagnies, totalVolsValides].includes(null)) && (
        <p role="status" className="text-sm text-amber-300">Certains compteurs sont indisponibles. Les totaux affichés peuvent être partiels.</p>
      )}
      <AdminDirectory groups={sections.map(section => ({
        title: section.title,
        links: section.links.map(({ href, label, desc, countKey }) => ({
          href, label, desc, count: countKey ? counts[countKey] : undefined,
        })),
      }))} />
      <AdminOperations />
      {sections.map((section, index) => {
        const SectionIcon = section.icon;
        const colors = COLOR_MAP[section.color] || COLOR_MAP.slate;
        const sectionHasPending = section.links.some(l => l.countKey && (counts[l.countKey] ?? 0) > 0);

        return (
          <div key={section.title} id={`outils-${index}`} className="scroll-mt-24">
            <div className="flex items-center gap-2 mb-3">
              <SectionIcon className={`h-5 w-5 ${colors.text}`} />
              <h2 className="text-lg font-semibold text-slate-200">{section.title}</h2>
              {sectionHasPending && (
                <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-bold bg-red-500 text-white">
                  {section.links.reduce((sum, l) => sum + (l.countKey ? (counts[l.countKey] ?? 0) : 0), 0)}
                </span>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[...section.links]
                .sort((a, b) => {
                  const ca = a.countKey ? (counts[a.countKey] ?? 0) : 0;
                  const cb = b.countKey ? (counts[b.countKey] ?? 0) : 0;
                  return cb - ca;
                })
                .map(link => {
                const Icon = link.icon;
                const count = link.countKey ? (counts[link.countKey] ?? 0) : 0;
                const hasBadge = count > 0;

                return (
                  <Link key={link.href} href={link.href}
                    className={`group relative flex items-center gap-3 p-4 rounded-xl border transition-all duration-200 md:hover:-translate-y-0.5 md:hover:shadow-lg ${
                      hasBadge
                        ? 'border-amber-500/40 bg-amber-500/5 md:hover:bg-amber-500/10 md:hover:border-amber-500/60'
                        : `${colors.border} bg-slate-800/20 md:hover:bg-slate-800/40 md:hover:border-slate-600/50`
                    }`}>
                    <div className="relative shrink-0">
                      <div className={`p-2 rounded-lg transition-colors ${hasBadge ? 'bg-amber-500/15' : colors.iconBg} md:group-hover:scale-105`}>
                        <Icon className={`h-5 w-5 ${hasBadge ? 'text-amber-400' : colors.text}`} />
                      </div>
                      {hasBadge && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] flex items-center justify-center px-1 rounded-full bg-red-500 text-white text-[10px] font-bold shadow-lg shadow-red-500/30">
                          {count > 99 ? '99+' : count}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium text-slate-200 group-hover:text-white transition-colors">{link.label}</p>
                      {link.desc && <p className="text-xs text-slate-400 group-hover:text-slate-300 transition-colors">{link.desc}</p>}
                      {hasBadge && <p className="text-xs text-amber-400/80 mt-0.5">{count} en attente</p>}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
