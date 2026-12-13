'use client';

import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
  Radio, LayoutDashboard, LogOut, FileText, User, ScrollText, Mail,
  Moon, Sun, ChevronDown, Flame, Landmark, Radar, BookOpen, Plus,
  CalendarDays, Grid2X2, X, ArrowLeft,
} from 'lucide-react';
import SpaceNavHeader, { SpaceSearch, SPACE_NAV_BUTTON } from '@/components/SpaceNavHeader';
import AtcPhonebookButton from '@/components/AtcPhonebookButton';
import AtcTelephone from '@/components/AtcTelephone';
import StationComBox from '@/components/StationComBox';
import AtcAtisButton from '@/components/AtcAtisButton';
import AtcCpdlcPanel from '@/components/cpdlc/AtcCpdlcPanel';

import { createClient } from '@/lib/supabase/client';
import { useAtcTheme } from '@/contexts/AtcThemeContext';
import { atcNavIdle, atcNavOpen, formatElapsedClock } from '@/lib/atc-ui';
import { atcStationLabel } from '@/lib/atc-positions';
import { cn } from '@/lib/utils';

function SessionClock({ startedAt, dark }: { startedAt: string; dark: boolean }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span className={cn('flex items-center gap-1.5 font-mono text-[10px] tabular-nums', dark ? 'text-slate-400' : 'text-slate-500')}>
      <span title="Durée de la prise de service">{now ? formatElapsedClock(startedAt, now) : '--:--'}</span>
      <span className="hidden opacity-40 sm:inline">•</span>
      <span className="hidden sm:inline" title="Heure UTC">
        {now ? `${now.toISOString().slice(11, 19)}Z` : '--:--:--Z'}
      </span>
    </span>
  );
}

