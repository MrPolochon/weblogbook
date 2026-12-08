'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Shield, UserRound, XCircle, Search } from 'lucide-react';
import type { AdminExamTrainerConflicts, AdminOpenDemande, AdminStaffReassignPools } from '../types';
import { StatusBadge } from '@/components/StatusBadge';
import type { StatusBadgeConfig } from '@/components/StatusBadge';
import { assigneeLicenceHint } from '@/lib/instruction-exam-rules';
import { buildAdminReassignCandidates, EMPTY_POOLS } from '@/lib/instruction-admin-staff-pools';
import DemandeRaisonButton from './DemandeRaisonButton';

const EXAM_STATUT_MAP: Record<string, StatusBadgeConfig> = {
  assigne: { label: 'À confirmer', className: 'bg-amber-500/20 text-amber-300' },
  accepte: { label: 'Accepté', className: 'bg-sky-500/20 text-sky-300' },
  en_cours: { label: 'En cours', className: 'bg-violet-500/20 text-violet-300' },
};

const TRAINING_STATUT_MAP: Record<string, StatusBadgeConfig> = {
  open: { label: 'Ouverte', className: 'bg-emerald-500/20 text-emerald-300' },
};

const KIND_LABELS: Record<AdminOpenDemande['kind'], string> = {
  exam: 'Examen',
  pilot_training: 'Training vol',
  atc_training: 'Training ATC',
};

const KIND_BADGE_CLASSES: Record<AdminOpenDemande['kind'], string> = {
  exam: 'bg-amber-500/15 text-amber-300',
  pilot_training: 'bg-teal-500/15 text-teal-300',
  atc_training: 'bg-indigo-500/15 text-indigo-300',
};

type StaffCandidate = {
  id: string;
  identifiant: string;
  trained_conflict?: boolean;
  currently_assigned?: boolean;
  tier?: string;
};

type KindFilter = 'all' | AdminOpenDemande['kind'];

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  } catch {
    return iso;
  }
}

function staffAssignUrl(kind: AdminOpenDemande['kind'], id: string): string {
  if (kind === 'exam') return `/api/instruction/exam-requests/${id}/staff-assign`;
  if (kind === 'pilot_training') return `/api/instruction/pilot-trainings/${id}/staff-assign`;
  return `/api/instruction/atc-trainings/${id}/staff-assign`;
}

function cancelUrl(kind: AdminOpenDemande['kind'], id: string): string {
  if (kind === 'exam') return `/api/instruction/exam-requests/${id}`;
  if (kind === 'pilot_training') return `/api/instruction/pilot-trainings/${id}`;
  return `/api/instruction/atc-trainings/${id}`;
}

function canAdminCancel(d: AdminOpenDemande): boolean {
  if (d.kind !== 'exam') return true;
  return d.statut !== 'en_cours' && d.statut !== 'termine' && d.statut !== 'refuse';
}

interface AdminDemandesTabProps {
  adminOpenDemandes: AdminOpenDemande[];
  adminStaffPools?: AdminStaffReassignPools;
  adminExamTrainerConflicts?: AdminExamTrainerConflicts;
}

