'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Award, FileCheck2, ChevronDown, ArrowRightLeft } from 'lucide-react';
import type { ExamRequestAssigned, ExamFinishDialog, TypeAvion, AvionTemp, ActiveInstructionSession } from '../types';
import { StatusBadge } from '@/components/StatusBadge';
import type { StatusBadgeConfig } from '@/components/StatusBadge';
import FictiveAircraftPanel from './FictiveAircraftPanel';
import DemandeRaisonButton from './DemandeRaisonButton';
import {
  COM_LANGUE_SUGGESTIONS,
  formatLicenceOptionLabel,
  isComLicenceType,
} from '@/lib/licence-types';

const EXAM_ASSIGNED_STATUT_MAP: Record<string, StatusBadgeConfig> = {
  assigne: { label: 'Nouvelle demande', className: 'bg-amber-500/20 text-amber-300' },
  accepte: { label: 'Accepté — Prêt à démarrer', className: 'bg-sky-500/20 text-sky-300' },
  en_cours: { label: 'Session en cours', className: 'bg-violet-500/20 text-violet-300' },
  termine_reussi: { label: 'Réussi', className: 'bg-emerald-500/20 text-emerald-300' },
  termine_echoue: { label: 'Échoué', className: 'bg-red-500/20 text-red-300' },
  refuse: { label: 'Refusé', className: 'bg-red-500/20 text-red-300' },
};

interface ExamensTabProps {
  instructionTitreOptions: string[];
  titresCiblesPilotes: Array<{ id: string; identifiant: string }>;
  viewerRole: string;
  canViewExaminerInbox: boolean;
  examRequestsAssigned: ExamRequestAssigned[];
  typesAvion: TypeAvion[];
  avionsTemp: AvionTemp[];
  sessionLock?: ActiveInstructionSession | null;
}

