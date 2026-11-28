'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { GripVertical, Plane, Plus, RotateCcw } from 'lucide-react';
import type { StripData } from '@/components/FlightStrip';

export type NatCourse = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST';

export interface NatTrackDef {
  id: string;
  name: string;
  course: NatCourse;
  p1: string;
  p2: string;
  p3?: string; // Absent sur NAT TRACK G (point unique fusionné 30N01E)
  p4: string;
}

export const NAT_TRACKS: NatTrackDef[] = [
  { id: 'A', name: 'NAT TRACK A', course: 'NORTH', p1: 'ENDER', p2: '32N13W', p3: '35N12W', p4: 'TUDEP' },
  { id: 'B', name: 'NAT TRACK B', course: 'SOUTH', p1: 'REDNR', p2: '35N10W', p3: '32N11W', p4: 'ENDER' },
  { id: 'C', name: 'NAT TRACK C', course: 'NORTH', p1: 'KENED', p2: '31N09W', p3: '35N07W', p4: 'JOOPY' },
  { id: 'D', name: 'NAT TRACK D', course: 'NORTH', p1: 'KENED', p2: '31N07W', p3: '35N05W', p4: 'ALLRY' },
  { id: 'E', name: 'NAT TRACK E', course: 'SOUTH', p1: 'STRAX', p2: '35N03W', p3: '31N05W', p4: 'KENED' },
  { id: 'F', name: 'NAT TRACK F', course: 'EAST',  p1: 'SETHR', p2: '30N02W', p3: '35N02E', p4: 'TALIS' },
  { id: 'G', name: 'NAT TRACK G', course: 'WEST',  p1: 'CAMEL', p2: '30N01E',               p4: 'SETHR' },
  { id: 'H', name: 'NAT TRACK H', course: 'EAST',  p1: 'SETHR', p2: '20N00W', p3: '29N03E', p4: 'CYRIL' },
  { id: 'I', name: 'NAT TRACK I', course: 'WEST',  p1: 'CYRIL', p2: '27N05E', p3: '25N02E', p4: 'ATPEV' },
  { id: 'J', name: 'NAT TRACK J', course: 'EAST',  p1: 'ATPEV', p2: '24N02E', p3: '25N05E', p4: '26N10E' },
  { id: 'K', name: 'NAT TRACK K', course: 'WEST',  p1: '25N10E', p2: '24N05E', p3: '23N02E', p4: 'ATPEV' },
  { id: 'L', name: 'NAT TRACK L', course: 'EAST',  p1: 'JAMSI', p2: '22N02E', p3: '23N05E', p4: '24N10E' },
];

type SlotKey = 'COURSE' | 'P1' | 'P2' | 'P3' | 'P4';

interface FlightPlacement {
  trackId: string;
  slot: SlotKey;
  fl?: string;
  selcal?: string;
}

const COURSE_THEME: Record<NatCourse, { rowBg: string; border: string; badge: string; text: string }> = {
  NORTH: {
    rowBg: 'bg-sky-950/55',
    border: 'border-sky-700/60',
    badge: 'bg-sky-500/20 text-sky-200 border-sky-400/50',
    text: 'text-sky-100',
  },
  SOUTH: {
    rowBg: 'bg-fuchsia-950/50',
    border: 'border-fuchsia-700/60',
    badge: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/50',
    text: 'text-fuchsia-100',
  },
  EAST: {
    rowBg: 'bg-amber-950/50',
    border: 'border-amber-700/60',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/50',
    text: 'text-amber-100',
  },
  WEST: {
    rowBg: 'bg-emerald-950/50',
    border: 'border-emerald-700/60',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50',
    text: 'text-emerald-100',
  },
};

function formatAltitude(raw?: string | null): string {
  if (!raw) return '---';
  const clean = String(raw).trim().toUpperCase();
  if (!clean) return '---';
  if (clean.startsWith('FL') || clean.startsWith('A')) return clean;
  const num = Number(clean);
  if (!Number.isNaN(num)) {
    if (num >= 10000) return `FL${Math.round(num / 100)}`;
    if (num >= 100 && num < 1000) return `FL${num}`;
  }
  return clean;
}

function extractSelcalFromStrip(strip?: StripData): string | undefined {
  if (!strip) return undefined;
  const haystack = [
    strip.strip_note_1,
    strip.strip_note_2,
    strip.strip_note_3,
    strip.instructions_atc,
    strip.strip_pilote_text,
    strip.intentions_vol,
  ]
    .filter(Boolean)
    .join(' ')
    .toUpperCase();
  const match = haystack.match(/\b([A-S]{2}-[A-S]{2})\b/);
  return match ? match[1] : undefined;
}

