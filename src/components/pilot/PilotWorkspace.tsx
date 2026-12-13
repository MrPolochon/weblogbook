'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft, BookOpen, Compass, Landmark, Plane, PlaneTakeoff, Route } from 'lucide-react';
import { activePilotSection, isPilotWorkspacePath, PILOT_SECTIONS } from '@/lib/pilot-navigation';

const sections = {
  admin: 'Administration',
  ifsa: 'IFSA',
  instruction: 'Centre d’instruction',
  militaire: 'Espace militaire',
  reparation: 'Réparation',
  'ma-compagnie': 'Ma compagnie',
  alliance: 'Alliance',
};
const icons = {
  '/pilote': Compass,
  '/logbook/plans-vol': Route,
  '/logbook': BookOpen,
  '/inventaire': Plane,
  '/felitz-bank': Landmark,
};

export default function PilotWorkspace({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const root = pathname.split('/')[1];
  const section = Object.hasOwn(sections, root) ? sections[root as keyof typeof sections] : null;
  if (section) return (
    <div className="workspace-section" data-section={root}>
      {pathname !== '/' + root && (
        <nav aria-label="Retour à la rubrique" className="workspace-return">
          <Link href={'/' + root}><ArrowLeft size={15} aria-hidden />{section}</Link>
        </nav>
      )}
      {children}
    </div>
  );
  if (!isPilotWorkspacePath(pathname)) return children;
  const active = activePilotSection(pathname);

  return (
    <div className="pilot-workspace" data-section="pilote">
      <div className="pilot-workspace-toolbar">
        <nav aria-label="Rubriques de l’espace pilote">
          {PILOT_SECTIONS.map(item => {
            const Icon = icons[item.href];
            return (
              <Link key={item.href} href={item.href} aria-current={active === item.href ? 'page' : undefined}
                title={item.description} aria-label={item.label}>
                <Icon size={18} aria-hidden />
                <span>{item.href === '/pilote' ? 'Préparation' : item.label}</span>
              </Link>
            );
          })}
        </nav>
        {pathname !== '/logbook/depot-plan-vol' && (
          <Link href="/logbook/depot-plan-vol" className="workspace-action">
            <PlaneTakeoff size={18} aria-hidden /> Préparer un vol
          </Link>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