export default function AtcNavBar({
  isAdmin,
  enService,
  gradeNom,
  sessionInfo,
  messagesNonLusCount = 0,
  userId,
}: {
  isAdmin: boolean;
  enService: boolean;
  gradeNom?: string | null;
  sessionInfo?: { aeroport: string; position: string; started_at: string } | null;
  messagesNonLusCount?: number;
  userId?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const { theme, toggleTheme } = useAtcTheme();
  const dark = theme === 'dark';

  const [menu, setMenu] = useState<'tools' | 'account' | null>(null);
  const [anchor, setAnchor] = useState({ top: 0, right: 8 });
  const toolsTrigger = useRef<HTMLButtonElement>(null);
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const currentTrigger = menu === 'tools' ? toolsTrigger : accountTrigger;

  const active = atcNavOpen(dark);
  const idle = atcNavIdle(dark);
  const isConsole = pathname === '/atc';
  const isActive = (href: string) => (href === '/atc' ? pathname === href : pathname.startsWith(href));

  const opsTools = [
    { href: '/atc/creer-plan', label: 'Créer un plan', icon: Plus },
    { href: '/atc/notams', label: 'NOTAM', icon: ScrollText },
    { href: '/atc/documents', label: 'Documents', icon: FileText },
    ...(isAdmin ? [{ href: '/atc/radar', label: 'Radar', icon: Radar }] : []),
  ];

  const networkTools = [
    { href: '/atc/calendrier', label: 'Calendrier', icon: CalendarDays },
    { href: '/atc/messagerie', label: 'Messagerie', icon: Mail, badge: messagesNonLusCount },
    { href: '/atc/felitz-bank', label: 'Felitz Bank', icon: Landmark },
    ...(isAdmin ? [{ href: '/atc/admin', label: 'Admin ATC', icon: LayoutDashboard }] : []),
  ];

  const allTools = [...opsTools, ...networkTools];

  const tileClass = (selected: boolean) =>
    cn(
      'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors',
      selected
        ? active
        : dark
          ? 'border-slate-800/80 bg-slate-900/50 text-slate-300 hover:border-slate-700 hover:bg-slate-800/80 hover:text-white'
          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-950',
    );

  const accountItemClass = cn(
    'flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors',
    dark ? 'text-slate-300 hover:bg-slate-800 hover:text-white' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950',
  );

  useEffect(() => {
    setMenu(null);
  }, [pathname]);

  useEffect(() => {
    if (!menu) return;
    const trigger = currentTrigger.current;
    const reposition = () => {
      const rect = trigger?.getBoundingClientRect();
      if (rect) setAnchor({ top: rect.bottom + 8, right: Math.max(8, window.innerWidth - rect.right) });
    };
    reposition();
    const focusFrame = window.requestAnimationFrame(() =>
      popover.current?.querySelector<HTMLElement>('a, button')?.focus(),
    );
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !popover.current?.contains(target) &&
        !toolsTrigger.current?.contains(target) &&
        !accountTrigger.current?.contains(target)
      ) {
        setMenu(null);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenu(null);
        trigger?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [menu, currentTrigger]);

  async function logout() {
    await createClient().auth.signOut();
    router.push('/login');
    startTransition(() => router.refresh());
  }

  const dropdown =
    menu && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popover}
            id={`atc-${menu}`}
            style={{ top: anchor.top, right: anchor.right, maxHeight: `calc(100dvh - ${anchor.top + 12}px)` }}
            className={cn(
              'fixed z-[100] max-w-[calc(100vw-16px)] overflow-y-auto rounded-2xl border p-3 shadow-2xl backdrop-blur-md',
              menu === 'tools' ? 'w-[340px]' : 'w-72',
              dark ? 'border-slate-700/80 bg-[#0a111f]/95' : 'border-slate-200 bg-white/95',
            )}
          >
            <div className="mb-2.5 flex items-center justify-between px-1">
              <span className={cn('text-[10px] font-bold uppercase tracking-[0.18em]', dark ? 'text-slate-400' : 'text-slate-500')}>
                {menu === 'tools' ? 'Navigation & Outils ATC' : 'Compte & Espaces'}
              </span>
              <button
                type="button"
                className={cn('rounded-lg p-1', idle)}
                aria-label="Fermer le menu"
                onClick={() => {
                  setMenu(null);
                  currentTrigger.current?.focus();
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {menu === 'tools' ? (
              <nav aria-label="Outils et pages ATC" className="space-y-3">
                {!isConsole && (
                  <Link
                    href="/atc"
                    onClick={() => setMenu(null)}
                    className={cn(
                      'flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition-colors',
                      dark
                        ? 'border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                        : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Retour à la console ATC
                    </span>
                    <Radio className="h-3.5 w-3.5 opacity-70" />
                  </Link>
                )}

                <div>
                  <p className={cn('mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider', dark ? 'text-slate-500' : 'text-slate-400')}>
                    Opérations
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {opsTools.map(tool => (
                      <Link
                        key={tool.href}
                        href={tool.href}
                        className={tileClass(isActive(tool.href))}
                        aria-current={isActive(tool.href) ? 'page' : undefined}
                        onClick={() => setMenu(null)}
                      >
                        <tool.icon className="h-4 w-4 shrink-0 opacity-80" />
                        <span className="truncate">{tool.label}</span>
                      </Link>
                    ))}
                  </div>
                </div>

                <div>
                  <p className={cn('mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider', dark ? 'text-slate-500' : 'text-slate-400')}>
                    Réseau & Gestion
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {networkTools.map(tool => (
                      <Link
                        key={tool.href}
                        href={tool.href}
                        className={tileClass(isActive(tool.href))}
                        aria-current={isActive(tool.href) ? 'page' : undefined}
                        onClick={() => setMenu(null)}
                      >
                        <tool.icon className="h-4 w-4 shrink-0 opacity-80" />
                        <span className="truncate">{tool.label}</span>
                        {Boolean(tool.badge) && (
                          <span className="ml-auto rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                            {tool.badge! > 99 ? '99+' : tool.badge}
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>
                </div>
              </nav>
            ) : (
              <div className="space-y-2">
                {gradeNom && (
                  <div className={cn('rounded-xl border px-3 py-2 text-xs font-semibold', dark ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300' : 'border-emerald-200 bg-emerald-50 text-emerald-800')}>
                    {gradeNom}
                  </div>
                )}

                <div className="space-y-0.5">
                  <button type="button" className={accountItemClass} onClick={toggleTheme}>
                    {dark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-slate-600" />}
                    <span>{dark ? 'Passer en mode jour' : 'Passer en mode nuit'}</span>
                  </button>
                  <Link href="/atc/compte" className={accountItemClass} onClick={() => setMenu(null)}>
                    <User className="h-4 w-4 opacity-80" />
                    <span>Mon compte</span>
                  </Link>
                  <Link href="/carte-atc" className={accountItemClass} onClick={() => setMenu(null)}>
                    <BookOpen className="h-4 w-4 opacity-80" />
                    <span>ODW · Carte ATC</span>
                  </Link>
                </div>

                {isAdmin && (
                  <div className="border-t border-slate-500/20 pt-2">
                    <p className={cn('mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider', dark ? 'text-slate-500' : 'text-slate-400')}>
                      Autres espaces
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Link href="/admin" className={tileClass(false)} onClick={() => setMenu(null)}>
                        <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Admin</span>
                      </Link>
                      <Link href="/ground" className={tileClass(false)} onClick={() => setMenu(null)}>
                        <Grid2X2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Ground</span>
                      </Link>
                      <Link href="/siavi" className={tileClass(false)} onClick={() => setMenu(null)}>
                        <Flame className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">SIAVI</span>
                      </Link>
                      <Link href="/logbook" className={tileClass(false)} onClick={() => setMenu(null)}>
                        <BookOpen className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">Pilotes</span>
                      </Link>
                    </div>
                  </div>
                )}

                {!enService && (
                  <div className="border-t border-slate-500/20 pt-2">
                    <button
                      type="button"
                      className={cn(accountItemClass, dark ? 'text-red-400 hover:bg-red-500/10 hover:text-red-300' : 'text-red-600 hover:bg-red-50')}
                      onClick={() => void logout()}
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Déconnexion</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>,
          document.body,
        )
      : null;

  return (
    <SpaceNavHeader
      className={cn(
        'atc-header border-b backdrop-blur-md',
        dark ? 'border-slate-800/90 bg-[#070c15]/95' : 'border-slate-200 bg-white/95',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 lg:flex-nowrap lg:px-4">
        {/* Zone 1 : Poste actif & retour Console */}
        <Link
          href="/atc"
          aria-label="Console ATC"
          aria-current={isConsole ? 'page' : undefined}
          className={cn(
            'group flex min-w-0 items-center gap-2.5 rounded-xl border px-2.5 py-1.5 transition-colors',
            isConsole
              ? dark
                ? 'border-sky-500/35 bg-sky-500/10'
                : 'border-sky-300 bg-sky-50'
              : dark
                ? 'border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-800/80'
                : 'border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100',
          )}
        >
          <span
            className={cn(
              'relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
              enService
                ? dark
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-emerald-100 text-emerald-700'
                : dark
                  ? 'bg-slate-800 text-slate-400'
                  : 'bg-slate-200 text-slate-600',
            )}
          >
            {!isConsole ? <ArrowLeft className="h-3.5 w-3.5" /> : <Radio className="h-3.5 w-3.5" />}
            {enService && (
              <span className="absolute -right-0.5 -top-0.5 flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
            )}
          </span>
          <div className="min-w-0 leading-tight">
            <p className={cn('truncate text-xs font-bold tracking-tight', dark ? 'text-slate-100' : 'text-slate-900')}>
              {sessionInfo
                ? atcStationLabel(sessionInfo.aeroport, sessionInfo.position, `${sessionInfo.aeroport} ${sessionInfo.position}`)
                : 'ESPACE ATC'}
            </p>
            {sessionInfo ? (
              <SessionClock startedAt={sessionInfo.started_at} dark={dark} />
            ) : (
              <p className={cn('text-[10px] font-medium', dark ? 'text-slate-500' : 'text-slate-500')}>Hors service</p>
            )}
          </div>
        </Link>

        {/* Zone 2 : Deck Communications (Air-Sol | Sol-Sol) */}
        <nav
          aria-label="Communications ATC"
          className={cn(
            'order-3 flex w-full flex-wrap items-center gap-1 rounded-xl border p-1 lg:order-2 lg:w-auto',
            dark ? 'border-slate-800/80 bg-slate-900/50' : 'border-slate-200 bg-slate-50/90',
          )}
        >
          {enService && sessionInfo ? (
            <>
              <div className="flex flex-wrap items-center gap-1">
                <StationComBox aeroport={sessionInfo.aeroport} position={sessionInfo.position} isDark={dark} />
                <AtcCpdlcPanel />
                {userId && <AtcAtisButton aeroport={sessionInfo.aeroport} position={sessionInfo.position} userId={userId} />}
              </div>
              <span className={cn('mx-1 hidden h-5 w-px sm:inline-block', dark ? 'bg-slate-700/80' : 'bg-slate-300')} aria-hidden="true" />
              <div className="flex items-center gap-1">
                <AtcTelephone aeroport={sessionInfo.aeroport} position={sessionInfo.position} />
                <AtcPhonebookButton isDark={dark} />
              </div>
            </>
          ) : (
            <Link href="/atc" className={cn(SPACE_NAV_BUTTON, active, 'w-full justify-center lg:w-auto')}>
              Console · Prendre mon service
            </Link>
          )}
        </nav>

        {/* Zone 3 : Accès rapide Messagerie, Outils & Compte */}
        <div className="atc-nav-actions order-2 flex items-center gap-1.5 lg:order-3">
          <SpaceSearch pathname={pathname} items={[
            { href: '/atc', label: 'Console ATC' },
            { href: '/atc/reservations', label: 'Réserver une position' },
            ...allTools,
            { href: '/carte-atc', label: 'Carte ATC' },
            { href: '/atc/compte', label: 'Compte' },
          ]} />
          <Link
            href="/atc/messagerie"
            aria-label="Messagerie ATC"
            title="Messagerie"
            className={cn(SPACE_NAV_BUTTON, 'relative', isActive('/atc/messagerie') ? active : idle)}
          >
            <Mail className="h-4 w-4" />
            {messagesNonLusCount > 0 && (
              <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-4 text-white">
                {messagesNonLusCount > 99 ? '99+' : messagesNonLusCount}
              </span>
            )}
          </Link>

          <button
            ref={toolsTrigger}
            type="button"
            aria-label="Outils et pages ATC"
            aria-expanded={menu === 'tools'}
            aria-controls="atc-tools"
            onClick={() => setMenu(value => (value === 'tools' ? null : 'tools'))}
            className={cn(SPACE_NAV_BUTTON, menu === 'tools' || allTools.some(t => isActive(t.href)) ? active : idle)}
          >
            <Grid2X2 className="h-4 w-4" />
            <span className="hidden sm:inline">Outils</span>
            <ChevronDown className={cn('h-3 w-3 transition-transform', menu === 'tools' && 'rotate-180')} />
          </button>

          <button
            ref={accountTrigger}
            type="button"
            aria-label="Options du compte ATC"
            aria-expanded={menu === 'account'}
            aria-controls="atc-account"
            onClick={() => setMenu(value => (value === 'account' ? null : 'account'))}
            className={cn(SPACE_NAV_BUTTON, menu === 'account' ? active : idle)}
          >
            <User className="h-4 w-4" />
            <ChevronDown className={cn('h-3 w-3 transition-transform', menu === 'account' && 'rotate-180')} />
          </button>
        </div>
      </div>
      {dropdown}
    </SpaceNavHeader>
  );
}
