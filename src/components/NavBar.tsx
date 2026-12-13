'use client';

import { useState, useRef, useEffect, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import SpaceNavHeader, { SpaceSearch } from '@/components/SpaceNavHeader';
import {
  BookOpen, BookUser, LayoutDashboard, FileText, User, Users, LogOut, Shield,
  ScrollText, ChevronDown, Plane, Building2, Landmark, Package, Mail, Map, CalendarDays,
  Store, AlertTriangle, Gauge, Wrench, Eye, Trophy, Menu, X, Clock, GraduationCap,
  ArrowLeft, LayoutGrid,
} from 'lucide-react';
import AdminSpaceSelector from '@/components/AdminSpaceSelector';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import NotificationBell from '@/components/NotificationBell';

interface NavBarProps {
  isAdmin: boolean;
  isInstructeur?: boolean;
  isArmee?: boolean;
  isPdg?: boolean;
  hasCompagnie?: boolean;
  isIfsa?: boolean;
  isReparateur?: boolean;
  pendingVolsCount?: number;
  adminPlansEnAttenteCount?: number;
  adminPasswordResetCount?: number;
  adminAeroschoolCount?: number;
  volsAConfirmerCount?: number;
  messagesNonLusCount?: number;
  invitationsCount?: number;
  signalementsNouveauxCount?: number;
  allianceInvitationsCount?: number;
}

export default function NavBar({
  isAdmin,
  isArmee = false,
  isPdg = false,
  hasCompagnie = false,
  isIfsa = false,
  isReparateur = false,
  pendingVolsCount = 0,
  adminPlansEnAttenteCount = 0,
  adminPasswordResetCount = 0,
  adminAeroschoolCount = 0,
  volsAConfirmerCount = 0,
  messagesNonLusCount = 0,
  invitationsCount = 0,
  signalementsNouveauxCount = 0,
  allianceInvitationsCount = 0,
}: NavBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [, startTransition] = useTransition();

  const [mounted, setMounted] = useState(false);

  // Mega-menu Espace Pilote (desktop)
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0 });

  // Menu compte (desktop)
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);

  // Drawer mobile
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Horloge UTC
  const [utcTime, setUtcTime] = useState('--:--z');
  useEffect(() => {
    function tick() {
      const now = new Date();
      setUtcTime(
        `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}z`,
      );
    }
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // Ferme les menus au changement de route
  useEffect(() => {
    setMobileOpen(false);
    setMenuOpen(false);
    setAccountOpen(false);
  }, [pathname]);

  // Clic extérieur
  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const t = e.target as Node | null;
      if (!t) return;
      if (menuOpen && !triggerRef.current?.contains(t) && !dropdownRef.current?.contains(t)) {
        setMenuOpen(false);
      }
      if (accountOpen && !accountRef.current?.contains(t)) {
        setAccountOpen(false);
      }
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [menuOpen, accountOpen]);

  // Bloque le scroll quand le drawer mobile est ouvert
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  // Clavier & resize
  useEffect(() => {
    if (!menuOpen && !mobileOpen && !accountOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        setMobileOpen(false);
        setAccountOpen(false);
      }
    }
    function closeOnResize() {
      if (window.matchMedia('(min-width: 1280px)').matches) setMobileOpen(false);
      else {
        setMenuOpen(false);
        setAccountOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', closeOnResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', closeOnResize);
    };
  }, [menuOpen, mobileOpen, accountOpen]);

  // Position sécurisée du mega-menu 3 colonnes
  useEffect(() => {
    if (!menuOpen) return;
    function reposition() {
      if (!triggerRef.current) return;
      const r = triggerRef.current.getBoundingClientRect();
      const menuWidth = Math.min(720, window.innerWidth - 24);
      const maxLeft = Math.max(12, window.innerWidth - menuWidth - 12);
      setDropdownPos({ top: r.bottom + 8, left: Math.min(r.left, maxLeft) });
    }
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [menuOpen]);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push('/login');
    startTransition(() => router.refresh());
  }

  function handleBack() {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
      return;
    }
    router.push('/pilote');
  }

  type PiloteMenuItem = { href: string; label: string; icon: typeof BookOpen; badge: number };
  type PiloteSection = { label: string; items: PiloteMenuItem[] };

  const totalMessagesBadge = messagesNonLusCount + invitationsCount;
  const totalAdminBadge =
    pendingVolsCount + adminPlansEnAttenteCount + adminPasswordResetCount + adminAeroschoolCount;

  const volSection: PiloteSection = {
    label: 'Vol',
    items: [
      { href: '/pilote', label: 'Salle de préparation', icon: LayoutDashboard, badge: 0 },
      { href: '/logbook', label: 'Carnet de vol', icon: BookOpen, badge: 0 },
      { href: '/logbook/depot-plan-vol', label: 'Déposer un plan', icon: Plane, badge: 0 },
      { href: '/logbook/plans-vol', label: 'Mes plans de vol', icon: FileText, badge: 0 },
      { href: '/marche-passagers', label: 'Marché passagers', icon: Map, badge: 0 },
      { href: '/marche-cargo', label: 'Marché cargo', icon: Package, badge: 0 },
    ],
  };

  const financeSection: PiloteSection = {
    label: 'Finance & Marché',
    items: [
      { href: '/felitz-bank', label: 'Felitz Bank', icon: Landmark, badge: 0 },
      { href: '/marketplace', label: 'Marketplace', icon: Package, badge: 0 },
      { href: '/hangar-market', label: 'Hangar Market', icon: Store, badge: 0 },
    ],
  };

  const communauteSection: PiloteSection = {
    label: 'Communauté',
    items: [
      { href: '/messagerie', label: 'Messagerie', icon: Mail, badge: totalMessagesBadge },
      { href: '/annuaire', label: 'Annuaire', icon: BookUser, badge: 0 },
      ...(hasCompagnie
        ? [
            { href: '/ma-compagnie', label: 'Ma compagnie', icon: Building2, badge: 0 },
            { href: '/alliance', label: 'Alliance', icon: Users, badge: allianceInvitationsCount },
          ]
        : []),
      ...(isArmee || isAdmin ? [{ href: '/militaire', label: 'Espace militaire', icon: Shield, badge: 0 }] : []),
    ],
  };

  const outilsSection: PiloteSection = {
    label: 'Outils',
    items: [
      ...(isReparateur || isPdg ? [{ href: '/reparation', label: 'Réparation', icon: Wrench, badge: 0 }] : []),
      { href: '/inventaire', label: 'Mes avions', icon: Plane, badge: 0 },
      { href: '/perf-ptfs', label: 'Calculateur perf', icon: Gauge, badge: 0 },
    ],
  };

  const infosSection: PiloteSection = {
    label: 'Infos & Docs',
    items: [
      { href: '/documents', label: 'Documents', icon: FileText, badge: 0 },
      { href: '/notams', label: 'NOTAMs', icon: ScrollText, badge: 0 },
      { href: '/app/calendrier', label: 'Calendrier', icon: CalendarDays, badge: 0 },
      { href: '/aeroschool', label: 'AeroSchool', icon: GraduationCap, badge: 0 },
      { href: '/livret-progression', label: 'Livret CAT', icon: BookOpen, badge: 0 },
      { href: '/manuel-controleur', label: 'Manuel contrôleur', icon: BookOpen, badge: 0 },
      { href: '/code-de-conduite', label: 'Code de conduite', icon: ScrollText, badge: 0 },
      { href: '/avis-web', label: 'Avis Web', icon: Users, badge: 0 },
      { href: '/classement', label: 'Classement', icon: Trophy, badge: 0 },
      { href: '/signalement', label: 'Déposer un signalement', icon: AlertTriangle, badge: 0 },
    ],
  };

  // Répartition équilibrée en 3 colonnes (~9 items max par colonne = aucun scroll)
  const desktopColumns: PiloteSection[][] = [
    [volSection, financeSection],
    [communauteSection, outilsSection],
    [infosSection],
  ];

  const allSections: PiloteSection[] = [
    volSection,
    communauteSection,
    financeSection,
    outilsSection,
    infosSection,
  ];

  const isRootPilotPage = pathname === '/pilote' || pathname === '/logbook';
  const totalMenuBadge = allianceInvitationsCount;
  const totalMobileBadge =
    volsAConfirmerCount +
    totalMessagesBadge +
    allianceInvitationsCount +
    (isAdmin ? totalAdminBadge : 0) +
    (isIfsa ? signalementsNouveauxCount : 0);

  return (
    <>
      <a
        href="#main-content"
        className="sr-only z-[100] rounded bg-slate-100 px-4 py-3 text-slate-950 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Aller au contenu
      </a>

      <SpaceNavHeader className="border-slate-800/80 bg-[#0b111d]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-screen-2xl items-center justify-between gap-2 px-3 sm:px-4">
          {/* ── GAUCHE : Mobile Menu / Desktop Navigation ── */}
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              ref={mobileTriggerRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Ouvrir le menu"
              aria-expanded={mobileOpen}
              aria-controls="pilot-mobile-navigation"
              className="xl:hidden relative inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-500/40 hover:bg-slate-800 transition-colors shrink-0"
            >
              <Menu className="h-4 w-4" />
              <span className="hidden min-[430px]:inline">Menu</span>
              {totalMobileBadge > 0 && (
                <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {totalMobileBadge > 99 ? '99+' : totalMobileBadge}
                </span>
              )}
            </button>

            {!isRootPilotPage && (
              <button
                type="button"
                onClick={handleBack}
                title="Revenir à la page précédente"
                className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 transition-colors shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Retour</span>
              </button>
            )}

            <nav aria-label="Navigation principale" className="hidden xl:flex items-center gap-1 min-w-0">
              <button
                ref={triggerRef}
                type="button"
                aria-controls="pilot-navigation-menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
                className={cn(
                  'relative inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors select-none border',
                  menuOpen
                    ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:border-slate-700 hover:bg-slate-800 hover:text-white',
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                <span>Espace Pilote</span>
                <ChevronDown className={cn('h-3.5 w-3.5 text-slate-400 transition-transform duration-200', menuOpen && 'rotate-180')} />
                {totalMenuBadge > 0 && (
                  <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                    {totalMenuBadge > 99 ? '99+' : totalMenuBadge}
                  </span>
                )}
              </button>

              <span className="mx-1 h-4 w-px bg-slate-800 shrink-0" />

              <NavItem href="/logbook" active={pathname === '/logbook'}>
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Carnet</span>
              </NavItem>

              <NavItem href="/logbook/plans-vol" active={pathname.startsWith('/logbook/plans-vol') || pathname.startsWith('/logbook/depot-plan-vol')}>
                <Plane className="h-3.5 w-3.5 shrink-0" />
                <span>Plans de vol</span>
              </NavItem>

              <NavItem href="/instruction" active={pathname.startsWith('/instruction')}>
                <GraduationCap className="h-3.5 w-3.5 shrink-0" />
                <span>Instruction</span>
              </NavItem>

              <NavItem href="/carte-atc" active={pathname === '/carte-atc'} accent="emerald" title="Carte œil du web">
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span>ODW</span>
              </NavItem>

              {volsAConfirmerCount > 0 && (
                <Link
                  href="/logbook/a-confirmer"
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold border transition-colors shrink-0 ml-1',
                    pathname === '/logbook/a-confirmer'
                      ? 'border-red-500/60 bg-red-500/20 text-red-200'
                      : 'border-red-500/35 bg-red-500/10 text-red-300 hover:bg-red-500/20',
                  )}
                >
                  <span>À confirmer</span>
                  <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                    {volsAConfirmerCount > 99 ? '99+' : volsAConfirmerCount}
                  </span>
                </Link>
              )}

              {(isAdmin || isIfsa) && <span className="mx-1 h-4 w-px bg-slate-800 shrink-0" />}

              {isAdmin && (
                <NavItem href="/admin" active={pathname.startsWith('/admin')} accent="purple">
                  <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
                  <span>Admin</span>
                  {totalAdminBadge > 0 && (
                    <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                      {totalAdminBadge > 99 ? '99+' : totalAdminBadge}
                    </span>
                  )}
                </NavItem>
              )}

              {(isIfsa || isAdmin) && (
                <NavItem href="/ifsa" active={pathname.startsWith('/ifsa')} accent="indigo">
                  <Shield className="h-3.5 w-3.5 shrink-0" />
                  <span>IFSA</span>
                  {signalementsNouveauxCount > 0 && (
                    <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-bold text-white">
                      {signalementsNouveauxCount > 99 ? '99+' : signalementsNouveauxCount}
                    </span>
                  )}
                </NavItem>
              )}
            </nav>
          </div>

          {/* ── DROITE : Utilitaires, Messagerie, Notifs, Compte ── */}
          <div className="flex items-center gap-1.5 shrink-0">
            <SpaceSearch pathname={pathname} items={[
              ...allSections.flatMap(section => section.items.map(item => ({ ...item, group: section.label }))),
              { href: '/instruction', label: 'Instruction' },
              { href: '/carte-atc', label: 'Carte ATC' },
              { href: '/compte', label: 'Mon compte' },
              ...(isAdmin ? [{ href: '/admin', label: 'Administration', badge: totalAdminBadge },
                { href: '/admin/support-bot', label: 'PTFR Assistance · Tickets' }] : []),
              ...(isIfsa || isAdmin ? [{ href: '/ifsa', label: 'IFSA', badge: signalementsNouveauxCount }] : []),
            ]} />
            {isAdmin && (
              <div className="hidden xl:block">
                <AdminSpaceSelector />
              </div>
            )}

            <div
              className="hidden sm:flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 select-none"
              title="Heure UTC"
            >
              <Clock className="h-3.5 w-3.5 text-sky-400/80 hidden sm:block" />
              <span className="text-[11px] sm:text-xs font-mono font-semibold text-sky-300 tracking-wider">
                {utcTime}
              </span>
            </div>

            <Link
              href="/messagerie"
              title="Messagerie"
              aria-label="Messagerie"
              className={cn(
                'relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors',
                pathname.startsWith('/messagerie')
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100',
              )}
            >
              <Mail className="h-4 w-4" />
              {totalMessagesBadge > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-[#0b111d]">
                  {totalMessagesBadge > 99 ? '99+' : totalMessagesBadge}
                </span>
              )}
            </Link>

            <NotificationBell />

            <div ref={accountRef} className="relative hidden xl:block">
              <button
                type="button"
                onClick={() => setAccountOpen((o) => !o)}
                aria-expanded={accountOpen}
                title="Compte"
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors',
                  accountOpen || pathname === '/compte'
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                    : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800 hover:text-white',
                )}
              >
                <User className="h-4 w-4" />
                <ChevronDown className={cn('h-3.5 w-3.5 text-slate-400 transition-transform', accountOpen && 'rotate-180')} />
              </button>

              {accountOpen && (
                <div className="absolute right-0 mt-2 w-48 rounded-xl border border-slate-700/70 bg-[#0d1424] p-1.5 shadow-2xl z-50">
                  <Link
                    href="/compte"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                  >
                    <User className="h-3.5 w-3.5 text-slate-400" />
                    Mon compte
                  </Link>
                  <div className="my-1 h-px bg-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false);
                      void handleLogout();
                    }}
                    className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Déconnexion
                  </button>
                </div>
              )}
            </div>

            <Link
              href="/compte"
              title="Mon compte"
              className={cn(
                'xl:hidden flex h-9 w-9 items-center justify-center rounded-xl border transition-colors',
                pathname === '/compte'
                  ? 'border-sky-500/50 bg-sky-500/20 text-sky-200'
                  : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:bg-slate-800',
              )}
            >
              <User className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </SpaceNavHeader>

      {/* ── Mega-menu Espace Pilote 3 colonnes (sans scroll) ── */}
      {mounted &&
        menuOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            id="pilot-navigation-menu"
            style={{ position: 'fixed', top: dropdownPos.top, left: dropdownPos.left, zIndex: 9999 }}
            className="w-[720px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-slate-700/70 bg-[#0c1322]/98 backdrop-blur-xl shadow-2xl p-2.5"
          >
            <div className="grid grid-cols-3 gap-2">
              {desktopColumns.map((col, colIdx) => (
                <div key={colIdx} className="space-y-2">
                  {col.map((section) => (
                    <div key={section.label} className="rounded-xl bg-slate-900/45 p-2">
                      <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500 select-none">
                        {section.label}
                      </p>
                      <div className="space-y-0.5">
                        {section.items.map((item) => {
                          const Icon = item.icon;
                          const isActive =
                            pathname === item.href || (item.href !== '/logbook' && pathname.startsWith(item.href));
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              onClick={() => setMenuOpen(false)}
                              className={cn(
                                'flex items-center gap-2 px-2 py-1 text-xs font-medium rounded-lg transition-colors',
                                isActive
                                  ? 'bg-sky-500/20 text-sky-200'
                                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white',
                              )}
                            >
                              <Icon className={cn('h-3.5 w-3.5 shrink-0', isActive ? 'text-sky-400' : 'text-slate-500')} />
                              <span className="truncate flex-1">{item.label}</span>
                              {item.badge > 0 && (
                                <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                                  {item.badge > 99 ? '99+' : item.badge}
                                </span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}

      {/* ── Drawer Mobile ── */}
      {mounted &&
        mobileOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 xl:hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pilot-mobile-title"
            id="pilot-mobile-navigation"
          >
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
            <div
              ref={mobilePanelRef}
              className="absolute inset-y-0 left-0 w-[85vw] max-w-sm bg-[#0b111d] border-r border-slate-800 shadow-2xl flex flex-col"
            >
              <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800">
                <span id="pilot-mobile-title" className="text-sm font-semibold text-slate-100">
                  Navigation pilote
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    mobileTriggerRef.current?.focus();
                  }}
                  aria-label="Fermer la navigation"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto py-2 space-y-1">
                {volsAConfirmerCount > 0 && (
                  <Link
                    href="/logbook/a-confirmer"
                    onClick={() => setMobileOpen(false)}
                    className="mx-3 mb-2 flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-300"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span className="flex-1">Vols à confirmer</span>
                    <span className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                      {volsAConfirmerCount > 99 ? '99+' : volsAConfirmerCount}
                    </span>
                  </Link>
                )}

                {allSections.map((section) => (
                  <div key={section.label}>
                    <MobileSectionLabel>{section.label}</MobileSectionLabel>
                    {section.items.map((item) => (
                      <MobileItem
                        key={item.href}
                        href={item.href}
                        icon={item.icon}
                        label={item.label}
                        badge={item.badge}
                        active={pathname === item.href || (item.href !== '/logbook' && pathname.startsWith(item.href))}
                        onClick={() => setMobileOpen(false)}
                      />
                    ))}
                  </div>
                ))}

                <MobileSectionLabel>Autres accès</MobileSectionLabel>
                <MobileItem
                  href="/instruction"
                  icon={GraduationCap}
                  label="Instruction"
                  active={pathname.startsWith('/instruction')}
                  onClick={() => setMobileOpen(false)}
                />
                <MobileItem
                  href="/carte-atc"
                  icon={Eye}
                  label="Carte œil du web (ODW)"
                  active={pathname === '/carte-atc'}
                  accent="emerald"
                  onClick={() => setMobileOpen(false)}
                />
                {isAdmin && (
                  <MobileItem
                    href="/admin"
                    icon={LayoutDashboard}
                    label="Administration"
                    badge={totalAdminBadge}
                    active={pathname.startsWith('/admin')}
                    accent="purple"
                    onClick={() => setMobileOpen(false)}
                  />
                )}
                {(isIfsa || isAdmin) && (
                  <MobileItem
                    href="/ifsa"
                    icon={Shield}
                    label="IFSA"
                    badge={signalementsNouveauxCount}
                    active={pathname.startsWith('/ifsa')}
                    accent="indigo"
                    onClick={() => setMobileOpen(false)}
                  />
                )}

                {isAdmin && (
                  <>
                    <MobileSectionLabel>Autres espaces</MobileSectionLabel>
                    <div className="mx-3 mb-1">
                      <AdminSpaceSelector triggerClassName="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium border border-purple-700/30 bg-purple-900/10 text-purple-300 hover:bg-purple-900/20 transition-colors" />
                    </div>
                  </>
                )}

                <MobileSectionLabel>Compte</MobileSectionLabel>
                <MobileItem
                  href="/compte"
                  icon={User}
                  label="Mon compte"
                  active={pathname === '/compte'}
                  onClick={() => setMobileOpen(false)}
                />
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void handleLogout();
                  }}
                  className="mx-3 flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors"
                  style={{ width: 'calc(100% - 1.5rem)' }}
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span className="flex-1 text-left">Déconnexion</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/* ── Helpers ── */

const ACCENT = {
  default: {
    inactive: 'text-slate-300 hover:bg-slate-800/70 hover:text-white',
    active: 'bg-sky-500/15 text-sky-200 ring-1 ring-inset ring-sky-500/35',
  },
  purple: {
    inactive: 'text-slate-300 hover:bg-purple-500/10 hover:text-purple-200',
    active: 'bg-purple-500/15 text-purple-200 ring-1 ring-inset ring-purple-500/35',
  },
  indigo: {
    inactive: 'text-slate-300 hover:bg-indigo-500/10 hover:text-indigo-200',
    active: 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/35',
  },
  emerald: {
    inactive: 'text-slate-300 hover:bg-emerald-500/10 hover:text-emerald-200',
    active: 'bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-500/35',
  },
} as const;

function NavItem({
  href,
  active,
  accent = 'default',
  title,
  children,
}: {
  href: string;
  active: boolean;
  accent?: keyof typeof ACCENT;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors shrink-0',
        active ? ACCENT[accent].active : ACCENT[accent].inactive,
      )}
    >
      {children}
    </Link>
  );
}

function MobileSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-4 pt-3.5 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
      {children}
    </div>
  );
}

function MobileItem({
  href,
  icon: Icon,
  label,
  badge = 0,
  active,
  accent = 'default',
  onClick,
}: {
  href: string;
  icon: typeof BookOpen;
  label: string;
  badge?: number;
  active: boolean;
  accent?: keyof typeof ACCENT;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn(
        'mx-3 flex items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium transition-colors',
        active ? ACCENT[accent].active : 'text-slate-300 hover:bg-slate-800/70 hover:text-white',
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      {badge > 0 && (
        <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </Link>
  );
}