export interface NatTracksBoardProps {
  strips?: StripData[];
  activeFlights?: { callsign: string; route?: string | null; fl?: string | null; selcal?: string | null }[];
}

export default function NatTracksBoard({ strips = [], activeFlights = [] }: NatTracksBoardProps) {
  const [placements, setPlacements] = useState<Record<string, FlightPlacement>>({});
  const [cpdlcSelcalMap, setCpdlcSelcalMap] = useState<Record<string, string>>({});
  const [cpdlcFlMap, setCpdlcFlMap] = useState<Record<string, string>>({});
  const [draggedCallsign, setDraggedCallsign] = useState<string | null>(null);
  const [dragOverCell, setDragOverCell] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<{ trackId: string; slot: SlotKey; label: string } | null>(null);
  const [manualCallsign, setManualCallsign] = useState('');
  const [tmi, setTmi] = useState(() => {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
    const day = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
    return String(day).padStart(3, '0');
  });

  // Synchronise les SELCAL et FL depuis l'inbox CPDLC IZOC (logons + clairances)
  const fetchCpdlcMeta = useCallback(async () => {
    try {
      const res = await fetch('/api/cpdlc?station=IZOC', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const msgs = Array.isArray(data.messages) ? data.messages : [];
      const nextSelcal: Record<string, string> = {};
      const nextFl: Record<string, string> = {};
      for (const m of [...msgs].reverse()) {
        const text = String(m.text || '').toUpperCase();
        const flight = String(String(m.from || '').startsWith('IZOC') ? m.to : m.from)
          .toUpperCase()
          .trim();
        if (!flight || flight.startsWith('IZOC') || flight === 'ALL') continue;
        const sc = text.match(/SELCAL\s+([A-S]{2}-[A-S]{2})/);
        if (sc) nextSelcal[flight] = sc[1];
        const fl = text.match(/\bFL\s*(\d{3})\b/);
        if (fl) nextFl[flight] = `FL${fl[1]}`;
      }
      setCpdlcSelcalMap(nextSelcal);
      setCpdlcFlMap(nextFl);
    } catch {
      /* silencieux */
    }
  }, []);

  useEffect(() => {
    void fetchCpdlcMeta();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void fetchCpdlcMeta();
    }, 10_000);
    return () => clearInterval(timer);
  }, [fetchCpdlcMeta]);

  // Index des infos par callsign (strips + activeFlights + CPDLC)
  const flightInfoByCallsign = useMemo(() => {
    const map: Record<string, { callsign: string; fl: string; selcal?: string; route?: string; strip?: StripData }> = {};
    for (const f of activeFlights) {
      const cs = f.callsign.toUpperCase().trim();
      if (!cs) continue;
      map[cs] = {
        callsign: cs,
        fl: formatAltitude(f.fl),
        selcal: f.selcal?.toUpperCase() || undefined,
        route: f.route || undefined,
      };
    }
    for (const s of strips) {
      const cs = s.numero_vol.toUpperCase().trim();
      if (!cs) continue;
      map[cs] = {
        callsign: cs,
        fl: formatAltitude(s.strip_fl || s.niveau_croisiere || map[cs]?.fl),
        selcal: extractSelcalFromStrip(s) || map[cs]?.selcal,
        route: s.strip_route || s.route_ifr || map[cs]?.route,
        strip: s,
      };
    }
    for (const cs of Object.keys(cpdlcSelcalMap)) {
      if (!map[cs]) map[cs] = { callsign: cs, fl: '---' };
      map[cs].selcal = cpdlcSelcalMap[cs];
    }
    for (const cs of Object.keys(cpdlcFlMap)) {
      if (!map[cs]) map[cs] = { callsign: cs, fl: cpdlcFlMap[cs] };
      else if (map[cs].fl === '---') map[cs].fl = cpdlcFlMap[cs];
    }
    return map;
  }, [strips, activeFlights, cpdlcSelcalMap, cpdlcFlMap]);

  // Strips non encore posés dans le tableau NAT (file d'attente océanique en bas)
  const stagingStrips = useMemo(() => {
    return strips.filter(s => {
      const cs = s.numero_vol.toUpperCase().trim();
      return cs && !placements[cs];
    });
  }, [strips, placements]);

  function placeFlight(callsign: string, trackId: string, slot: SlotKey) {
    const clean = callsign.toUpperCase().trim();
    if (!clean) return;
    const meta = flightInfoByCallsign[clean];
    setPlacements(prev => ({
      ...prev,
      [clean]: {
        trackId,
        slot,
        fl: meta?.fl && meta.fl !== '---' ? meta.fl : prev[clean]?.fl,
        selcal: meta?.selcal || prev[clean]?.selcal,
      },
    }));
    setPickerTarget(null);
    setManualCallsign('');
  }

  function advanceFlight(callsign: string, track: NatTrackDef, currentSlot: SlotKey) {
    const order: SlotKey[] = track.p3 ? ['COURSE', 'P1', 'P2', 'P3', 'P4'] : ['COURSE', 'P1', 'P2', 'P4'];
    const idx = order.indexOf(currentSlot);
    if (idx === -1 || idx >= order.length - 1) return;
    placeFlight(callsign, track.id, order[idx + 1]);
  }

  function removeFlight(callsign: string) {
    setPlacements(prev => {
      const next = { ...prev };
      delete next[callsign];
      return next;
    });
  }

  function handleDragStart(e: React.DragEvent, callsign: string) {
    const clean = callsign.toUpperCase().trim();
    setDraggedCallsign(clean);
    e.dataTransfer.setData('text/plain', clean);
    e.dataTransfer.setData('application/x-nat-flight', clean);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleDropOnCell(e: React.DragEvent, trackId: string, slot: SlotKey) {
    e.preventDefault();
    setDragOverCell(null);
    const cs =
      e.dataTransfer.getData('application/x-nat-flight') ||
      e.dataTransfer.getData('text/plain') ||
      draggedCallsign ||
      '';
    setDraggedCallsign(null);
    if (cs) placeFlight(cs, trackId, slot);
  }

  function handleDropOnStaging(e: React.DragEvent) {
    e.preventDefault();
    setDragOverCell(null);
    const cs =
      e.dataTransfer.getData('application/x-nat-flight') ||
      e.dataTransfer.getData('text/plain') ||
      draggedCallsign ||
      '';
    setDraggedCallsign(null);
    if (cs) removeFlight(cs.toUpperCase().trim());
  }

  function renderCellFlights(track: NatTrackDef, slot: SlotKey, pointLabel: string) {
    const flights = Object.entries(placements).filter(
      ([, p]) => p.trackId === track.id && p.slot === slot,
    );

    return (
      <div className="mt-1 flex min-h-[28px] flex-wrap items-center justify-center gap-1">
        {flights.map(([cs, info]) => {
          const liveMeta = flightInfoByCallsign[cs];
          const selcal = liveMeta?.selcal || info.selcal;
          const fl = liveMeta?.fl && liveMeta.fl !== '---' ? liveMeta.fl : info.fl || '---';

          return (
            <div
              key={cs}
              draggable
              onDragStart={e => handleDragStart(e, cs)}
              onDragEnd={() => {
                setDraggedCallsign(null);
                setDragOverCell(null);
              }}
              title="Glisser-déposer vers un autre point ou vers la file d'attente"
              className="inline-flex cursor-grab items-center gap-1.5 rounded border border-cyan-400/50 bg-slate-950/95 px-2 py-0.5 font-mono text-[11px] text-white shadow-md active:cursor-grabbing"
            >
              <GripVertical size={10} className="text-slate-500 shrink-0" />
              <span className="font-extrabold tracking-wide text-white">{cs}</span>
              {selcal && (
                <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-300 border border-amber-400/30">
                  {selcal}
                </span>
              )}
              <span className="text-[10px] font-semibold text-cyan-300">{fl}</span>
              {slot !== 'P4' && (
                <button
                  type="button"
                  onClick={() => advanceFlight(cs, track, slot)}
                  title="Avancer au point suivant"
                  className="rounded px-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/20"
                >
                  →
                </button>
              )}
              <button
                type="button"
                onClick={() => removeFlight(cs)}
                title="Renvoyer dans la file d'attente"
                className="rounded px-0.5 text-[10px] text-slate-400 hover:text-red-300"
              >
                ×
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => setPickerTarget({ trackId: track.id, slot, label: `${track.name} · ${pointLabel}` })}
          title={`Placer un vol sur ${track.name} (${pointLabel})`}
          className="inline-flex h-5 w-5 items-center justify-center rounded border border-white/15 bg-black/30 text-white/50 transition hover:border-white/50 hover:text-white"
        >
          <Plus size={11} />
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-2">
      {/* Tableau NAT TRACKS A à L */}
      <div className="flex flex-1 min-h-0 w-full flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-cyan-200">
              <Plane size={13} /> IZOC OCEANIC · NAT TRACKS
            </span>
            <label className="flex items-center gap-1.5 font-mono text-xs text-slate-300">
              <span>TMI</span>
              <input
                type="text"
                maxLength={3}
                value={tmi}
                onChange={e => setTmi(e.target.value.replace(/\D/g, ''))}
                className="w-12 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-center font-mono text-xs font-bold text-amber-300 focus:border-cyan-400 focus:outline-none"
              />
            </label>
            <span className="hidden font-mono text-[11px] text-slate-400 md:inline">
              HF GUARD 136.750 MHz · GLISSER UN STRIP SUR UN POINT
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="rounded border border-sky-500/40 bg-sky-950/70 px-1.5 py-0.5 font-mono text-sky-200">NORTH</span>
            <span className="rounded border border-fuchsia-500/40 bg-fuchsia-950/70 px-1.5 py-0.5 font-mono text-fuchsia-200">SOUTH</span>
            <span className="rounded border border-amber-500/40 bg-amber-950/70 px-1.5 py-0.5 font-mono text-amber-200">EAST</span>
            <span className="rounded border border-emerald-500/40 bg-emerald-950/70 px-1.5 py-0.5 font-mono text-emerald-200">WEST</span>
            {Object.keys(placements).length > 0 && (
              <button
                type="button"
                onClick={() => setPlacements({})}
                title="Renvoyer tous les mini-strips dans la file d'attente"
                className="ml-1 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700"
              >
                <RotateCcw size={11} /> RESET
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[680px] border-collapse font-mono text-xs">
            <thead className="sticky top-0 z-10 bg-slate-900 text-[11px] tracking-wider text-slate-300 shadow-sm">
              <tr>
                <th className="w-[15%] border border-slate-700/80 px-2 py-2 text-left font-bold">TRACK NAMES</th>
                <th className="w-[13%] border border-slate-700/80 px-2 py-2 text-center font-bold">TRACK COURSE</th>
                <th className="w-[18%] border border-slate-700/80 px-2 py-2 text-center font-bold">P1</th>
                <th className="w-[18%] border border-slate-700/80 px-2 py-2 text-center font-bold">P2</th>
                <th className="w-[18%] border border-slate-700/80 px-2 py-2 text-center font-bold">P3</th>
                <th className="w-[18%] border border-slate-700/80 px-2 py-2 text-center font-bold">P4</th>
              </tr>
            </thead>
            <tbody>
              {NAT_TRACKS.map(track => {
                const theme = COURSE_THEME[track.course];
                const cellProps = (slot: SlotKey) => {
                  const key = `${track.id}:${slot}`;
                  const isOver = dragOverCell === key;
                  return {
                    onDragOver: (e: React.DragEvent) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverCell !== key) setDragOverCell(key);
                    },
                    onDragLeave: () => {
                      if (dragOverCell === key) setDragOverCell(null);
                    },
                    onDrop: (e: React.DropEvent) => handleDropOnCell(e, track.id, slot),
                    className={`border ${theme.border} px-2 py-1.5 text-center align-top transition-colors ${
                      isOver ? 'ring-2 ring-inset ring-cyan-400 bg-cyan-500/20' : ''
                    }`,
                  };
                };

                return (
                  <tr key={track.id} className={`${theme.rowBg}`}>
                    <td className={`border ${theme.border} px-2.5 py-2 align-middle font-bold tracking-wide text-white`}>
                      {track.name}
                    </td>

                    <td {...cellProps('COURSE')}>
                      <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-bold tracking-wider ${theme.badge}`}>
                        {track.course}
                      </span>
                      {renderCellFlights(track, 'COURSE', track.course)}
                    </td>

                    <td {...cellProps('P1')}>
                      <div className={`font-bold tracking-wider ${theme.text}`}>{track.p1}</div>
                      {renderCellFlights(track, 'P1', track.p1)}
                    </td>

                    {track.p3 ? (
                      <>
                        <td {...cellProps('P2')}>
                          <div className={`font-bold tracking-wider ${theme.text}`}>{track.p2}</div>
                          {renderCellFlights(track, 'P2', track.p2)}
                        </td>
                        <td {...cellProps('P3')}>
                          <div className={`font-bold tracking-wider ${theme.text}`}>{track.p3}</div>
                          {renderCellFlights(track, 'P3', track.p3)}
                        </td>
                      </>
                    ) : (
                      <td colSpan={2} {...cellProps('P2')}>
                        <div className={`font-bold tracking-wider ${theme.text}`}>{track.p2}</div>
                        {renderCellFlights(track, 'P2', track.p2)}
                      </td>
                    )}

                    <td {...cellProps('P4')}>
                      <div className={`font-bold tracking-wider ${theme.text}`}>{track.p4}</div>
                      {renderCellFlights(track, 'P4', track.p4)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* File d'attente océanique compacte (remplace SOL / DÉPART / ARRIVÉE) */}
      <div
        onDragOver={e => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (dragOverCell !== 'STAGING') setDragOverCell('STAGING');
        }}
        onDragLeave={() => {
          if (dragOverCell === 'STAGING') setDragOverCell(null);
        }}
        onDrop={handleDropOnStaging}
        className={`shrink-0 rounded-xl border px-3 py-2 transition-colors ${
          dragOverCell === 'STAGING'
            ? 'border-cyan-400 bg-cyan-950/30'
            : 'border-slate-700/80 bg-slate-900/85'
        }`}
      >
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-mono">
          <span className="font-bold uppercase tracking-wider text-slate-300">
            STRIPS OCÉANIQUES EN ATTENTE ({stagingStrips.length})
          </span>
          <span className="text-slate-400">Glisser un strip vers une case P1–P4 du tableau</span>
        </div>

        {stagingStrips.length === 0 ? (
          <p className="py-1 font-mono text-xs text-slate-500">
            Aucun strip en attente — déposez un mini-strip ici pour le retirer d&apos;une Track.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {stagingStrips.map(strip => {
              const cs = strip.numero_vol.toUpperCase().trim();
              const meta = flightInfoByCallsign[cs];
              const selcal = meta?.selcal;
              const fl = meta?.fl || '---';

              return (
                <div
                  key={strip.id}
                  draggable
                  onDragStart={e => handleDragStart(e, cs)}
                  onDragEnd={() => {
                    setDraggedCallsign(null);
                    setDragOverCell(null);
                  }}
                  className="inline-flex cursor-grab items-center gap-2 rounded-lg border border-sky-500/40 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white shadow hover:border-cyan-400 active:cursor-grabbing"
                >
                  <GripVertical size={13} className="text-slate-500" />
                  <span className="font-extrabold tracking-wide text-white">{cs}</span>
                  {selcal && (
                    <span className="rounded border border-amber-400/40 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      {selcal}
                    </span>
                  )}
                  <span className="text-xs font-semibold text-cyan-300">{fl}</span>
                  {strip.aeroport_depart && strip.aeroport_arrivee && (
                    <span className="text-[10px] text-slate-400">
                      {strip.aeroport_depart}→{strip.aeroport_arrivee}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Popover rapide pour placer un vol au clic */}
      {pickerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setPickerTarget(null)}>
          <div
            className="w-full max-w-xs rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-cyan-300">{pickerTarget.label}</span>
              <button type="button" onClick={() => setPickerTarget(null)} className="text-slate-400 hover:text-white">
                ×
              </button>
            </div>

            {Object.keys(flightInfoByCallsign).length > 0 && (
              <div className="mb-3">
                <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">Vols actifs</p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.keys(flightInfoByCallsign).sort().map(cs => (
                    <button
                      key={cs}
                      type="button"
                      onClick={() => placeFlight(cs, pickerTarget.trackId, pickerTarget.slot)}
                      className="rounded border border-cyan-500/40 bg-cyan-950/60 px-2 py-1 font-mono text-xs font-bold text-cyan-200 hover:bg-cyan-800/60"
                    >
                      {cs}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={e => {
                e.preventDefault();
                placeFlight(manualCallsign, pickerTarget.trackId, pickerTarget.slot);
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                autoFocus
                placeholder="Indicatif (ex: DLH5238)"
                value={manualCallsign}
                onChange={e => setManualCallsign(e.target.value.toUpperCase())}
                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs uppercase text-white focus:border-cyan-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded bg-cyan-600 px-3 py-1.5 font-mono text-xs font-bold text-slate-950 hover:bg-cyan-500"
              >
                OK
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