export default function AdminDemandesTab({
  adminOpenDemandes,
  adminStaffPools = EMPTY_POOLS,
  adminExamTrainerConflicts = {},
}: AdminDemandesTabProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [loading, setLoading] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [search, setSearch] = useState('');

  const [pick, setPick] = useState<Record<string, string>>({});
  const [force, setForce] = useState<Record<string, boolean>>({});
  const [cancelTarget, setCancelTarget] = useState<AdminOpenDemande | null>(null);
  const [cancelAck, setCancelAck] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!cancelTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) closeCancelModal();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [cancelTarget, loading]);

  const candidates = useMemo(() => {
    const result: Record<string, StaffCandidate[]> = {};
    for (const d of adminOpenDemandes) {
      if (!d.reassignable) continue;
      const key = `${d.kind}:${d.id}`;
      result[key] = buildAdminReassignCandidates(
        d.kind,
        d.requester_id,
        d.assignee_id,
        d.licence_code,
        adminStaffPools,
        adminExamTrainerConflicts,
      );
    }
    return result;
  }, [adminOpenDemandes, adminStaffPools, adminExamTrainerConflicts]);

  const filteredDemandes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...adminOpenDemandes]
      .filter((d) => kindFilter === 'all' || d.kind === kindFilter)
      .filter((d) => {
        if (!q) return true;
        return (
          d.requester_identifiant.toLowerCase().includes(q) ||
          (d.assignee_identifiant || '').toLowerCase().includes(q) ||
          d.licence_code.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [adminOpenDemandes, kindFilter, search]);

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

  async function reassignDemande(d: AdminOpenDemande) {
    const key = `${d.kind}:${d.id}`;
    const assigneeId = pick[key];
    if (!assigneeId) {
      toast.error('Choisissez un instructeur.');
      return;
    }

    const candidate = (candidates[key] || []).find((c) => c.id === assigneeId);
    const isExam = d.kind === 'exam';
    const forceVal = Boolean(force[key]);

    if (isExam && candidate?.trained_conflict && !forceVal) {
      toast.error('Cet instructeur a formé le candidat sur cette licence. Cochez « Forcer » uniquement en cas exceptionnel.');
      return;
    }

    if (isExam && candidate?.trained_conflict && forceVal) {
      if (!window.confirm('ATTENTION : vous allez forcer l’assignation d’un instructeur qui a formé ce candidat. Confirmer ?')) return;
    } else if (
      !window.confirm(
        isExam
          ? 'Réassigner cette demande à l’examinateur choisi ? Elle repassera en « à confirmer ».'
          : 'Réassigner cette session de training à l’instructeur choisi ?',
      )
    ) {
      return;
    }

    await run(async () => {
      const body: Record<string, unknown> = isExam
        ? { instructeur_id: assigneeId, force: forceVal }
        : { assignee_id: assigneeId };

      const res = await fetch(staffAssignUrl(d.kind, d.id), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || 'Erreur de réassignation');

      setPick((p) => { const next = { ...p }; delete next[key]; return next; });
      setForce((p) => { const next = { ...p }; delete next[key]; return next; });
      toast.success((data as { forced?: boolean }).forced ? 'Instructeur réassigné (forcé).' : 'Instructeur réassigné.');
    });
  }

  function closeCancelModal() {
    setCancelTarget(null);
    setCancelAck(false);
  }

  function openCancelModal(d: AdminOpenDemande) {
    if (!canAdminCancel(d)) {
      toast.error(
        d.kind === 'exam' && d.statut === 'en_cours'
          ? 'Impossible d’annuler une session d’examen en cours.'
          : 'Cette demande ne peut pas être annulée.',
      );
      return;
    }
    setCancelAck(false);
    setCancelTarget(d);
  }

  async function confirmCancel() {
    if (!cancelTarget || !cancelAck) {
      toast.error('Cochez la case de confirmation avant d’annuler.');
      return;
    }
    const d = cancelTarget;
    await run(async () => {
      const res = await fetch(cancelUrl(d.kind, d.id), { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || 'Erreur d’annulation');
      closeCancelModal();
      toast.success(d.kind === 'exam' ? 'Demande d’examen annulée.' : 'Session de training annulée.');
    });
  }

  const cancelModal =
    cancelTarget && mounted && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
            onClick={() => { if (!loading) closeCancelModal(); }}
            role="presentation"
          >
            <div
              className="relative w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="admin-cancel-demande-title"
            >
              <h3 id="admin-cancel-demande-title" className="text-lg font-semibold text-slate-100">
                Annuler cette demande ?
              </h3>
              <p className="text-xs text-slate-400">
                {KIND_LABELS[cancelTarget.kind]} · {cancelTarget.licence_code} ·{' '}
                <span className="text-slate-200 font-medium">{cancelTarget.requester_identifiant}</span>
              </p>
              <p className="text-xs text-slate-300">
                Cette action est définitive : la demande disparaîtra et l’élève pourra en créer une nouvelle.
              </p>
              <label className="flex items-start gap-2 text-xs text-amber-200/90 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 rounded border-slate-600"
                  checked={cancelAck}
                  onChange={(e) => setCancelAck(e.target.checked)}
                />
                <span>Je confirme vouloir annuler définitivement cette demande.</span>
              </label>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  className="flex-1 rounded-xl bg-red-600 hover:bg-red-500 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                  disabled={loading || !cancelAck}
                  onClick={() => void confirmCancel()}
                >
                  {loading ? 'Annulation…' : 'Confirmer'}
                </button>
                <button
                  type="button"
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2 text-xs text-slate-300"
                  disabled={loading}
                  onClick={closeCancelModal}
                >
                  Retour
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-orange-500/15 shrink-0">
              <Shield className="h-4 w-4 text-orange-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Demandes ouvertes <span className="text-slate-500 font-normal">({adminOpenDemandes.length})</span>
              </h2>
              <p className="text-xs text-slate-400">Réassignation staff et annulation des demandes en attente.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-xl bg-slate-950/70 p-1 border border-slate-800">
              {([
                { id: 'all' as KindFilter, label: 'Toutes' },
                { id: 'exam' as KindFilter, label: 'Examens' },
                { id: 'pilot_training' as KindFilter, label: 'Vol' },
                { id: 'atc_training' as KindFilter, label: 'ATC' },
              ]).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setKindFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    kindFilter === f.id
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Élève, instructeur, licence…"
                className="input pl-8 py-1.5 text-xs w-48 sm:w-56"
              />
            </div>
          </div>
        </div>

        {filteredDemandes.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">Aucune demande correspondante.</p>
        ) : (
          <div className="space-y-2.5 min-w-0">
            {filteredDemandes.map((d) => {
              const key = `${d.kind}:${d.id}`;
              const selected = pick[key] || '';
              const picked = (candidates[key] || []).find((c) => c.id === selected);
              const effectiveStatut = d.kind === 'exam' ? d.statut || 'assigne' : 'open';
              const licenceHint = assigneeLicenceHint(d.kind, d.licence_code, { admin: true });

              return (
                <article
                  key={key}
                  className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-3 min-w-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {d.requester_photo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={d.requester_photo_url}
                          alt=""
                          className="h-8 w-8 rounded-full object-cover border border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="h-8 w-8 rounded-full bg-slate-800 flex items-center justify-center shrink-0">
                          <UserRound className="h-4 w-4 text-slate-500" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-100 truncate">{d.requester_identifiant}</span>
                          <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${KIND_BADGE_CLASSES[d.kind]}`}>
                            {KIND_LABELS[d.kind]}
                          </span>
                          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200">
                            {d.licence_code}
                          </span>
                          <StatusBadge
                            status={effectiveStatut}
                            map={d.kind === 'exam' ? EXAM_STATUT_MAP : TRAINING_STATUT_MAP}
                            size="sm"
                          />
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Assigné à <strong className="text-slate-200">{d.assignee_identifiant || '—'}</strong> · {formatDate(d.created_at)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {d.message && <DemandeRaisonButton message={d.message} auteur={d.requester_identifiant} compact />}
                      {canAdminCancel(d) && (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                          disabled={loading}
                          onClick={() => openCancelModal(d)}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Annuler
                        </button>
                      )}
                    </div>
                  </div>

                  {d.reassignable && (
                    <div className="pt-2.5 border-t border-slate-800/80 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          className="input text-xs py-1.5 flex-1 min-w-[12rem] max-w-md"
                          title={licenceHint}
                          aria-label={licenceHint}
                          value={selected}
                          onChange={(e) => setPick((p) => ({ ...p, [key]: e.target.value }))}
                          disabled={loading}
                        >
                          <option value="">— Réassigner vers… —</option>
                          {(candidates[key] || [])
                            .filter((c) => !c.currently_assigned)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.identifiant}
                                {c.tier ? ` (${c.tier})` : ''}
                                {c.trained_conflict ? ' — a formé le candidat' : ''}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="btn-primary text-xs py-1.5 px-3 shrink-0"
                          disabled={loading || !selected}
                          onClick={() => reassignDemande(d)}
                        >
                          Réassigner
                        </button>
                      </div>

                      {d.kind === 'exam' && picked?.trained_conflict && (
                        <label className="flex items-center gap-2 text-xs text-amber-300">
                          <input
                            type="checkbox"
                            className="rounded border-slate-600"
                            checked={Boolean(force[key])}
                            onChange={(e) => setForce((p) => ({ ...p, [key]: e.target.checked }))}
                          />
                          Forcer malgré conflit formateur ≠ examinateur
                        </label>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {cancelModal}
    </>
  );
}
