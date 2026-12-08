'use client';

import { instructionProgressPercent } from '@/lib/instruction-workspace';
import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ATC_INIT_LICENCE_CODE, isAtcInstructionProgram, type InstructionProgram } from '@/lib/instruction-programs';
import { UserPlus, Users, ChevronDown, ArrowRightLeft, Search, CheckCircle2 } from 'lucide-react';
import UserAvatar from '@/components/UserAvatar';
import type { Eleve } from '../types';
import ReferentsSection from './ReferentsSection';

function progressionToggleKey(eleveId: string, licenceCode: string, moduleCode: string) {
  return `${eleveId}::${licenceCode}::${moduleCode}`;
}

interface FormationTabProps {
  formationProgramsForCreate: InstructionProgram[];
  programs: InstructionProgram[];
  isManager: boolean;
  eleves: Eleve[];
  elevesProgression: Array<{ eleve_id: string; licence_code: string; module_code: string; completed: boolean; note?: string | null }>;
}

export default function FormationTab({
  formationProgramsForCreate,
  programs,
  isManager,
  eleves,
  elevesProgression,
}: FormationTabProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [loading, setLoading] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [addPanelOpen, setAddPanelOpen] = useState(false);
  const [expandedEleveId, setExpandedEleveId] = useState<string | null>(() => eleves[0]?.id ?? null);
  const [openTransferId, setOpenTransferId] = useState<string | null>(null);

  const visibleStudents = eleves.filter((e) =>
    `${e.identifiant} ${e.formation_instruction_licence ?? ''}`
      .toLocaleLowerCase('fr')
      .includes(studentSearch.trim().toLocaleLowerCase('fr')),
  );

  const [addEleveIdentifiant, setAddEleveIdentifiant] = useState('');
  const [formationLicence, setFormationLicence] = useState(
    () => formationProgramsForCreate[0]?.licenceCode ?? 'ATC-INIT',
  );
  const [progressionOverrides, setProgressionOverrides] = useState<Record<string, boolean>>({});
  const [savingProgKeys, setSavingProgKeys] = useState<Set<string>>(() => new Set());
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [savingNoteKeys, setSavingNoteKeys] = useState<Set<string>>(() => new Set());
  const [transferCandidatesByEleve, setTransferCandidatesByEleve] = useState<
    Record<string, Array<{ id: string; identifiant: string }>>
  >({});
  const [transferPickByEleve, setTransferPickByEleve] = useState<Record<string, string>>({});
  const [transferListLoading, setTransferListLoading] = useState<Record<string, boolean>>({});
  const [transferLoadedByEleve, setTransferLoadedByEleve] = useState<Record<string, boolean>>({});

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

  useEffect(() => {
    setProgressionOverrides((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const next = { ...prev };
      let changed = false;
      for (const key of Object.keys(next)) {
        const parts = key.split('::');
        if (parts.length !== 3) continue;
        const [eleveId, licenceCode, moduleCode] = parts;
        const want = next[key];
        const row = elevesProgression.find(
          (r) => r.eleve_id === eleveId && r.licence_code === licenceCode && r.module_code === moduleCode,
        );
        const serverCompleted = row?.completed ?? false;
        if (serverCompleted === want) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [elevesProgression]);

  const loadTransferCandidates = useCallback(
    async (eleveId: string, opts?: { silent?: boolean }) => {
      setTransferListLoading((L) => (L[eleveId] ? L : { ...L, [eleveId]: true }));
      try {
        const res = await fetch(`/api/instruction/eleves/${encodeURIComponent(eleveId)}/transfer-candidates`);
        const data = (await res.json().catch(() => ({}))) as {
          candidates?: Array<{ id: string; identifiant: string }>;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Liste instructeurs');
        setTransferCandidatesByEleve((prev) => ({ ...prev, [eleveId]: data.candidates ?? [] }));
        setTransferLoadedByEleve((prev) => ({ ...prev, [eleveId]: true }));
      } catch (e) {
        if (!opts?.silent) toast.error(e instanceof Error ? e.message : 'Erreur');
      } finally {
        setTransferListLoading((L) => {
          if (!L[eleveId]) return L;
          const next = { ...L };
          delete next[eleveId];
          return next;
        });
      }
    },
    [],
  );

  useEffect(() => {
    if (!isManager) return;
    const activeIds = eleves.filter((e) => e.formation_instruction_active).map((e) => e.id);
    for (const id of activeIds) {
      if (transferLoadedByEleve[id] || transferListLoading[id]) continue;
      void loadTransferCandidates(id, { silent: true });
    }
    setTransferLoadedByEleve((prev) => {
      const next: Record<string, boolean> = {};
      for (const id of activeIds) if (prev[id]) next[id] = true;
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eleves, isManager, loadTransferCandidates]);

  const progressionNotesServer = useMemo(() => {
    const m = new Map<string, string>();
    for (const row of elevesProgression) {
      const k = `${row.eleve_id}::${row.licence_code}::${row.module_code}`;
      m.set(k, row.note?.trim() ?? '');
    }
    return m;
  }, [elevesProgression]);

  const progressionByEleve = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const row of elevesProgression) {
      if (!row.completed) continue;
      const key = `${row.eleve_id}::${row.licence_code}`;
      const set = map.get(key) || new Set<string>();
      set.add(row.module_code);
      map.set(key, set);
    }
    for (const [rawKey, completed] of Object.entries(progressionOverrides)) {
      const parts = rawKey.split('::');
      if (parts.length !== 3) continue;
      const [eleveId, licenceCode, moduleCode] = parts;
      const mapKey = `${eleveId}::${licenceCode}`;
      const set = map.get(mapKey) || new Set<string>();
      if (completed) set.add(moduleCode);
      else set.delete(moduleCode);
      map.set(mapKey, set);
    }
    return map;
  }, [elevesProgression, progressionOverrides]);

  async function addEleveToFormation(e: React.FormEvent) {
    e.preventDefault();
    const ident = addEleveIdentifiant.trim().toLowerCase();
    if (ident.length < 2) {
      toast.error('Indiquez un identifiant valide.');
      return;
    }
    await run(async () => {
      const res = await fetch('/api/instruction/eleves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existing_identifiant: ident,
          formation_instruction_licence: formationLicence,
          set_assignment_referent: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur ajout élève');
      setAddEleveIdentifiant('');
      setAddPanelOpen(false);
      toast.success("Élève rattaché à votre formation et ajouté à vos référents d'assignation.");
    });
  }

  async function finishFormation(eleveId: string) {
    if (!confirm('Terminer la formation de cet élève ? Le dossier PDF sera archivé et les avions temporaires retirés.')) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/eleves/${eleveId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'terminer_formation' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur fin de formation');
      toast.success(
        'Formation terminée : dossier PDF enregistré dans « DOSSIER FORMATION » et avions temporaires retirés.',
      );
    });
  }

  async function setEleveLicence(eleveId: string, licenceCode: string) {
    await run(async () => {
      const res = await fetch(`/api/instruction/eleves/${eleveId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set_licence', licence_code: licenceCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur changement licence');
      toast.success('Licence de formation mise à jour.');
    });
  }

  async function transferEleve(eleveId: string, nouvelInstructeurId: string) {
    if (!nouvelInstructeurId) return;
    await run(async () => {
      const res = await fetch(`/api/instruction/eleves/${encodeURIComponent(eleveId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'transfer_instructeur', nouvel_instructeur_id: nouvelInstructeurId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur transfert');
      setTransferPickByEleve((p) => ({ ...p, [eleveId]: '' }));
      setOpenTransferId(null);
      toast.success('Élève transféré : la progression et les notes sont conservées.');
    });
  }

  async function flushProgressionNote(
    eleveId: string,
    licenceCode: string,
    moduleCode: string,
    completedForRow: boolean,
    draftVal: string,
  ) {
    const key = progressionToggleKey(eleveId, licenceCode, moduleCode);
    const baseline = progressionNotesServer.get(key) ?? '';
    if (draftVal === baseline) {
      setNotesDraft((nd) => {
        if (!Object.prototype.hasOwnProperty.call(nd, key)) return nd;
        const next = { ...nd };
        delete next[key];
        return next;
      });
      return;
    }
    setSavingNoteKeys((s) => new Set(s).add(key));
    try {
      const res = await fetch('/api/instruction/progression', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eleve_id: eleveId,
          licence_code: licenceCode,
          module_code: moduleCode,
          completed: completedForRow,
          note: draftVal,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur enregistrement note');
      setNotesDraft((nd) => {
        const next = { ...nd };
        delete next[key];
        return next;
      });
      startTransition(() => router.refresh());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setSavingNoteKeys((s) => {
        const next = new Set(s);
        next.delete(key);
        return next;
      });
    }
  }

  async function toggleProgression(eleveId: string, licenceCode: string, moduleCode: string, completed: boolean) {
    const key = progressionToggleKey(eleveId, licenceCode, moduleCode);
    setProgressionOverrides((o) => ({ ...o, [key]: completed }));
    setSavingProgKeys((s) => new Set(s).add(key));
    try {
      const res = await fetch('/api/instruction/progression', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eleve_id: eleveId,
          licence_code: licenceCode,
          module_code: moduleCode,
          completed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur progression');
      startTransition(() => router.refresh());
    } catch (e) {
      setProgressionOverrides((o) => {
        const next = { ...o };
        delete next[key];
        return next;
      });
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setSavingProgKeys((s) => {
        const next = new Set(s);
        next.delete(key);
        return next;
      });
    }
  }

  return (
    <div className="space-y-5">
      {/* 1. Liste des élèves + bouton Ajouter un élève */}
      <section className="rounded-2xl border border-slate-800/80 bg-slate-900/70 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-500/15">
              <Users className="h-4 w-4 text-sky-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Élèves en formation <span className="text-slate-500 font-normal">({eleves.length})</span>
              </h2>
              <p className="text-xs text-slate-400">Cliquez sur un élève pour ouvrir ses modules et notes.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {eleves.length > 0 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="search"
                  className="input pl-8 py-1.5 text-xs w-48 sm:w-56"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Filtrer un élève…"
                />
              </div>
            )}
            {formationProgramsForCreate.length > 0 && (
              <button
                type="button"
                onClick={() => setAddPanelOpen((o) => !o)}
                className="btn-primary text-xs py-1.5 px-3"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Ajouter un élève
              </button>
            )}
          </div>
        </div>

        {/* Formulaire repliable : Ajouter un élève */}
        {addPanelOpen && formationProgramsForCreate.length > 0 && (
          <form
            onSubmit={addEleveToFormation}
            className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-4 space-y-3"
          >
            <p className="text-xs text-slate-300">
              Rattachez un compte <strong className="text-slate-100">existant</strong> par identifiant. Vous deviendrez son référent pour les trainings et examens.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <input
                className="input text-xs"
                value={addEleveIdentifiant}
                onChange={(e) => setAddEleveIdentifiant(e.target.value)}
                placeholder="Identifiant (ex. jean.dupont)"
                required
                minLength={2}
                autoComplete="off"
              />
              <select
                className="input text-xs"
                value={formationLicence}
                onChange={(e) => setFormationLicence(e.target.value)}
              >
                {formationProgramsForCreate.map((p) => (
                  <option key={p.licenceCode} value={p.licenceCode}>{p.label}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <button className="btn-primary flex-1 text-xs py-2" type="submit" disabled={loading}>
                  Rattacher
                </button>
                <button
                  type="button"
                  onClick={() => setAddPanelOpen(false)}
                  className="btn-secondary text-xs py-2"
                >
                  Annuler
                </button>
              </div>
            </div>
          </form>
        )}

        {eleves.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">Aucun élève rattaché pour le moment.</p>
        ) : visibleStudents.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">Aucun élève ne correspond à cette recherche.</p>
        ) : (
          <div className="space-y-2.5">
            {visibleStudents.map((e) => {
              const licenceCode = e.formation_instruction_licence || ATC_INIT_LICENCE_CODE;
              const program = programs.find((p) => p.licenceCode === licenceCode) || null;
              const key = `${e.id}::${licenceCode}`;
              const completedSet = progressionByEleve.get(key) || new Set<string>();
              const progressPct = instructionProgressPercent(program, completedSet);
              const isExpanded = expandedEleveId === e.id;
              const cands = transferCandidatesByEleve[e.id] ?? [];
              const isLoadingTransfer = Boolean(transferListLoading[e.id]);
              const isLoadedTransfer = Boolean(transferLoadedByEleve[e.id]);
              const noCandidates = isLoadedTransfer && cands.length === 0;
              const pick = (transferPickByEleve[e.id] ?? '').trim();
              const isAtcInit = isAtcInstructionProgram(e.formation_instruction_licence || '');

              return (
                <div
                  key={e.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden transition-colors hover:border-slate-700/80"
                >
                  {/* En-tête de la carte élève */}
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedEleveId((cur) => (cur === e.id ? null : e.id))}
                      className="flex items-center gap-3 text-left min-w-0 flex-1"
                    >
                      <UserAvatar identifiant={e.identifiant} photoUrl={e.photoUrl} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100 truncate">{e.identifiant}</span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                              e.formation_instruction_active
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {e.formation_instruction_active ? 'Active' : 'Terminée'}
                          </span>
                          {program && (
                            <span className="text-xs text-slate-400">{program.label}</span>
                          )}
                        </div>
                        {program && (
                          <div className="mt-1.5 flex items-center gap-2.5 max-w-xs">
                            <div className="h-1.5 flex-1 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-semibold text-emerald-400 tabular-nums">
                              {progressPct}%
                            </span>
                          </div>
                        )}
                      </div>
                      <ChevronDown
                        className={`h-4 w-4 text-slate-500 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {/* Actions rapides */}
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Parcours de l'élève"
                        className="input py-1.5 text-xs w-auto"
                        value={licenceCode}
                        onChange={(ev) => setEleveLicence(e.id, ev.target.value)}
                        disabled={loading}
                      >
                        {formationProgramsForCreate.map((p) => (
                          <option key={p.licenceCode} value={p.licenceCode}>{p.label}</option>
                        ))}
                      </select>

                      {e.formation_instruction_active && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenTransferId((cur) => (cur === e.id ? null : e.id));
                              if (!isLoadedTransfer && !isLoadingTransfer) void loadTransferCandidates(e.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 transition-colors"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            Transférer
                          </button>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => finishFormation(e.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Terminer
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Panneau transfert repliable */}
                  {e.formation_instruction_active && openTransferId === e.id && (
                    <div className="border-t border-slate-800 bg-slate-900/50 px-4 py-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          className="input flex-1 min-w-[12rem] text-xs py-1.5"
                          value={transferPickByEleve[e.id] ?? ''}
                          onChange={(ev) => setTransferPickByEleve((p) => ({ ...p, [e.id]: ev.target.value }))}
                          disabled={loading || isLoadingTransfer || noCandidates}
                        >
                          <option value="">
                            {isLoadingTransfer
                              ? 'Chargement…'
                              : noCandidates
                                ? 'Aucun autre instructeur éligible'
                                : '— Choisir le nouvel instructeur —'}
                          </option>
                          {cands.map((c) => (
                            <option key={c.id} value={c.id}>{c.identifiant}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn-primary text-xs py-1.5 px-3"
                          disabled={loading || !pick || isLoadingTransfer || noCandidates}
                          onClick={() => transferEleve(e.id, pick)}
                        >
                          Confirmer le transfert
                        </button>
                      </div>
                      {noCandidates && (
                        <p className="text-xs text-amber-400">
                          Vous êtes le seul {isAtcInit ? 'ATC FI' : 'FI / instructeur'} disponible.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Détail des modules & notes (déplié au clic) */}
                  {isExpanded && program && (
                    <div className="border-t border-slate-800 bg-slate-900/30 p-4 space-y-2.5">
                      <p className="text-xs text-slate-500">
                        Cochez les modules validés. Les notes sont enregistrées automatiquement à la sortie du champ.
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {program.modules.map((m) => {
                          const checked = completedSet.has(m.code);
                          const nk = progressionToggleKey(e.id, licenceCode, m.code);
                          const noteVal = Object.prototype.hasOwnProperty.call(notesDraft, nk)
                            ? (notesDraft[nk] ?? '')
                            : progressionNotesServer.get(nk) ?? '';
                          return (
                            <div
                              key={m.code}
                              className={`space-y-2 rounded-xl border p-3 ${
                                checked ? 'border-emerald-500/25 bg-emerald-500/5' : 'border-slate-800 bg-slate-950/40'
                              }`}
                            >
                              <label className="flex items-start gap-2.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  className="mt-0.5 rounded border-slate-600"
                                  checked={checked}
                                  onChange={(ev) => toggleProgression(e.id, licenceCode, m.code, ev.target.checked)}
                                  disabled={loading || savingProgKeys.has(nk)}
                                />
                                <span className={`text-xs font-medium ${checked ? 'text-emerald-200' : 'text-slate-200'}`}>
                                  {m.code} — {m.title}
                                </span>
                              </label>
                              <textarea
                                className="input text-xs min-h-[3.25rem] w-full resize-y py-1.5"
                                placeholder="Note instructeur (optionnel)…"
                                rows={2}
                                value={noteVal}
                                onChange={(ev) => setNotesDraft((nd) => ({ ...nd, [nk]: ev.target.value }))}
                                onBlur={(ev) => void flushProgressionNote(e.id, licenceCode, m.code, checked, ev.target.value)}
                                disabled={loading || savingNoteKeys.has(nk)}
                              />
                              {savingNoteKeys.has(nk) && (
                                <p className="text-[11px] text-slate-500">Enregistrement…</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Section Référents */}
      {eleves.some((e) => e.formation_instruction_active) && <ReferentsSection eleves={eleves} />}
    </div>
  );
}
