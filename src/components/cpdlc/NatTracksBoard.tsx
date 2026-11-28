'use client';

import { useMemo, useState } from 'react';
import { Plane, Plus, RotateCcw, Send, X } from 'lucide-react';
import type { CpdlcMessage } from '@/lib/cpdlc/types';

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
  mach?: string;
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

export interface NatTracksBoardProps {
  messages?: CpdlcMessage[];
  activeCallsigns?: string[];
  onSelectTrackForClearance?: (track: NatTrackDef, routeString: string) => void;
  onSelectAircraft?: (callsign: string) => void;
}

export default function NatTracksBoard({
  messages = [],
  activeCallsigns = [],
  onSelectTrackForClearance,
  onSelectAircraft,
}: NatTracksBoardProps) {
  const [manualPlacements, setManualPlacements] = useState<Record<string, FlightPlacement>>({});
  const [hiddenFlights, setHiddenFlights] = useState<Record<string, boolean>>({});
  const [pickerTarget, setPickerTarget] = useState<{ trackId: string; slot: SlotKey; label: string } | null>(null);
  const [manualCallsign, setManualCallsign] = useState('');
  const [tmi, setTmi] = useState(() => {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
    const day = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
    return String(day).padStart(3, '0');
  });

  // Détection automatique des vols depuis les messages CPDLC (clairances + position reports)
  const autoPlacements = useMemo(() => {
    const map: Record<string, FlightPlacement> = {};
    const ordered = [...messages].reverse();

    for (const msg of ordered) {
      const text = (msg.text || '').toUpperCase();
      const flight = (msg.from.startsWith('IZOC') ? msg.to : msg.from).toUpperCase().trim();
      if (!flight || flight.startsWith('IZOC') || flight === 'ALL') continue;

      const flMatch = text.match(/\bFL\s*(\d{3})\b/);
      const machMatch = text.match(/\bM(?:ACH)?\s*(0?\.\d{2})\b/);

      // 1. Détection explicite d'une NAT TRACK (ex: "NAT TRACK C" ou "TRACK C")
      const trackMatch = text.match(/\b(?:NAT\s+)?TRACK\s+([A-L])\b/);
      if (trackMatch) {
        const track = NAT_TRACKS.find(t => t.id === trackMatch[1]);
        if (track) {
          map[flight] = {
            trackId: track.id,
            slot: map[flight]?.trackId === track.id ? map[flight].slot : 'COURSE',
            fl: flMatch ? `FL${flMatch[1]}` : map[flight]?.fl,
            mach: machMatch ? `M${machMatch[1].startsWith('.') ? '0' + machMatch[1] : machMatch[1]}` : map[flight]?.mach,
          };
        }
      }

      // 2. Détection d'un point de passage précis (POS / AT / OVER)
      for (const track of NAT_TRACKS) {
        const points: { key: SlotKey; code: string }[] = [
          { key: 'P1', code: track.p1 },
          { key: 'P2', code: track.p2 },
          ...(track.p3 ? [{ key: 'P3' as SlotKey, code: track.p3 }] : []),
          { key: 'P4', code: track.p4 },
        ];
        for (const pt of points) {
          if (new RegExp(`\\b${pt.code}\\b`).test(text)) {
            if (!map[flight] || map[flight].trackId === track.id) {
              map[flight] = {
                trackId: track.id,
                slot: pt.key,
                fl: flMatch ? `FL${flMatch[1]}` : map[flight]?.fl,
                mach: machMatch ? `M${machMatch[1].startsWith('.') ? '0' + machMatch[1] : machMatch[1]}` : map[flight]?.mach,
              };
            }
          }
        }
      }
    }
    return map;
  }, [messages]);

  const effectivePlacements = useMemo(() => {
    const merged: Record<string, FlightPlacement> = { ...autoPlacements, ...manualPlacements };
    for (const cs of Object.keys(hiddenFlights)) {
      if (hiddenFlights[cs]) delete merged[cs];
    }
    return merged;
  }, [autoPlacements, manualPlacements, hiddenFlights]);

  const allKnownCallsigns = useMemo(() => {
    const set = new Set<string>(activeCallsigns.map(c => c.toUpperCase()));
    for (const msg of messages) {
      const f = (msg.from.startsWith('IZOC') ? msg.to : msg.from).toUpperCase().trim();
      if (f && !f.startsWith('IZOC')) set.add(f);
    }
    return Array.from(set).sort();
  }, [activeCallsigns, messages]);

  function placeFlight(callsign: string, trackId: string, slot: SlotKey) {
    const clean = callsign.toUpperCase().trim();
    if (!clean) return;
    setHiddenFlights(prev => ({ ...prev, [clean]: false }));
    setManualPlacements(prev => ({
      ...prev,
      [clean]: {
        trackId,
        slot,
        fl: prev[clean]?.fl ?? autoPlacements[clean]?.fl,
        mach: prev[clean]?.mach ?? autoPlacements[clean]?.mach,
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
    setHiddenFlights(prev => ({ ...prev, [callsign]: true }));
    setManualPlacements(prev => {
      const next = { ...prev };
      delete next[callsign];
      return next;
    });
  }

  function renderCellFlights(track: NatTrackDef, slot: SlotKey, pointLabel: string) {
    const flights = Object.entries(effectivePlacements).filter(
      ([, p]) => p.trackId === track.id && p.slot === slot,
    );

    return (
      <div className="mt-1.5 flex min-h-[26px] flex-wrap items-center justify-center gap-1">
        {flights.map(([cs, info]) => (
          <span
            key={cs}
            className="group inline-flex items-center gap-1 rounded border border-white/25 bg-slate-950/90 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white shadow-sm"
          >
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onSelectAircraft?.(cs);
              }}
              title="Ouvrir les actions CPDLC / SELCAL pour ce vol"
              className="hover:text-cyan-300"
            >
              {cs}
              {info.fl ? <span className="ml-1 text-[9px] font-normal text-slate-300">{info.fl}</span> : null}
            </button>
            {slot !== 'P4' && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  advanceFlight(cs, track, slot);
                }}
                title="Avancer au point suivant"
                className="rounded px-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/20"
              >
                →
              </button>
            )}
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                removeFlight(cs);
              }}
              title="Retirer de la Track"
              className="rounded px-0.5 text-[10px] text-slate-400 hover:text-red-300"
            >
              ×
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={() => setPickerTarget({ trackId: track.id, slot, label: `${track.name} · ${pointLabel}` })}
          title={`Placer un vol sur ${track.name} (${pointLabel})`}
          className="inline-flex h-5 w-5 items-center justify-center rounded border border-white/10 bg-black/25 text-white/40 opacity-0 transition group-hover/cell:opacity-100 hover:border-white/40 hover:text-white"
        >
          <Plus size={11} />
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-2xl">
      {/* Barre supérieure IZOC NAT TRACKS */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2">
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
            HF GUARD 136.750 MHz
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="rounded border border-sky-500/40 bg-sky-950/70 px-1.5 py-0.5 font-mono text-sky-200">NORTH</span>
          <span className="rounded border border-fuchsia-500/40 bg-fuchsia-950/70 px-1.5 py-0.5 font-mono text-fuchsia-200">SOUTH</span>
          <span className="rounded border border-amber-500/40 bg-amber-950/70 px-1.5 py-0.5 font-mono text-amber-200">EAST</span>
          <span className="rounded border border-emerald-500/40 bg-emerald-950/70 px-1.5 py-0.5 font-mono text-emerald-200">WEST</span>
          {Object.keys(manualPlacements).length > 0 && (
            <button
              type="button"
              onClick={() => {
                setManualPlacements({});
                setHiddenFlights({});
              }}
              title="Réinitialiser les placements manuels"
              className="ml-1 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700"
            >
              <RotateCcw size={11} /> RESET
            </button>
          )}
        </div>
      </div>

      {/* Tableau NAT TRACKS A à L */}
      <div className="flex-1 overflow-auto">
        <table className="w-full min-w-[680px] border-collapse font-mono text-xs">
          <thead className="sticky top-0 z-10 bg-slate-900 text-[11px] tracking-wider text-slate-300 shadow-sm">
            <tr>
              <th className="w-[16%] border border-slate-700/80 px-2 py-2 text-left font-bold">TRACK NAMES</th>
              <th className="w-[14%] border border-slate-700/80 px-2 py-2 text-center font-bold">TRACK COURSE</th>
              <th className="w-[17.5%] border border-slate-700/80 px-2 py-2 text-center font-bold">P1</th>
              <th className="w-[17.5%] border border-slate-700/80 px-2 py-2 text-center font-bold">P2</th>
              <th className="w-[17.5%] border border-slate-700/80 px-2 py-2 text-center font-bold">P3</th>
              <th className="w-[17.5%] border border-slate-700/80 px-2 py-2 text-center font-bold">P4</th>
            </tr>
          </thead>
          <tbody>
            {NAT_TRACKS.map(track => {
              const theme = COURSE_THEME[track.course];
              const routeString = [track.p1, track.p2, track.p3, track.p4].filter(Boolean).join(' ');

              return (
                <tr key={track.id} className={`${theme.rowBg} transition-colors hover:brightness-110`}>
                  {/* TRACK NAME */}
                  <td className={`border ${theme.border} px-2.5 py-2 align-middle`}>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold tracking-wide text-white">{track.name}</span>
                      {onSelectTrackForClearance && (
                        <button
                          type="button"
                          onClick={() => onSelectTrackForClearance(track, routeString)}
                          title={`Utiliser ${track.name} (${routeString}) pour une clairance`}
                          className="rounded border border-white/20 bg-slate-950/70 px-1.5 py-0.5 text-[10px] text-cyan-200 hover:border-cyan-400 hover:bg-cyan-950"
                        >
                          <Send size={10} />
                        </button>
                      )}
                    </div>
                  </td>

                  {/* TRACK COURSE */}
                  <td className={`group/cell border ${theme.border} px-2 py-1.5 text-center align-top`}>
                    <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-bold tracking-wider ${theme.badge}`}>
                      {track.course}
                    </span>
                    {renderCellFlights(track, 'COURSE', track.course)}
                  </td>

                  {/* P1 */}
                  <td className={`group/cell border ${theme.border} px-2 py-1.5 text-center align-top`}>
                    <div className={`font-bold tracking-wider ${theme.text}`}>{track.p1}</div>
                    {renderCellFlights(track, 'P1', track.p1)}
                  </td>

                  {/* P2 (ou cellule unique fusionnée P2+P3 pour NAT TRACK G) */}
                  {track.p3 ? (
                    <>
                      <td className={`group/cell border ${theme.border} px-2 py-1.5 text-center align-top`}>
                        <div className={`font-bold tracking-wider ${theme.text}`}>{track.p2}</div>
                        {renderCellFlights(track, 'P2', track.p2)}
                      </td>
                      <td className={`group/cell border ${theme.border} px-2 py-1.5 text-center align-top`}>
                        <div className={`font-bold tracking-wider ${theme.text}`}>{track.p3}</div>
                        {renderCellFlights(track, 'P3', track.p3)}
                      </td>
                    </>
                  ) : (
                    <td colSpan={2} className={`group/cell border ${theme.border} px-2 py-1.5 text-center align-top`}>
                      <div className={`font-bold tracking-wider ${theme.text}`}>{track.p2}</div>
                      {renderCellFlights(track, 'P2', track.p2)}
                    </td>
                  )}

                  {/* P4 */}
                  <td className={`group/cell border ${theme.border} px-2 py-1.5 text-center align-top`}>
                    <div className={`font-bold tracking-wider ${theme.text}`}>{track.p4}</div>
                    {renderCellFlights(track, 'P4', track.p4)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Popover rapide pour placer un vol sur un point */}
      {pickerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setPickerTarget(null)}>
          <div
            className="w-full max-w-xs rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-cyan-300">{pickerTarget.label}</span>
              <button type="button" onClick={() => setPickerTarget(null)} className="text-slate-400 hover:text-white">
                <X size={15} />
              </button>
            </div>

            {allKnownCallsigns.length > 0 && (
              <div className="mb-3">
                <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">Vols connectés</p>
                <div className="flex flex-wrap gap-1.5">
                  {allKnownCallsigns.map(cs => (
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