export default function ExamensTab({
  instructionTitreOptions,
  titresCiblesPilotes,
  viewerRole,
  canViewExaminerInbox,
  examRequestsAssigned,
  typesAvion,
  avionsTemp,
  sessionLock = null,
}: ExamensTabProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [loading, setLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [titrePanelOpen, setTitrePanelOpen] = useState(false);
  const [openReassignId, setOpenReassignId] = useState<string | null>(null);
  const lockedSessionRef = useRef<HTMLDivElement | null>(null);
  const isLocked = sessionLock?.kind === 'exam';

  useEffect(() => {
    if (isLocked && lockedSessionRef.current) {
      lockedSessionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [isLocked, sessionLock?.id]);

  const [titreUserId, setTitreUserId] = useState('');
  const [titreType, setTitreType] = useState('FI');
  const [titreAVie, setTitreAVie] = useState(true);
  const [titreDateDeliv, setTitreDateDeliv] = useState(() => new Date().toISOString().split('T')[0]);
  const [titreDateExp, setTitreDateExp] = useState('');
  const [titreNote, setTitreNote] = useState('');

  const [examFinishDialog, setExamFinishDialog] = useState<ExamFinishDialog | null>(null);
  const [examResultForm, setExamResultForm] = useState({
    a_vie: false,
    date_delivrance: new Date().toISOString().split('T')[0],
    date_expiration: '',
    note: '',
    langue: '',
  });
  const [examEchoueKeep, setExamEchoueKeep] = useState(true);
  const [examEchoueNote, setExamEchoueNote] = useState('');

  const [reassignCandidates, setReassignCandidates] = useState<
    Record<string, { id: string; identifiant: string }[]>
  >({});
  const [reassignPick, setReassignPick] = useState<Record<string, string>>({});
  const [reassignListLoading, setReassignListLoading] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (instructionTitreOptions.length > 0 && !instructionTitreOptions.includes(titreType)) {
      setTitreType(instructionTitreOptions[0]!);
    }
  }, [instructionTitreOptions, titreType]);

  const reassignableExamRequestIds = useMemo(
    () =>
      examRequestsAssigned
        .filter((r) => r.statut === 'assigne' || r.statut === 'accepte')
        .map((r) => r.id)
        .sort()
        .join(','),
    [examRequestsAssigned],
  );

  useEffect(() => {
    const ids = reassignableExamRequestIds ? reassignableExamRequestIds.split(',').filter(Boolean) : [];
    if (ids.length === 0) return;
    let cancelled = false;
    void (async () => {
      for (const reqId of ids) {
        setReassignListLoading((L) => ({ ...L, [reqId]: true }));
        try {
          const res = await fetch(`/api/instruction/exam-requests/${reqId}/reassign`);
          const d = (await res.json().catch(() => ({}))) as {
            candidates?: { id: string; identifiant: string }[];
          };
          if (!cancelled && res.ok) {
            setReassignCandidates((c) => ({ ...c, [reqId]: d.candidates ?? [] }));
          }
        } finally {
          if (!cancelled) {
            setReassignListLoading((L) => ({ ...L, [reqId]: false }));
          }
        }
      }
    })();
    return () => { cancelled = true; };
  }, [reassignableExamRequestIds]);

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

  async function submitTitreDelivrance(e: React.FormEvent) {
    e.preventDefault();
    if (!titreUserId) {
      toast.error('Choisissez un pilote.');
      return;
    }
    if (
      !window.confirm(
        'Première confirmation : vous allez délivrer un titre FI, FE, ATC FI ou ATC FE sur le carnet du pilote. Continuer ?',
      )
    ) return;
    if (
      !window.confirm(
        'Deuxième confirmation : enregistrement définitif. Vous ne pourrez pas retirer ce titre ici (seul un administrateur peut le faire).',
      )
    ) return;
    await run(async () => {
      const res = await fetch('/api/licences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: titreUserId,
          type: titreType,
          a_vie: titreAVie,
          date_delivrance: titreDateDeliv || null,
          date_expiration: titreAVie ? null : titreDateExp || null,
          note: titreNote.trim() || null,
          double_confirm_instruction_titre: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || 'Erreur délivrance titre');
      toast.success('Titre enregistré sur le profil du pilote.');
      setTitrePanelOpen(false);
    });
  }

  async function updateExamStatus(id: string, statut: string, extra?: Record<string, unknown>) {
    await run(async () => {
      const res = await fetch(`/api/instruction/exam-requests/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statut, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur mise à jour examen');
      toast.success('Action effectuée.');
    });
  }

  async function acceptExam(id: string) { await updateExamStatus(id, 'accepte'); }
  async function refuseExam(id: string) { await updateExamStatus(id, 'refuse'); }
  async function startExamSession(id: string) { await updateExamStatus(id, 'en_cours'); }

  function openFinishDialog(requestId: string, requesterName: string, licenceCode: string) {
    setExamFinishDialog({ requestId, requesterName, licenceCode, step: 'choose_result' });
    setExamResultForm({ a_vie: false, date_delivrance: new Date().toISOString().split('T')[0], date_expiration: '', note: '', langue: '' });
    setExamEchoueKeep(true);
    setExamEchoueNote('');
  }

  async function submitExamReussi() {
    if (!examFinishDialog) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/exam-requests/${examFinishDialog.requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statut: 'termine',
          resultat: 'reussi',
          a_vie: examResultForm.a_vie,
          date_delivrance: examResultForm.date_delivrance,
          date_expiration: examResultForm.a_vie ? null : examResultForm.date_expiration,
          note: examResultForm.note || null,
          response_note: examResultForm.note || null,
          langue: examFinishDialog.licenceCode && isComLicenceType(examFinishDialog.licenceCode)
            ? examResultForm.langue.trim()
            : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur validation examen');
      toast.success('Examen validé — Licence délivrée et message envoyé au pilote.');
      setExamFinishDialog(null);
    });
  }

  async function submitExamEchoue() {
    if (!examFinishDialog) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/exam-requests/${examFinishDialog.requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statut: 'termine',
          resultat: 'echoue',
          dossier_conserve: examEchoueKeep,
          response_note: examEchoueNote || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur validation examen');
      toast.success('Examen échoué — Message envoyé au pilote.');
      setExamFinishDialog(null);
    });
  }

  async function reassignExamToColleague(requestId: string, instructeurId: string | undefined) {
    if (!instructeurId) {
      toast.error('Choisissez un examinateur dans la liste.');
      return;
    }
    if (
      !window.confirm(
        'Transmettre cette demande à cet examinateur ? Vous ne serez plus assigné. Le candidat et le nouvel examinateur recevront un message.',
      )
    ) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/exam-requests/${requestId}/reassign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructeur_id: instructeurId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((d as { error?: string }).error || 'Erreur de transmission');
      setReassignPick((p) => {
        const next = { ...p };
        delete next[requestId];
        return next;
      });
      setOpenReassignId(null);
      toast.success('Demande transmise.');
    });
  }

  const visibleExams = examRequestsAssigned
    .filter((r) => showHistory || ['assigne', 'accepte', 'en_cours'].includes(r.statut))
    .filter((r) => !isLocked || r.id === sessionLock?.id);

  return (
    <div className="space-y-5">
      {/* 1. Boîte d'examens assignés (en premier) */}
      {canViewExaminerInbox && (
        <section
          className={`rounded-2xl border p-5 space-y-4 ${
            isLocked
              ? 'border-violet-500/50 bg-violet-500/10 ring-2 ring-violet-500/20'
              : 'border-slate-800/80 bg-slate-900/70'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-rose-500/15">
                <FileCheck2 className="h-4 w-4 text-rose-400" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  {isLocked ? "Session d'examen en cours" : "Demandes d'examen assignées"}
                </h2>
                {isLocked && (
                  <p className="text-xs text-violet-300">
                    Rendez votre décision (réussi / échoué) pour retrouver l&apos;accès aux autres onglets.
                  </p>
                )}
              </div>
            </div>

            {!isLocked && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showHistory}
                  onChange={(e) => setShowHistory(e.target.checked)}
                  className="rounded border-slate-700"
                />
                Afficher l&apos;historique
              </label>
            )}
          </div>

          {visibleExams.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">Aucune demande d&apos;examen à traiter.</p>
          ) : (
            <div className="space-y-3">
              {visibleExams.map((r) => {
                const requester = Array.isArray(r.requester) ? r.requester[0] : r.requester;
                const requesterName = requester?.identifiant || r.requester_id;
                const effectiveStatut = r.statut === 'termine' ? `termine_${r.resultat || 'unknown'}` : r.statut;
                const isFocused = isLocked && r.id === sessionLock?.id;
                const canReassign = r.statut === 'assigne' || r.statut === 'accepte';

                return (
                  <div
                    key={r.id}
                    ref={isFocused ? lockedSessionRef : undefined}
                    id={isFocused ? `instruction-session-${sessionLock?.id}` : undefined}
                    className={`rounded-xl border p-4 space-y-3 ${
                      isFocused ? 'border-violet-500/50 bg-violet-500/10' : 'border-slate-800 bg-slate-950/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100">{requesterName}</span>
                          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-medium text-sky-300">
                            {r.licence_code}
                          </span>
                        </div>
                        {r.message && <DemandeRaisonButton message={r.message} auteur={requesterName} />}
                      </div>
                      <StatusBadge status={effectiveStatut} map={EXAM_ASSIGNED_STATUT_MAP} size="md" />
                    </div>

                    {r.response_note && r.statut === 'termine' && (
                      <p className="text-xs text-sky-300 border-l-2 border-sky-500/40 pl-2">Note : {r.response_note}</p>
                    )}

                    {/* Barre d'actions compacte */}
                    <div className="flex flex-wrap items-center gap-2">
                      {r.statut === 'assigne' && (
                        <>
                          <button type="button" className="btn-primary text-xs py-1.5" disabled={loading} onClick={() => acceptExam(r.id)}>
                            Confirmer
                          </button>
                          <button type="button" className="btn-secondary text-xs py-1.5" disabled={loading} onClick={() => refuseExam(r.id)}>
                            Refuser
                          </button>
                        </>
                      )}
                      {r.statut === 'accepte' && (
                        <button
                          type="button"
                          className="rounded-xl bg-violet-600 hover:bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                          disabled={loading}
                          onClick={() => startExamSession(r.id)}
                        >
                          Démarrer la session
                        </button>
                      )}
                      {r.statut === 'en_cours' && (
                        <button
                          type="button"
                          className="rounded-xl bg-amber-600 hover:bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                          disabled={loading}
                          onClick={() => openFinishDialog(r.id, requesterName, r.licence_code)}
                        >
                          Terminer la session
                        </button>
                      )}
                      {canReassign && (
                        <button
                          type="button"
                          onClick={() => setOpenReassignId((cur) => (cur === r.id ? null : r.id))}
                          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" />
                          Transmettre
                        </button>
                      )}
                    </div>

                    {/* Panneau de transmission repliable */}
                    {canReassign && openReassignId === r.id && (
                      <div className="pt-3 border-t border-slate-800 space-y-2">
                        <div className="flex flex-col sm:flex-row gap-2">
                          <select
                            className="input flex-1 text-xs"
                            value={reassignPick[r.id] || ''}
                            onChange={(e) => setReassignPick((p) => ({ ...p, [r.id]: e.target.value }))}
                            disabled={loading || reassignListLoading[r.id]}
                          >
                            <option value="">— Choisir un collègue habilité —</option>
                            {(reassignCandidates[r.id] || []).map((c) => (
                              <option key={c.id} value={c.id}>{c.identifiant}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn-secondary text-xs py-1.5 shrink-0"
                            disabled={
                              loading ||
                              reassignListLoading[r.id] ||
                              !reassignPick[r.id] ||
                              (reassignCandidates[r.id]?.length ?? 0) === 0
                            }
                            onClick={() => reassignExamToColleague(r.id, reassignPick[r.id])}
                          >
                            Confirmer le transfert
                          </button>
                        </div>
                        {!reassignListLoading[r.id] && (reassignCandidates[r.id]?.length ?? 0) === 0 && (
                          <p className="text-xs text-amber-400">Aucun autre examinateur habilité n&apos;est disponible.</p>
                        )}
                      </div>
                    )}

                    {['assigne', 'accepte', 'en_cours'].includes(r.statut) && (
                      <FictiveAircraftPanel
                        sessionKind="exam"
                        sessionId={r.id}
                        sessionLabel={`${r.licence_code} — ${requesterName}`}
                        sessionStatut={r.statut}
                        typesAvion={typesAvion}
                        avions={avionsTemp.filter(
                          (a) => a.instruction_session_kind === 'exam' && a.instruction_session_id === r.id,
                        )}
                        disabled={loading}
                      />
                    )}

                    {r.statut === 'termine' && r.resultat === 'echoue' && r.dossier_conserve && (
                      <p className="text-xs text-slate-500">Dossier conservé — le pilote peut vous recontacter.</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 2. Délivrance titre FI / FE / ATC (repliable) */}
      {!isLocked && instructionTitreOptions.length > 0 && (
        <section className="rounded-2xl border border-slate-800/80 bg-slate-900/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setTitrePanelOpen((o) => !o)}
            className="w-full flex items-center justify-between gap-3 px-5 py-4 text-left hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-violet-500/15">
                <Award className="h-4 w-4 text-violet-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Délivrer un titre d&apos;instruction (FI / FE / ATC)</h2>
                <p className="text-xs text-slate-400">Enregistrement définitif sur le carnet d&apos;un pilote.</p>
              </div>
            </div>
            <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${titrePanelOpen ? 'rotate-180' : ''}`} />
          </button>

          {titrePanelOpen && (
            <form onSubmit={submitTitreDelivrance} className="border-t border-slate-800 p-5 space-y-4">
              {titresCiblesPilotes.length === 0 ? (
                <p className="text-xs text-slate-400">
                  {viewerRole === 'admin'
                    ? 'Aucun profil chargé.'
                    : "Aucun élève actif rattaché à vous. Ajoutez d'abord un élève dans Mes élèves."}
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label className="space-y-1 text-xs text-slate-300">
                      Pilote
                      <select className="input w-full" value={titreUserId} onChange={(e) => setTitreUserId(e.target.value)} required>
                        <option value="">—</option>
                        {titresCiblesPilotes.map((p) => (
                          <option key={p.id} value={p.id}>{p.identifiant}</option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs text-slate-300">
                      Titre
                      <select className="input w-full" value={titreType} onChange={(e) => setTitreType(e.target.value)} required>
                        {instructionTitreOptions.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-300 md:col-span-2">
                      <input type="checkbox" className="rounded border-slate-600" checked={titreAVie} onChange={(e) => setTitreAVie(e.target.checked)} />
                      Titre à vie
                    </label>
                    <label className="space-y-1 text-xs text-slate-300">
                      Date de délivrance
                      <input type="date" className="input w-full" value={titreDateDeliv} onChange={(e) => setTitreDateDeliv(e.target.value)} required />
                    </label>
                    {!titreAVie && (
                      <label className="space-y-1 text-xs text-slate-300">
                        Date d&apos;expiration
                        <input type="date" className="input w-full" value={titreDateExp} onChange={(e) => setTitreDateExp(e.target.value)} required />
                      </label>
                    )}
                    <label className="space-y-1 text-xs text-slate-300 md:col-span-2">
                      Note (optionnel)
                      <input className="input w-full" value={titreNote} onChange={(e) => setTitreNote(e.target.value)} placeholder="Réf. dossier, session…" />
                    </label>
                  </div>
                  <button className="btn-primary text-xs py-2" type="submit" disabled={loading}>
                    Enregistrer le titre (double confirmation)
                  </button>
                </>
              )}
            </form>
          )}
        </section>
      )}

      {/* Modale de fin d'examen */}
      {examFinishDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 space-y-5 shadow-2xl">
            {examFinishDialog.step === 'choose_result' && (
              <>
                <div>
                  <h3 className="text-lg font-semibold text-slate-100">Résultat — {examFinishDialog.licenceCode}</h3>
                  <p className="text-xs text-slate-400 mt-1">Candidat : <span className="text-slate-200">{examFinishDialog.requesterName}</span></p>
                </div>
                <div className="flex gap-3">
                  <button type="button" className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 py-3 text-sm font-semibold text-white transition-colors" onClick={() => setExamFinishDialog({ ...examFinishDialog, step: 'form_reussi' })}>
                    Réussi
                  </button>
                  <button type="button" className="flex-1 rounded-xl bg-red-600 hover:bg-red-500 py-3 text-sm font-semibold text-white transition-colors" onClick={() => setExamFinishDialog({ ...examFinishDialog, step: 'form_echoue' })}>
                    Échoué
                  </button>
                </div>
                <button type="button" className="w-full text-xs text-slate-400 hover:text-slate-200" onClick={() => setExamFinishDialog(null)}>
                  Annuler
                </button>
              </>
            )}

            {examFinishDialog.step === 'form_reussi' && (
              <>
                <h3 className="text-lg font-semibold text-emerald-400">
                  Délivrance — {formatLicenceOptionLabel(examFinishDialog.licenceCode)}
                </h3>
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Date de délivrance</label>
                    <input type="date" className="input w-full" value={examResultForm.date_delivrance} onChange={(e) => setExamResultForm((f) => ({ ...f, date_delivrance: e.target.value }))} required />
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                    <input type="checkbox" checked={examResultForm.a_vie} onChange={(e) => setExamResultForm((f) => ({ ...f, a_vie: e.target.checked }))} />
                    Licence à vie
                  </label>
                  {!examResultForm.a_vie && (
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Date d&apos;expiration</label>
                      <input type="date" className="input w-full" value={examResultForm.date_expiration} onChange={(e) => setExamResultForm((f) => ({ ...f, date_expiration: e.target.value }))} required />
                    </div>
                  )}
                  {isComLicenceType(examFinishDialog.licenceCode) && (
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Langue de validité (COM)</label>
                      <input type="text" className="input w-full" list="exam-com-langue-suggestions" value={examResultForm.langue} onChange={(e) => setExamResultForm((f) => ({ ...f, langue: e.target.value }))} placeholder="Ex. Français, Anglais…" required />
                      <datalist id="exam-com-langue-suggestions">
                        {COM_LANGUE_SUGGESTIONS.map((l) => <option key={l} value={l} />)}
                      </datalist>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Note (optionnel)</label>
                    <textarea className="input w-full" rows={2} value={examResultForm.note} onChange={(e) => setExamResultForm((f) => ({ ...f, note: e.target.value }))} placeholder="Remarques sur l'examen..." />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                    disabled={
                      loading ||
                      !examResultForm.date_delivrance ||
                      (!examResultForm.a_vie && !examResultForm.date_expiration) ||
                      (isComLicenceType(examFinishDialog.licenceCode) && !examResultForm.langue.trim())
                    }
                    onClick={submitExamReussi}
                  >
                    {loading ? 'Validation…' : 'Valider et délivrer'}
                  </button>
                  <button type="button" className="rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2 text-xs text-slate-300" onClick={() => setExamFinishDialog({ ...examFinishDialog, step: 'choose_result' })}>
                    Retour
                  </button>
                </div>
              </>
            )}

            {examFinishDialog.step === 'form_echoue' && (
              <>
                <h3 className="text-lg font-semibold text-red-400">Échec — {examFinishDialog.licenceCode}</h3>
                <div className="space-y-3">
                  <div className="space-y-2">
                    <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${examEchoueKeep ? 'border-violet-500/50 bg-violet-500/10' : 'border-slate-800'}`}>
                      <input type="radio" name="dossier" checked={examEchoueKeep} onChange={() => setExamEchoueKeep(true)} className="mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-slate-200">Garder le dossier</p>
                        <p className="text-[11px] text-slate-400">Le pilote pourra vous recontacter directement.</p>
                      </div>
                    </label>
                    <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${!examEchoueKeep ? 'border-violet-500/50 bg-violet-500/10' : 'border-slate-800'}`}>
                      <input type="radio" name="dossier" checked={!examEchoueKeep} onChange={() => setExamEchoueKeep(false)} className="mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-slate-200">Supprimer le dossier</p>
                        <p className="text-[11px] text-slate-400">Le pilote devra refaire une nouvelle demande.</p>
                      </div>
                    </label>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Note pour le pilote (optionnel)</label>
                    <textarea className="input w-full" rows={2} value={examEchoueNote} onChange={(e) => setExamEchoueNote(e.target.value)} placeholder="Raison de l'échec, conseils..." />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="flex-1 rounded-xl bg-red-600 hover:bg-red-500 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50" disabled={loading} onClick={submitExamEchoue}>
                    {loading ? 'Validation…' : "Confirmer l'échec"}
                  </button>
                  <button type="button" className="rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2 text-xs text-slate-300" onClick={() => setExamFinishDialog({ ...examFinishDialog, step: 'choose_result' })}>
                    Retour
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
