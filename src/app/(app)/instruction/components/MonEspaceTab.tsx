'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { InstructionProgram } from '@/lib/instruction-programs';
import {
  Check, ClipboardList, FileCheck2, PlaneTakeoff, Radio, BookOpen, PlusCircle, UserCheck,
} from 'lucide-react';
import type { ExamRequestMine, TypeAvion, AvionTemp, ActiveInstructionSession } from '../types';
import { StatusBadge } from '@/components/StatusBadge';
import type { StatusBadgeConfig } from '@/components/StatusBadge';
import FictiveAircraftPanel from './FictiveAircraftPanel';
import DemandeRaisonButton from './DemandeRaisonButton';
import { formatLicenceOptionLabel } from '@/lib/licence-types';

const EXAM_MINE_STATUT_MAP: Record<string, StatusBadgeConfig> = {
  assigne: { label: 'En attente de confirmation', className: 'bg-amber-500/15 text-amber-300 border border-amber-500/25' },
  accepte: { label: 'Accepté — En attente', className: 'bg-sky-500/15 text-sky-300 border border-sky-500/25' },
  en_cours: { label: 'Session en cours', className: 'bg-violet-500/15 text-violet-300 border border-violet-500/25' },
  termine_reussi: { label: 'Réussi ✓', className: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25' },
  termine_echoue: { label: 'Échoué', className: 'bg-red-500/15 text-red-300 border border-red-500/25' },
  termine_unknown: { label: 'Terminé', className: 'bg-slate-700/60 text-slate-400' },
  refuse: { label: 'Refusé', className: 'bg-red-500/15 text-red-300 border border-red-500/25' },
};

const PILOT_TRAINING_STATUT_MAP: Record<string, StatusBadgeConfig> = {
  assigne: { label: 'En attente', className: 'bg-amber-500/15 text-amber-300 border border-amber-500/25' },
  accepte: { label: 'Accepté — prêt à démarrer', className: 'bg-sky-500/15 text-sky-300 border border-sky-500/25' },
  en_cours: { label: 'Session en cours', className: 'bg-violet-500/15 text-violet-300 border border-violet-500/25' },
};

type RequestKind = 'exam' | 'pilot' | 'atc';

interface MonEspaceTabProps {
  examLicenceOptions: string[];
  pilotTrainingLicenceOptions: string[];
  atcTrainingLicenceOptions: string[];
  myFormationActive: boolean;
  myFormationLicence: string | null;
  myProgram: InstructionProgram | null;
  myInstructorIdentifiant: string | null;
  myProgressPercent: number;
  myCompletedSet: Set<string>;
  examRequestsMine: ExamRequestMine[];
  pilotTrainingsMine: Array<Record<string, string | null | undefined>>;
  isPilotTrainingInstructor: boolean;
  pilotTrainingsAssigned: Array<Record<string, string | null | undefined>>;
  atcTrainingsMine: Array<Record<string, string | null | undefined>>;
  isAtcTrainingInstructor: boolean;
  atcTrainingsAssigned: Array<Record<string, string | null | undefined>>;
  typesAvion: TypeAvion[];
  avionsTemp: AvionTemp[];
  sessionLock?: ActiveInstructionSession | null;
}

export default function MonEspaceTab({
  examLicenceOptions,
  pilotTrainingLicenceOptions,
  atcTrainingLicenceOptions,
  myFormationActive,
  myFormationLicence,
  myProgram,
  myInstructorIdentifiant,
  myProgressPercent,
  myCompletedSet,
  examRequestsMine,
  pilotTrainingsMine,
  isPilotTrainingInstructor,
  pilotTrainingsAssigned,
  atcTrainingsMine,
  isAtcTrainingInstructor,
  atcTrainingsAssigned,
  typesAvion,
  avionsTemp,
  sessionLock = null,
}: MonEspaceTabProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [loading, setLoading] = useState(false);
  const [requestKind, setRequestKind] = useState<RequestKind>('exam');
  const lockedSessionRef = useRef<HTMLLIElement | null>(null);
  const isLocked = sessionLock?.kind === 'pilot_training';

  useEffect(() => {
    if (isLocked && lockedSessionRef.current) {
      lockedSessionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [isLocked, sessionLock?.id]);

  // Synchronise les ancres du bandeau (#training-pilote, #training-atc, #demande-examen)
  useEffect(() => {
    const syncHash = () => {
      const h = window.location.hash;
      if (h === '#training-pilote') setRequestKind('pilot');
      else if (h === '#training-atc') setRequestKind('atc');
      else if (h === '#demande-examen') setRequestKind('exam');
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  const [examLicence, setExamLicence] = useState(myFormationLicence || examLicenceOptions[0] || 'CAL-ATC');
  const [examMessage, setExamMessage] = useState('');
  const [pilotTrainingLicence, setPilotTrainingLicence] = useState(pilotTrainingLicenceOptions[0] || 'COM 1');
  const [atcTrainingLicence, setAtcTrainingLicence] = useState(atcTrainingLicenceOptions[0] || 'LATC');
  const [pilotTrainingMessage, setPilotTrainingMessage] = useState('');
  const [atcTrainingMessage, setAtcTrainingMessage] = useState('');

  async function run(action: () => Promise<void>) {
    setLoading(true);
    try {
      await action();
      startTransition(() => router.refresh());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setLoading(false);
    }
  }

  async function createExamRequest(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      const res = await fetch('/api/instruction/exam-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licence_code: examLicence, message: examMessage.trim() || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur demande examen');
      setExamMessage('');
      toast.success("Demande d'examen envoyée.");
    });
  }

  async function cancelMyExamRequest(id: string) {
    if (!confirm("Annuler cette demande d'examen ?")) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/exam-requests/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur annulation');
      toast.success("Demande d'examen annulée.");
    });
  }

  async function requestPilotTraining(ev: React.FormEvent) {
    ev.preventDefault();
    await run(async () => {
      const res = await fetch('/api/instruction/pilot-trainings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licence_code: pilotTrainingLicence,
          message: pilotTrainingMessage.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur demande training');
      setPilotTrainingMessage('');
      toast.success('Demande envoyée. Convenez de la date en message privé avec votre instructeur.');
    });
  }

  async function annulePilotTraining(id: string) {
    await run(async () => {
      const res = await fetch(`/api/instruction/pilot-trainings/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur annulation');
      toast.success('Demande annulée.');
    });
  }

  async function acceptPilotTraining(id: string) {
    await run(async () => {
      const res = await fetch(`/api/instruction/pilot-trainings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statut: 'accepte' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur acceptation');
      toast.success('Session de training acceptée.');
    });
  }

  async function startPilotTraining(id: string) {
    await run(async () => {
      const res = await fetch(`/api/instruction/pilot-trainings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statut: 'en_cours' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur démarrage session');
      toast.success("Session démarrée — l'avion fictif est visible pour l'élève.");
    });
  }

  async function terminePilotTraining(id: string) {
    if (!confirm('Marquer la session de training comme terminée ? Cette fiche sera effacée.')) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/pilot-trainings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'termine' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur');
      toast.success('Session clôturée.');
    });
  }

  async function requestAtcTraining(ev: React.FormEvent) {
    ev.preventDefault();
    await run(async () => {
      const res = await fetch('/api/instruction/atc-trainings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licence_code: atcTrainingLicence,
          message: atcTrainingMessage.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur demande training');
      setAtcTrainingMessage('');
      toast.success('Demande envoyée. Un instructeur ATC FI est assigné — convenez de la date en message privé.');
    });
  }

  async function annuleAtcTraining(id: string) {
    await run(async () => {
      const res = await fetch(`/api/instruction/atc-trainings/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur annulation');
      toast.success('Demande annulée.');
    });
  }

  async function termineAtcTraining(id: string) {
    if (!confirm('Marquer la session de training comme terminée ? Cette fiche sera effacée.')) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/atc-trainings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'termine' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur');
      toast.success('Session clôturée.');
    });
  }

  const hasInstructorTasks =
    (isPilotTrainingInstructor && pilotTrainingsAssigned.length > 0) ||
    (!isLocked && isAtcTrainingInstructor && atcTrainingsAssigned.length > 0);

  return (
    <div className="space-y-5">
      {/* 1. PRIORITAIRE : Sessions à assurer (côté instructeur) */}
      {hasInstructorTasks && (
        <section
          className={`rounded-2xl border p-5 space-y-4 ${
            isLocked
              ? 'border-violet-500/50 bg-violet-500/10 ring-2 ring-violet-500/20'
              : 'border-emerald-500/30 bg-slate-900/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-500/15">
              <UserCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                {isLocked ? 'Session de training à clôturer' : 'Sessions de training à assurer'}
              </h2>
              <p className="text-xs text-slate-400">
                {isLocked
                  ? "Clôturez cette session avec « Session terminée » pour retrouver l'accès aux autres sections."
                  : 'Demandes qui vous sont assignées en tant qu’instructeur.'}
              </p>
            </div>
          </div>

          {isPilotTrainingInstructor && pilotTrainingsAssigned.length > 0 && (
            <ul className="space-y-2.5">
              {pilotTrainingsAssigned
                .filter((t) => !isLocked || String(t.id) === sessionLock?.id)
                .map((t) => {
                  const statut = String(t.statut || 'assigne');
                  const requesterName = t.requester_identifiant || '—';
                  const isFocused = isLocked && String(t.id) === sessionLock?.id;
                  return (
                    <li
                      key={String(t.id)}
                      ref={isFocused ? lockedSessionRef : undefined}
                      id={isFocused ? `instruction-session-${sessionLock?.id}` : undefined}
                      className={`rounded-xl border p-4 space-y-3 ${
                        isFocused
                          ? 'border-violet-500/50 bg-violet-500/10'
                          : 'border-slate-800 bg-slate-950/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-teal-500/15 px-2 py-0.5 text-xs font-semibold text-teal-300">
                              Vol · {t.licence_code || '—'}
                            </span>
                            <span className="text-sm font-semibold text-slate-100">{requesterName}</span>
                            <StatusBadge status={statut} map={PILOT_TRAINING_STATUT_MAP} />
                          </div>
                          {t.message ? (
                            <DemandeRaisonButton message={String(t.message)} auteur={String(requesterName)} />
                          ) : null}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {statut === 'assigne' && (
                            <button type="button" className="btn-primary text-xs py-1.5" onClick={() => acceptPilotTraining(String(t.id))} disabled={loading}>
                              Accepter
                            </button>
                          )}
                          {statut === 'accepte' && (
                            <button type="button" className="rounded-xl bg-violet-600 hover:bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors" onClick={() => startPilotTraining(String(t.id))} disabled={loading}>
                              Démarrer la session
                            </button>
                          )}
                          {statut === 'en_cours' && (
                            <button type="button" className="btn-primary text-xs py-1.5" onClick={() => terminePilotTraining(String(t.id))} disabled={loading}>
                              Session terminée
                            </button>
                          )}
                        </div>
                      </div>

                      {['assigne', 'accepte', 'en_cours'].includes(statut) && (
                        <FictiveAircraftPanel
                          sessionKind="pilot_training"
                          sessionId={String(t.id)}
                          sessionLabel={`${t.licence_code || '—'} — ${requesterName}`}
                          sessionStatut={statut}
                          typesAvion={typesAvion}
                          avions={avionsTemp.filter(
                            (a) => a.instruction_session_kind === 'pilot_training' && a.instruction_session_id === String(t.id),
                          )}
                          disabled={loading}
                        />
                      )}
                    </li>
                  );
                })}
            </ul>
          )}

          {!isLocked && isAtcTrainingInstructor && atcTrainingsAssigned.length > 0 && (
            <ul className="space-y-2">
              {atcTrainingsAssigned.map((t) => (
                <li key={String(t.id)} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-xs font-semibold text-indigo-300">
                        ATC · {t.licence_code || '—'}
                      </span>
                      <span className="text-sm font-semibold text-slate-100">{t.requester_identifiant || '—'}</span>
                    </div>
                    {t.message ? (
                      <DemandeRaisonButton message={String(t.message)} auteur={String(t.requester_identifiant || '—')} />
                    ) : null}
                  </div>
                  <button type="button" className="btn-primary text-xs py-1.5" onClick={() => termineAtcTraining(String(t.id))} disabled={loading}>
                    Session terminée
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 2. NOUVELLE DEMANDE (Bloc unifié à 3 onglets) */}
      {!isLocked && (
        <section
          id={requestKind === 'exam' ? 'demande-examen' : requestKind === 'pilot' ? 'training-pilote' : 'training-atc'}
          className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 space-y-4 scroll-mt-24"
        >
          {/* Ancres invisibles pour que les 3 liens du bandeau fonctionnent toujours */}
          <span id="demande-examen" className="sr-only" />
          <span id="training-pilote" className="sr-only" />
          <span id="training-atc" className="sr-only" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-sky-500/15">
                <PlusCircle className="h-4 w-4 text-sky-400" />
              </div>
              <h2 className="text-base font-semibold text-slate-100">Faire une demande</h2>
            </div>

            <div className="flex flex-wrap gap-1 rounded-xl bg-slate-950/70 p-1 border border-slate-800">
              {([
                { id: 'exam' as RequestKind, label: 'Examen', icon: ClipboardList, activeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
                { id: 'pilot' as RequestKind, label: 'Training pilote', icon: PlaneTakeoff, activeClass: 'bg-teal-500/20 text-teal-300 border-teal-500/30' },
                { id: 'atc' as RequestKind, label: 'Training ATC', icon: Radio, activeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' },
              ]).map(({ id, label, icon: Icon, activeClass }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRequestKind(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    requestKind === id ? activeClass : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {requestKind === 'exam' && (
            <form onSubmit={createExamRequest} className="space-y-3">
              <p className="text-xs text-slate-400">
                Aucun training préalable n&apos;est requis. Un instructeur qui vous a déjà formé sur cette licence ne pourra pas être votre examinateur.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select aria-label="Licence à évaluer" className="input" value={examLicence} onChange={(e) => setExamLicence(e.target.value)} required>
                  {examLicenceOptions.map((licence) => (
                    <option key={licence} value={licence}>{formatLicenceOptionLabel(licence)}</option>
                  ))}
                </select>
                <input
                  className="input md:col-span-2"
                  aria-label="Message pour l’examinateur (facultatif)"
                  value={examMessage}
                  onChange={(e) => setExamMessage(e.target.value)}
                  placeholder="Message pour l'examinateur (optionnel)…"
                />
              </div>
              <button className="btn-primary text-xs py-2" type="submit" disabled={loading}>
                Envoyer la demande d&apos;examen
              </button>
            </form>
          )}

          {requestKind === 'pilot' && (
            <form onSubmit={requestPilotTraining} className="space-y-3">
              <p className="text-xs text-slate-400">
                Un <strong className="text-slate-200">FI</strong> est assigné en priorité (ou un <strong className="text-slate-200">FE</strong> si les FI sont très chargés).
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select className="input" aria-label="Licence du training pilote" value={pilotTrainingLicence} onChange={(e) => setPilotTrainingLicence(e.target.value)} required>
                  {pilotTrainingLicenceOptions.map((code) => (
                    <option key={code} value={code}>{formatLicenceOptionLabel(code)}</option>
                  ))}
                </select>
                <input
                  className="input md:col-span-2"
                  aria-label="Message pour le training pilote (facultatif)"
                  value={pilotTrainingMessage}
                  onChange={(e) => setPilotTrainingMessage(e.target.value)}
                  placeholder="Disponibilités ou message pour l'instructeur (optionnel)…"
                />
              </div>
              <button className="btn-primary text-xs py-2" type="submit" disabled={loading}>
                Demander un training pilote
              </button>
            </form>
          )}

          {requestKind === 'atc' && (
            <form onSubmit={requestAtcTraining} className="space-y-3">
              <p className="text-xs text-slate-400">
                Choisissez la licence ATC/AFIS visée. Un instructeur ATC FI vous sera assigné.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select className="input" aria-label="Licence du training ATC" value={atcTrainingLicence} onChange={(e) => setAtcTrainingLicence(e.target.value)} required>
                  {atcTrainingLicenceOptions.map((code) => (
                    <option key={code} value={code}>{formatLicenceOptionLabel(code)}</option>
                  ))}
                </select>
                <input
                  className="input md:col-span-2"
                  aria-label="Message pour le training ATC (facultatif)"
                  value={atcTrainingMessage}
                  onChange={(e) => setAtcTrainingMessage(e.target.value)}
                  placeholder="Disponibilités ou message pour l'instructeur (optionnel)…"
                />
              </div>
              <button className="btn-primary text-xs py-2" type="submit" disabled={loading}>
                Demander un training ATC
              </button>
            </form>
          )}
        </section>
      )}

      {/* 3. MES DEMANDES EN COURS (Examens + Trainings Pilote + Trainings ATC) */}
      {!isLocked && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Mes examens */}
          <section className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-sky-500/15">
                  <FileCheck2 className="h-4 w-4 text-sky-400" />
                </div>
                <h2 className="text-base font-semibold text-slate-100">Mes examens</h2>
              </div>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                {examRequestsMine.length}
              </span>
            </div>

            {examRequestsMine.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Aucune demande d&apos;examen.</p>
            ) : (
              <div className="space-y-2.5">
                {examRequestsMine.map((r) => {
                  const instructeur = Array.isArray(r.instructeur) ? r.instructeur[0] : r.instructeur;
                  const effectiveStatut = r.statut === 'termine' ? `termine_${r.resultat || 'unknown'}` : r.statut;
                  return (
                    <div key={r.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-100">{r.licence_code}</p>
                        <StatusBadge status={effectiveStatut} map={EXAM_MINE_STATUT_MAP} />
                      </div>
                      <p className="text-xs text-slate-400">
                        Examinateur : <span className="text-slate-200">{instructeur?.identifiant || 'Assignation en cours…'}</span>
                      </p>
                      {r.statut === 'en_cours' && (
                        <p className="text-xs text-violet-300 bg-violet-500/10 border border-violet-500/20 rounded-lg px-2.5 py-1.5">
                          Session en cours — effectuez votre vol normalement.
                        </p>
                      )}
                      {r.message && <p className="text-xs text-slate-400 border-l-2 border-slate-700 pl-2">{r.message}</p>}
                      {r.response_note && <p className="text-xs text-sky-300 border-l-2 border-sky-500/40 pl-2">Réponse : {r.response_note}</p>}
                      {(r.statut === 'assigne' || r.statut === 'accepte') && (
                        <button
                          type="button"
                          onClick={() => cancelMyExamRequest(r.id)}
                          disabled={loading}
                          className="text-xs text-red-400 hover:text-red-300 underline underline-offset-2 disabled:opacity-50"
                        >
                          Annuler la demande
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Mes trainings (Pilote + ATC) */}
          <section className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-teal-500/15">
                  <PlaneTakeoff className="h-4 w-4 text-teal-400" />
                </div>
                <h2 className="text-base font-semibold text-slate-100">Mes trainings</h2>
              </div>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                {pilotTrainingsMine.length + atcTrainingsMine.length}
              </span>
            </div>

            {pilotTrainingsMine.length === 0 && atcTrainingsMine.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">Aucun training en cours.</p>
            ) : (
              <div className="space-y-2.5">
                {pilotTrainingsMine.map((t) => (
                  <div key={String(t.id)} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-teal-300">VOL</span>
                        <span className="text-sm font-semibold text-slate-100">{t.licence_code || '—'}</span>
                      </div>
                      {t.statut ? <StatusBadge status={String(t.statut)} map={PILOT_TRAINING_STATUT_MAP} /> : null}
                    </div>
                    <p className="text-xs text-slate-400">
                      Instructeur : <span className="text-slate-200">{t.assignee_identifiant || '—'}</span>
                    </p>
                    {t.statut === 'en_cours' && (
                      <p className="text-xs text-violet-300">L&apos;avion fictif est disponible dans votre inventaire.</p>
                    )}
                    {t.message && <p className="text-xs text-slate-500">{t.message}</p>}
                    {(t.statut === 'assigne' || t.statut === 'accepte' || !t.statut) && (
                      <button type="button" onClick={() => annulePilotTraining(String(t.id))} disabled={loading} className="text-xs text-red-400 hover:text-red-300 underline underline-offset-2">
                        Annuler
                      </button>
                    )}
                  </div>
                ))}

                {atcTrainingsMine.map((t) => (
                  <div key={String(t.id)} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">ATC</span>
                        <span className="text-sm font-semibold text-slate-100">{t.licence_code || '—'}</span>
                      </div>
                      <button type="button" onClick={() => annuleAtcTraining(String(t.id))} disabled={loading} className="text-xs text-red-400 hover:text-red-300 underline underline-offset-2">
                        Annuler
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">
                      Instructeur : <span className="text-slate-200">{t.assignee_identifiant || '—'}</span>
                    </p>
                    {t.message && <p className="text-xs text-slate-500">{t.message}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 4. MA PROGRESSION (si formation active) */}
      {!isLocked && myFormationActive && myProgram && (
        <section className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/15">
                <BookOpen className="h-4 w-4 text-emerald-400" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-100">Ma progression — {myProgram.label}</h2>
                <p className="text-xs text-slate-400">
                  Référent : <span className="text-slate-200">{myInstructorIdentifiant || '—'}</span>
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="text-xl font-bold text-emerald-400">{myProgressPercent}%</span>
              <p className="text-[11px] text-slate-500">
                {myProgram.modules.filter((m) => myCompletedSet.has(m.code)).length}/{myProgram.modules.length} modules
              </p>
            </div>
          </div>

          <div role="progressbar" aria-label="Modules validés" aria-valuemin={0} aria-valuemax={100} aria-valuenow={myProgressPercent} className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500" style={{ width: `${myProgressPercent}%` }} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {myProgram.modules.map((m, i) => {
              const done = myCompletedSet.has(m.code);
              return (
                <div key={m.code} className={`flex items-start gap-3 p-3 rounded-xl border ${done ? 'border-emerald-500/25 bg-emerald-500/5' : 'border-slate-800 bg-slate-950/40'}`}>
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${done ? 'bg-emerald-500/20' : 'bg-slate-800'}`}>
                    {done ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <span className="text-[11px] font-mono text-slate-500">{i + 1}</span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-semibold ${done ? 'text-emerald-200' : 'text-slate-200'}`}>{m.code} — {m.title}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{m.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
