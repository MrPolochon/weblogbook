'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import type { InstructionProgram } from '@/lib/instruction-programs';
import { instructionProgressPercent, resolveInstructionTab } from '@/lib/instruction-workspace';
import {
  GraduationCap, BookOpen, Users, Award, Plane,
  Shield, Lock, ExternalLink, AlertTriangle, ArrowRight,
} from 'lucide-react';
import type {
  ExamRequestMine,
  ExamRequestAssigned,
  Eleve,
  TypeAvion,
  AvionTemp,
  AdminOpenDemande,
  ActiveInstructionSession,
  AdminStaffReassignPools,
  AdminExamTrainerConflicts,
} from './types';
import MonEspaceTab from './components/MonEspaceTab';

const FormationTab = dynamic(() => import('./components/FormationTab'));
const ExamensTab = dynamic(() => import('./components/ExamensTab'));
const AdminDemandesTab = dynamic(() => import('./components/AdminDemandesTab'));
const AdminReferentsTab = dynamic(() => import('./components/AdminReferentsTab'));

type TabId = 'espace' | 'formation' | 'examens' | 'admin';

export default function InstructionClient({
  initialTab = 'espace',
  loadError,
  viewerRole,
  viewerId: _viewerId,
  isManager: isManagerProp,
  canGrantTitreInstructionFlight,
  canGrantTitreInstructionAtc,
  titresCiblesPilotes,
  canViewExaminerInbox,
  isAtcTrainingInstructor,
  isPilotTrainingInstructor,
  programs,
  createFormationPrograms,
  examLicenceOptions,
  pilotTrainingLicenceOptions,
  atcTrainingLicenceOptions,
  pilotTrainingsMine,
  pilotTrainingsAssigned,
  atcTrainingsMine,
  atcTrainingsAssigned,
  myFormationActive,
  myFormationLicence,
  myInstructorIdentifiant,
  myProgression,
  examRequestsMine,
  examRequestsAssigned,
  adminOpenDemandes = [],
  adminStaffPools,
  adminExamTrainerConflicts,
  eleves,
  typesAvion,
  avionsTemp,
  elevesProgression,
  initialIndisponible,
  activeSession: activeSessionProp = null,
}: {
  initialTab?: TabId;
  loadError?: string;
  viewerRole: string;
  viewerId: string;
  isManager: boolean;
  canGrantTitreInstructionFlight: boolean;
  canGrantTitreInstructionAtc: boolean;
  titresCiblesPilotes: Array<{ id: string; identifiant: string }>;
  canViewExaminerInbox: boolean;
  isAtcTrainingInstructor: boolean;
  isPilotTrainingInstructor: boolean;
  programs: InstructionProgram[];
  createFormationPrograms: InstructionProgram[];
  examLicenceOptions: string[];
  pilotTrainingLicenceOptions: string[];
  atcTrainingLicenceOptions: string[];
  pilotTrainingsMine: Array<Record<string, string | null | undefined>>;
  pilotTrainingsAssigned: Array<Record<string, string | null | undefined>>;
  atcTrainingsMine: Array<Record<string, string | null | undefined>>;
  atcTrainingsAssigned: Array<Record<string, string | null | undefined>>;
  myFormationActive: boolean;
  myFormationLicence: string | null;
  myInstructorIdentifiant: string | null;
  myProgression: Array<{ licence_code: string; module_code: string; completed: boolean; note?: string | null }>;
  examRequestsMine: ExamRequestMine[];
  examRequestsAssigned: ExamRequestAssigned[];
  adminOpenDemandes?: AdminOpenDemande[];
  adminStaffPools?: AdminStaffReassignPools;
  adminExamTrainerConflicts?: AdminExamTrainerConflicts;
  eleves: Eleve[];
  typesAvion: TypeAvion[];
  avionsTemp: AvionTemp[];
  elevesProgression: Array<{ eleve_id: string; licence_code: string; module_code: string; completed: boolean; note?: string | null }>;
  initialIndisponible?: boolean;
  activeSession?: ActiveInstructionSession | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const isManager = isManagerProp;
  const isInstructeurOuExaminateur = isManager || canViewExaminerInbox;
  const isStaffAdmin = viewerRole === 'admin';

  const [indisponible, setIndisponible] = useState(initialIndisponible ?? false);
  const [togglingDispo, setTogglingDispo] = useState(false);

  const lockedTab = useMemo<TabId | null>(() => {
    if (!activeSessionProp) return null;
    return activeSessionProp.kind === 'exam' ? 'examens' : 'espace';
  }, [activeSessionProp]);

  const resolvedTab = resolveInstructionTab(
    initialTab,
    {
      isAdmin: isStaffAdmin,
      isManager,
      canViewExams: canViewExaminerInbox || canGrantTitreInstructionFlight || canGrantTitreInstructionAtc || isStaffAdmin,
    },
    activeSessionProp?.kind,
  );
  const [activeTab, setActiveTab] = useState<TabId>(resolvedTab);
  useEffect(() => {
    setActiveTab(resolvedTab);
  }, [resolvedTab]);

  const sessionLockLabel = useMemo(() => {
    if (!activeSessionProp) return null;
    const who = activeSessionProp.counterpart_identifiant || "l'élève";
    return activeSessionProp.kind === 'exam'
      ? `Examen ${activeSessionProp.licence_code} avec ${who}`
      : `Training vol ${activeSessionProp.licence_code} avec ${who}`;
  }, [activeSessionProp]);

  function trySetActiveTab(tabId: TabId) {
    if (activeSessionProp && tabId !== lockedTab && !(tabId === 'admin' && isStaffAdmin)) {
      toast.error(
        "Session en cours — terminez-la (clôturer le training ou rendre la décision d'examen) avant de changer d'onglet.",
      );
      return;
    }
    startTransition(() => router.push('/instruction?tab=' + tabId));
  }

  const instructionTitreOptions = useMemo(() => {
    const out: string[] = [];
    if (canGrantTitreInstructionFlight) out.push('FI', 'FE');
    if (canGrantTitreInstructionAtc) out.push('ATC FI', 'ATC FE');
    return out;
  }, [canGrantTitreInstructionFlight, canGrantTitreInstructionAtc]);

  const showExamensTab = canViewExaminerInbox || instructionTitreOptions.length > 0 || isStaffAdmin;

  const myProgram = useMemo(
    () => programs.find((p) => p.licenceCode === myFormationLicence) || null,
    [programs, myFormationLicence],
  );
  const myCompletedSet = useMemo(
    () =>
      new Set(
        myProgression
          .filter((p) => p.completed && p.licence_code === myFormationLicence)
          .map((p) => p.module_code),
      ),
    [myProgression, myFormationLicence],
  );
  const myProgressPercent = useMemo(
    () => instructionProgressPercent(myProgram, myCompletedSet),
    [myProgram, myCompletedSet],
  );
  const nextModuleTitle = useMemo(
    () => myProgram?.modules.find((m) => !myCompletedSet.has(m.code))?.title || null,
    [myProgram, myCompletedSet],
  );

  const pendingExamsCount = useMemo(
    () => examRequestsMine.filter((r) => r.statut !== 'termine' && r.statut !== 'refuse').length,
    [examRequestsMine],
  );
  const assignedExamsCount = useMemo(
    () => examRequestsAssigned.filter((r) => !['termine', 'refuse'].includes(r.statut)).length,
    [examRequestsAssigned],
  );
  const staleExamWarning = useMemo(
    () =>
      examRequestsMine.some(
        (r) => ['assigne', 'accepte'].includes(r.statut) && Date.now() - Date.parse(r.updated_at) > 7 * 86400000,
      ),
    [examRequestsMine],
  );

  async function toggleDisponibilite() {
    setTogglingDispo(true);
    try {
      const res = await fetch('/api/instruction/disponibilite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ indisponible: !indisponible }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        transferts?: number;
        elevesNonTransferes?: string[];
      };
      if (!res.ok) throw new Error(data.error || 'Erreur');
      setIndisponible(!indisponible);
      if (!indisponible && (data.transferts ?? 0) > 0) {
        toast.success(`Mode indisponible activé. ${data.transferts} élève(s) transféré(s).`);
      } else if (!indisponible && (data.elevesNonTransferes ?? []).length > 0) {
        toast.warning(`Mode indisponible activé. Aucun instructeur disponible pour : ${data.elevesNonTransferes!.join(', ')}.`);
      } else {
        toast.success(!indisponible ? 'Vous êtes maintenant indisponible.' : 'Vous êtes de nouveau disponible.');
      }
      startTransition(() => router.refresh());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setTogglingDispo(false);
    }
  }

  const tabs = [
    {
      id: 'espace' as TabId,
      label: 'Mon espace',
      icon: BookOpen,
      visible: true,
      count: pendingExamsCount,
      badgeTone: 'bg-amber-500/20 text-amber-300',
    },
    {
      id: 'formation' as TabId,
      label: 'Mes élèves',
      icon: Users,
      visible: isManager,
      count: eleves.length,
      badgeTone: 'bg-sky-500/20 text-sky-300',
    },
    {
      id: 'examens' as TabId,
      label: 'Examens & Titres',
      icon: Award,
      visible: showExamensTab,
      count: assignedExamsCount,
      badgeTone: 'bg-violet-500/20 text-violet-300',
    },
    {
      id: 'admin' as TabId,
      label: 'Administration',
      icon: Shield,
      visible: isStaffAdmin,
      count: adminOpenDemandes.length,
      badgeTone: 'bg-slate-600/40 text-slate-200',
    },
  ].filter((t) => t.visible);

  return (
    <div
      className={`space-y-5 animate-page-reveal mx-auto w-full min-w-0 ${
        activeTab === 'admin' ? 'max-w-full' : 'max-w-6xl'
      }`}
    >
      {loadError && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {loadError}
        </div>
      )}

      {/* En-tête compact et clair */}
      <header className="rounded-2xl border border-slate-800/80 bg-slate-900/80 p-4 sm:p-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-500/25 bg-sky-500/10">
              <GraduationCap className="h-6 w-6 text-sky-400" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-50 tracking-tight">Centre d&apos;Instruction</h1>
                <Link
                  href="/livret-progression"
                  className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-800/60 px-2.5 py-0.5 text-xs font-medium text-sky-300 hover:border-sky-500/40 hover:bg-slate-800 transition-colors"
                >
                  Livret de progression
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                Trainings pilote &amp; ATC, suivi de formation et demandes d&apos;examens.
              </p>
            </div>
          </div>

          {isInstructeurOuExaminateur && !activeSessionProp && (
            <button
              type="button"
              onClick={toggleDisponibilite}
              disabled={togglingDispo}
              title={
                indisponible
                  ? 'Cliquez pour redevenir disponible'
                  : 'En mode indisponible, vous ne recevez plus de nouvelles demandes et vos élèves actifs sont transférés.'
              }
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                indisponible
                  ? 'border-orange-500/40 bg-orange-500/15 text-orange-300 hover:bg-orange-500/25'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${indisponible ? 'bg-orange-400 animate-pulse' : 'bg-emerald-400'}`} />
              {togglingDispo ? 'Mise à jour…' : indisponible ? 'Indisponible · Reprendre' : 'Disponible'}
            </button>
          )}
        </div>

        {/* Navigation principale intégrée au header */}
        <nav
          aria-label="Parcours instruction"
          className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-3.5"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const lockedOut =
              Boolean(activeSessionProp) && tab.id !== lockedTab && !(tab.id === 'admin' && isStaffAdmin);

            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => trySetActiveTab(tab.id)}
                disabled={lockedOut}
                title={lockedOut ? "Terminez la session en cours avant de changer d'onglet." : undefined}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors ${
                  active
                    ? 'bg-sky-500/15 text-sky-200 border border-sky-500/35 shadow-sm'
                    : lockedOut
                      ? 'text-slate-600 cursor-not-allowed opacity-50 border border-transparent'
                      : 'text-slate-400 border border-transparent hover:bg-slate-800/70 hover:text-slate-100'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-sky-400' : ''}`} />
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${tab.badgeTone}`}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Verrou session en cours */}
      {activeSessionProp && sessionLockLabel && (
        <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3 flex items-start gap-3">
          <Lock className="h-4 w-4 text-violet-400 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm">
            <p className="font-semibold text-violet-200">Session en cours : {sessionLockLabel}</p>
            <p className="text-violet-300/90 mt-0.5">
              Clôturez le training ou rendez la décision d&apos;examen avant de changer d&apos;onglet.
              {isStaffAdmin ? " L'onglet Administration reste accessible." : ''}
            </p>
          </div>
        </div>
      )}

      {/* Bandeau résumé & accès rapides (uniquement sur Mon espace) */}
      {activeTab === 'espace' && (
        <section className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            {myFormationActive && myProgram ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2.5 py-0.5 font-semibold text-emerald-300">
                    Formation {myProgram.label} · {myProgressPercent}%
                  </span>
                  {myInstructorIdentifiant && (
                    <span className="text-slate-400">Référent : <strong className="text-slate-200">{myInstructorIdentifiant}</strong></span>
                  )}
                </div>
                <div className="h-1.5 w-full max-w-md rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${myProgressPercent}%` }} />
                </div>
                <p className="text-xs text-slate-300">
                  Prochaine étape :{' '}
                  <span className="font-medium text-sky-300">
                    {nextModuleTitle || 'Demander un examen avec votre référent'}
                  </span>
                </p>
              </>
            ) : (
              <p className="text-sm text-slate-300">
                Choisissez un <strong className="text-slate-100">training</strong> ou déposez une{' '}
                <strong className="text-slate-100">demande d&apos;examen</strong> ci-dessous.
              </p>
            )}

            {staleExamWarning && (
              <p className="inline-flex items-center gap-1.5 text-xs text-amber-300 pt-1">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Une demande attend depuis plus de 7 jours : contactez votre examinateur.
              </p>
            )}
          </div>

          {!activeSessionProp && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {[
                { href: '#training-pilote', label: 'Training pilote', icon: Plane },
                { href: '#training-atc', label: 'Training ATC', icon: Users },
                { href: '#demande-examen', label: 'Passer un examen', icon: Award },
              ].map(({ href, label, icon: Icon }) => (
                <a
                  key={href}
                  href={href}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-800/60 px-3 py-2 text-xs font-medium text-slate-200 hover:border-sky-500/40 hover:bg-slate-800 hover:text-white transition-colors"
                >
                  <Icon className="h-3.5 w-3.5 text-sky-400" />
                  <span>{label}</span>
                  <ArrowRight className="h-3 w-3 opacity-50" />
                </a>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Contenu de l'onglet actif */}
      {activeTab === 'espace' && (
        <MonEspaceTab
          examLicenceOptions={examLicenceOptions}
          pilotTrainingLicenceOptions={pilotTrainingLicenceOptions}
          atcTrainingLicenceOptions={atcTrainingLicenceOptions}
          myFormationActive={myFormationActive}
          myFormationLicence={myFormationLicence}
          myProgram={myProgram}
          myInstructorIdentifiant={myInstructorIdentifiant}
          myProgressPercent={myProgressPercent}
          myCompletedSet={myCompletedSet}
          examRequestsMine={examRequestsMine}
          pilotTrainingsMine={pilotTrainingsMine}
          isPilotTrainingInstructor={isPilotTrainingInstructor}
          pilotTrainingsAssigned={pilotTrainingsAssigned}
          atcTrainingsMine={atcTrainingsMine}
          isAtcTrainingInstructor={isAtcTrainingInstructor}
          atcTrainingsAssigned={atcTrainingsAssigned}
          typesAvion={typesAvion}
          avionsTemp={avionsTemp}
          sessionLock={activeSessionProp?.kind === 'pilot_training' ? activeSessionProp : null}
        />
      )}

      {activeTab === 'formation' && isManager && (
        <FormationTab
          formationProgramsForCreate={createFormationPrograms}
          programs={programs}
          isManager={isManager}
          eleves={eleves}
          elevesProgression={elevesProgression}
        />
      )}

      {activeTab === 'examens' && (
        <ExamensTab
          instructionTitreOptions={instructionTitreOptions}
          titresCiblesPilotes={titresCiblesPilotes}
          viewerRole={viewerRole}
          canViewExaminerInbox={canViewExaminerInbox}
          examRequestsAssigned={examRequestsAssigned}
          typesAvion={typesAvion}
          avionsTemp={avionsTemp}
          sessionLock={activeSessionProp?.kind === 'exam' ? activeSessionProp : null}
        />
      )}

      {activeTab === 'admin' && isStaffAdmin && (
        <div className="space-y-6 min-w-0 w-full">
          <AdminDemandesTab
            adminOpenDemandes={adminOpenDemandes}
            adminStaffPools={adminStaffPools}
            adminExamTrainerConflicts={adminExamTrainerConflicts}
          />
          <AdminReferentsTab />
        </div>
      )}
    </div>
  );
}
