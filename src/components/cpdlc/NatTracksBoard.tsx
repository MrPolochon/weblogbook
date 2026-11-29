'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRight, GripVertical, Loader2, Plane, Plus, RotateCcw, Trash2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import type { StripData } from '@/components/FlightStrip';
import type { OnlineSession } from '@/components/FlightStripBoardWrapper';

export type NatCourse = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST';

export interface NatTrackDef {
  id: string;
  name: string;
  course: NatCourse;
  oca: 'BARTHELEMY' | 'SKOPELOS';
  p1: string;
  p2: string;
  p3?: string; // Absent sur NAT TRACK G (point unique fusionné 30N01E)
  p4: string;
}

export const NAT_TRACKS: NatTrackDef[] = [
  { id: 'A', name: 'NAT TRACK A', course: 'NORTH', oca: 'BARTHELEMY', p1: 'ENDER', p2: '32N13W', p3: '35N12W', p4: 'TUDEP' },
  { id: 'B', name: 'NAT TRACK B', course: 'SOUTH', oca: 'BARTHELEMY', p1: 'REDNR', p2: '35N10W', p3: '32N11W', p4: 'ENDER' },
  { id: 'C', name: 'NAT TRACK C', course: 'NORTH', oca: 'BARTHELEMY', p1: 'KENED', p2: '31N09W', p3: '35N07W', p4: 'JOOPY' },
  { id: 'D', name: 'NAT TRACK D', course: 'NORTH', oca: 'BARTHELEMY', p1: 'KENED', p2: '31N07W', p3: '35N05W', p4: 'ALLRY' },
  { id: 'E', name: 'NAT TRACK E', course: 'SOUTH', oca: 'BARTHELEMY', p1: 'STRAX', p2: '35N03W', p3: '31N05W', p4: 'KENED' },
  { id: 'F', name: 'NAT TRACK F', course: 'EAST',  oca: 'BARTHELEMY', p1: 'SETHR', p2: '30N02W', p3: '35N02E', p4: 'TALIS' },
  { id: 'G', name: 'NAT TRACK G', course: 'WEST',  oca: 'BARTHELEMY', p1: 'CAMEL', p2: '30N01E',               p4: 'SETHR' },
  { id: 'H', name: 'NAT TRACK H', course: 'EAST',  oca: 'SKOPELOS',   p1: 'SETHR', p2: '20N00W', p3: '29N03E', p4: 'CYRIL' },
  { id: 'I', name: 'NAT TRACK I', course: 'WEST',  oca: 'SKOPELOS',   p1: 'CYRIL', p2: '27N05E', p3: '25N02E', p4: 'ATPEV' },
  { id: 'J', name: 'NAT TRACK J', course: 'EAST',  oca: 'SKOPELOS',   p1: 'ATPEV', p2: '24N02E', p3: '25N05E', p4: '26N10E' },
  { id: 'K', name: 'NAT TRACK K', course: 'WEST',  oca: 'SKOPELOS',   p1: '25N10E', p2: '24N05E', p3: '23N02E', p4: 'ATPEV' },
  { id: 'L', name: 'NAT TRACK L', course: 'EAST',  oca: 'SKOPELOS',   p1: 'JAMSI', p2: '22N02E', p3: '23N05E', p4: '24N10E' },
];

type SlotKey = 'COURSE' | 'P1' | 'P2' | 'P3' | 'P4';

interface FlightPlacement {
  trackId: string;
  slot: SlotKey;
  fl?: string;
  selcal?: string;
}

interface SectorSlice {
  tracks: string[];
  sectorName: string;
}

const SECTOR_SPLITS: Record<number, SectorSlice[]> = {
  1: [
    { tracks: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'], sectorName: 'ALL OCA' },
  ],
  2: [
    { tracks: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], sectorName: 'BARTHELEMY' },
    { tracks: ['H', 'I', 'J', 'K', 'L'], sectorName: 'SKOPELOS' },
  ],
  3: [
    { tracks: ['A', 'B', 'C', 'D'], sectorName: 'BARTHELEMY W' },
    { tracks: ['E', 'F', 'G'], sectorName: 'BARTHELEMY E' },
    { tracks: ['H', 'I', 'J', 'K', 'L'], sectorName: 'SKOPELOS' },
  ],
  4: [
    { tracks: ['A', 'B', 'C', 'D'], sectorName: 'BARTHELEMY W' },
    { tracks: ['E', 'F', 'G'], sectorName: 'BARTHELEMY E' },
    { tracks: ['H', 'I'], sectorName: 'SKOPELOS W' },
    { tracks: ['J', 'K', 'L'], sectorName: 'SKOPELOS E' },
  ],
  5: [
    { tracks: ['A', 'B'], sectorName: 'BARTHELEMY W' },
    { tracks: ['C', 'D', 'E'], sectorName: 'BARTHELEMY C' },
    { tracks: ['F', 'G'], sectorName: 'BARTHELEMY E' },
    { tracks: ['H', 'I'], sectorName: 'SKOPELOS W' },
    { tracks: ['J', 'K', 'L'], sectorName: 'SKOPELOS E' },
  ],
};

const SLOT_INDEX: Record<SlotKey, number> = {
  COURSE: 0,
  P1: 1,
  P2: 2,
  P3: 3,
  P4: 4,
};

const COURSE_THEME: Record<NatCourse, { rowBg: string; border: string; badge: string; text: string; stripAccent: string }> = {
  NORTH: {
    rowBg: 'bg-sky-950/55',
    border: 'border-sky-700/60',
    badge: 'bg-sky-500/20 text-sky-200 border-sky-400/50',
    text: 'text-sky-100',
    stripAccent: 'border-l-sky-400',
  },
  SOUTH: {
    rowBg: 'bg-fuchsia-950/50',
    border: 'border-fuchsia-700/60',
    badge: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/50',
    text: 'text-fuchsia-100',
    stripAccent: 'border-l-fuchsia-400',
  },
  EAST: {
    rowBg: 'bg-amber-950/50',
    border: 'border-amber-700/60',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/50',
    text: 'text-amber-100',
    stripAccent: 'border-l-amber-400',
  },
  WEST: {
    rowBg: 'bg-emerald-950/50',
    border: 'border-emerald-700/60',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50',
    text: 'text-emerald-100',
    stripAccent: 'border-l-emerald-400',
  },
};

function formatAltitude(raw?: string | null): string {
  if (!raw) return '';
  const clean = String(raw).trim().toUpperCase();
  if (!clean) return '';
  if (clean.startsWith('FL') || clean.startsWith('A')) return clean;
  const num = Number(clean);
  if (!Number.isNaN(num)) {
    if (num >= 10000) return 'FL' + Math.round(num / 100);
    if (num >= 100 && num < 1000) return 'FL' + num;
  }
  return clean;
}

function formatSelcal(raw?: string | null): string {
  if (!raw) return '';
  const letters = String(raw).toUpperCase().replace(/[^A-S]/g, '').slice(0, 4);
  if (letters.length === 4) return letters.slice(0, 2) + '-' + letters.slice(2, 4);
  return letters;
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
  atcPosition?: string;
  onlineSessions?: OnlineSession[];
  onRefresh?: () => void;
}

export default function NatTracksBoard({
  strips = [],
  activeFlights = [],
  atcPosition,
  onlineSessions = [],
  onRefresh,
}: NatTracksBoardProps) {
  const router = useRouter();
  const [placements, setPlacements] = useState<Record<string, FlightPlacement>>({});
  const [cpdlcSelcalMap, setCpdlcSelcalMap] = useState<Record<string, string>>({});
  const [cpdlcFlMap, setCpdlcFlMap] = useState<Record<string, string>>({});
  const [draggedCallsign, setDraggedCallsign] = useState<string | null>(null);
  const [dragOverCell, setDragOverCell] = useState<string | null>(null);
  const [releasingCallsign, setReleasingCallsign] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<{ trackId: string; slot: SlotKey; label: string } | null>(null);
  const [manualCallsign, setManualCallsign] = useState('');
  const [editingStrip, setEditingStrip] = useState<{ callsign: string; selcal: string; fl: string } | null>(null);
  const [onlyMyTracks, setOnlyMyTracks] = useState(false);
  const lastDragAtRef = useRef(0);
  const [tmi, setTmi] = useState(() => {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
    const day = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
    return String(day).padStart(3, '0');
  });

  // Calcul du découpage dynamique selon les positions Oceanic 1..5 en service sur IZOC
  const sectorization = useMemo(() => {
    const activePosSet = new Set<string>();
    for (const s of onlineSessions) {
      if (s.aeroport.trim().toUpperCase().startsWith('IZOC') && s.position) {
        activePosSet.add(s.position.trim());
      }
    }
    if (atcPosition && atcPosition.trim()) {
      activePosSet.add(atcPosition.trim());
    }

    const orderedPositions = Array.from(activePosSet).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
    const count = Math.min(Math.max(orderedPositions.length, 1), 5);
    const slices = SECTOR_SPLITS[count] ?? SECTOR_SPLITS[1];

    const byTrack: Record<string, { position: string; sectorName: string; isMine: boolean }> = {};
    slices.forEach((slice, idx) => {
      const assignedPos = orderedPositions[idx] || `Oceanic ${idx + 1}`;
      const isMine =
        Boolean(atcPosition) &&
        assignedPos.toLowerCase() === atcPosition!.trim().toLowerCase();
      for (const trackId of slice.tracks) {
        byTrack[trackId] = {
          position: assignedPos,
          sectorName: slice.sectorName,
          isMine,
        };
      }
    });

    const mySliceIdx = orderedPositions.findIndex(
      p => atcPosition && p.toLowerCase() === atcPosition.trim().toLowerCase(),
    );
    const mySlice = mySliceIdx >= 0 ? slices[mySliceIdx] : slices[0];

    return {
      activePositions: orderedPositions,
      count,
      byTrack,
      myTracksLabel:
        mySlice && mySlice.tracks.length > 0
          ? `${mySlice.tracks[0]}–${mySlice.tracks[mySlice.tracks.length - 1]}`
          : 'A–L',
      mySectorName: mySlice?.sectorName ?? 'ALL OCA',
    };
  }, [onlineSessions, atcPosition]);

  const displayedTracks = useMemo(() => {
    if (!onlyMyTracks || sectorization.count <= 1) return NAT_TRACKS;
    return NAT_TRACKS.filter(t => sectorization.byTrack[t.id]?.isMine);
  }, [onlyMyTracks, sectorization]);

  // Synchronisation Supabase (chargement initial + Realtime + polling de secours)
  const fetchPlacements = useCallback(async () => {
    try {
      const res = await fetch('/api/atc/nat-tracks', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.placements && typeof data.placements === 'object') {
        setPlacements(data.placements);
      }
    } catch {
      /* silencieux */
    }
  }, []);

  useEffect(() => {
    void fetchPlacements();

    const supabase = createClient();
    const channel = supabase
      .channel('izoc-nat-placements-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'izoc_nat_placements' },
        () => {
          void fetchPlacements();
        },
      )
      .subscribe();

    const fallbackTimer = setInterval(() => {
      if (document.visibilityState === 'visible') void fetchPlacements();
    }, 15_000);

    return () => {
      clearInterval(fallbackTimer);
      void supabase.removeChannel(channel);
    };
  }, [fetchPlacements]);

  const fetchCpdlcMeta = useCallback(async () => {
    try {
      const res = await fetch('/api/cpdlc?station=IZOC', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const msgs = Array.isArray(data.messages) ? data.messages : [];
      const nextSelcal: Record<string, string> = {};
      const nextFl: Record<string, string> = {};
      for (const m of [...msgs].reverse()) {
        const text = String(m.text || m.body || '').toUpperCase();
        const flight = String(String(m.from || m.from_station || '').startsWith('IZOC') ? (m.to || m.to_station) : (m.from || m.from_station))
          .toUpperCase()
          .trim();
        if (!flight || flight.startsWith('IZOC') || flight === 'ALL') continue;
        const sc = text.match(/SELCAL\s+([A-S]{2}-[A-S]{2})/);
        if (sc) nextSelcal[flight] = sc[1];
        const fl = text.match(/\bFL\s*(\d{3})\b/);
        if (fl) nextFl[flight] = 'FL' + fl[1];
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
        fl: formatAltitude(s.strip_fl || s.niveau_croisiere) || map[cs]?.fl || '',
        selcal: extractSelcalFromStrip(s) || map[cs]?.selcal,
        route: s.strip_route || s.route_ifr || map[cs]?.route,
        strip: s,
      };
    }
    for (const cs of Object.keys(cpdlcSelcalMap)) {
      if (!map[cs]) map[cs] = { callsign: cs, fl: '' };
      map[cs].selcal = cpdlcSelcalMap[cs];
    }
    for (const cs of Object.keys(cpdlcFlMap)) {
      if (!map[cs]) map[cs] = { callsign: cs, fl: cpdlcFlMap[cs] };
      else if (!map[cs].fl) map[cs].fl = cpdlcFlMap[cs];
    }
    return map;
  }, [strips, activeFlights, cpdlcSelcalMap, cpdlcFlMap]);

  // Détection automatique des conflits de séparation procédurale (même Track + même FL)
  const conflictMap = useMemo(() => {
    const conflicts: Record<string, { severity: 'critical' | 'warning'; withCallsigns: string[]; fl: string }> = {};
    const entries = Object.entries(placements).map(([cs, info]) => ({
      cs,
      trackId: info.trackId,
      slot: info.slot,
      fl: formatAltitude(info.fl || flightInfoByCallsign[cs]?.fl || ''),
    }));

    for (let i = 0; i < entries.length; i++) {
      const a = entries[i];
      if (!a.fl) continue;
      for (let j = i + 1; j < entries.length; j++) {
        const b = entries[j];
        if (!b.fl || a.trackId !== b.trackId || a.fl !== b.fl) continue;

        const dist = Math.abs(SLOT_INDEX[a.slot] - SLOT_INDEX[b.slot]);
        if (dist > 1) continue;

        const severity: 'critical' | 'warning' = dist === 0 ? 'critical' : 'warning';
        const register = (target: string, other: string) => {
          const prev = conflicts[target];
          if (!prev) {
            conflicts[target] = { severity, withCallsigns: [other], fl: a.fl };
          } else {
            conflicts[target] = {
              severity: prev.severity === 'critical' || severity === 'critical' ? 'critical' : 'warning',
              withCallsigns: [...new Set([...prev.withCallsigns, other])],
              fl: a.fl,
            };
          }
        };
        register(a.cs, b.cs);
        register(b.cs, a.cs);
      }
    }

    return conflicts;
  }, [placements, flightInfoByCallsign]);

  const criticalConflictCount = useMemo(
    () => Object.values(conflictMap).filter(c => c.severity === 'critical').length,
    [conflictMap],
  );

  const stagingStrips = useMemo(() => {
    return strips.filter(s => {
      const cs = s.numero_vol.toUpperCase().trim();
      return cs && !placements[cs];
    });
  }, [strips, placements]);

  async function persistPlacement(callsign: string, next: FlightPlacement) {
    try {
      const res = await fetch('/api/atc/nat-tracks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callsign, ...next }),
      });
      if (!res.ok) throw new Error('Sync error');
    } catch {
      toast.error('Synchronisation NAT impossible');
    }
  }

  function placeFlight(callsign: string, trackId: string, slot: SlotKey) {
    const clean = callsign.toUpperCase().trim();
    if (!clean) return;
    const meta = flightInfoByCallsign[clean];
    const nextPlacement: FlightPlacement = {
      trackId,
      slot,
      fl: placements[clean]?.fl || meta?.fl || undefined,
      selcal: placements[clean]?.selcal || meta?.selcal || undefined,
    };
    setPlacements(prev => ({ ...prev, [clean]: nextPlacement }));
    void persistPlacement(clean, nextPlacement);
    setPickerTarget(null);
    setManualCallsign('');
  }

  function saveMiniStripEdits(callsign: string, selcalInput: string, flInput: string) {
    const formattedSc = formatSelcal(selcalInput);
    const formattedFl = formatAltitude(flInput);
    const existing = placements[callsign];
    if (!existing) {
      setEditingStrip(null);
      return;
    }
    const updated: FlightPlacement = {
      ...existing,
      selcal: formattedSc || undefined,
      fl: formattedFl || undefined,
    };
    setPlacements(prev => ({ ...prev, [callsign]: updated }));
    void persistPlacement(callsign, updated);
    setEditingStrip(null);
  }

  function advanceFlight(callsign: string, track: NatTrackDef, currentSlot: SlotKey) {
    const order: SlotKey[] = track.p3 ? ['COURSE', 'P1', 'P2', 'P3', 'P4'] : ['COURSE', 'P1', 'P2', 'P4'];
    const idx = order.indexOf(currentSlot);
    if (idx === -1 || idx >= order.length - 1) return;
    placeFlight(callsign, track.id, order[idx + 1]);
  }

  function removeFlight(callsign: string) {
    const clean = callsign.toUpperCase().trim();
    setPlacements(prev => {
      const next = { ...prev };
      delete next[clean];
      return next;
    });
    void fetch('/api/atc/nat-tracks?callsign=' + encodeURIComponent(clean), { method: 'DELETE' }).catch(() => {});
  }

  function resetAllPlacements() {
    setPlacements({});
    void fetch('/api/atc/nat-tracks?all=1', { method: 'DELETE' }).catch(() => {});
  }

  async function releaseToAutomonitoring(callsign: string) {
    const clean = callsign.toUpperCase().trim();
    if (!clean) return;
    const strip =
      flightInfoByCallsign[clean]?.strip ??
      strips.find(s => s.numero_vol.toUpperCase().trim() === clean);

    removeFlight(clean);

    if (!strip) {
      toast.info(clean + ' retiré du tableau NAT');
      return;
    }

    setReleasingCallsign(clean);
    try {
      const res = await fetch('/api/plans-vol/' + strip.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'transferer', automonitoring: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erreur lors du passage en autosurveillance');
      toast.success(clean + ' passé en autosurveillance');
      onRefresh?.();
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erreur');
    } finally {
      setReleasingCallsign(null);
    }
  }

  function handleDragStart(e: React.DragEvent, callsign: string) {
    const clean = callsign.toUpperCase().trim();
    lastDragAtRef.current = Date.now();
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

  function handleDropOnTrash(e: React.DragEvent) {
    e.preventDefault();
    setDragOverCell(null);
    const cs =
      e.dataTransfer.getData('application/x-nat-flight') ||
      e.dataTransfer.getData('text/plain') ||
      draggedCallsign ||
      '';
    setDraggedCallsign(null);
    if (cs) void releaseToAutomonitoring(cs);
  }

  function renderCellFlights(track: NatTrackDef, slot: SlotKey, pointLabel: string) {
    const theme = COURSE_THEME[track.course];
    const flights = Object.entries(placements).filter(
      ([, p]) => p.trackId === track.id && p.slot === slot,
    );

    return (
      <div className="mt-1.5 flex w-full flex-col items-stretch gap-1">
        {flights.map(([cs, info]) => {
          const liveMeta = flightInfoByCallsign[cs];
          const selcal = info.selcal || liveMeta?.selcal || '';
          const fl = info.fl || liveMeta?.fl || '';
          const displayCs = cs === '????' ? 'NO CALL' : cs;
          const conflict = conflictMap[cs];

          return (
            <div
              key={cs}
              draggable
              onDragStart={e => handleDragStart(e, cs)}
              onDragEnd={() => {
                lastDragAtRef.current = Date.now();
                setDraggedCallsign(null);
                setDragOverCell(null);
              }}
              onClick={() => {
                if (Date.now() - lastDragAtRef.current < 250) return;
                setEditingStrip({ callsign: cs, selcal, fl });
              }}
              title={
                conflict
                  ? `Alerte séparation ${conflict.fl} avec ${conflict.withCallsigns.join(', ')} · Cliquer pour éditer`
                  : 'Glisser pour déplacer (ou vers la poubelle rouge pour autosurveillance) · Cliquer pour éditer SELCAL / Altitude'
              }
              className={[
                'group/strip flex w-full cursor-grab items-center justify-between gap-1.5 rounded-md border border-l-[3px] px-1.5 py-1 font-mono text-[11px] shadow-sm transition active:cursor-grabbing',
                conflict?.severity === 'critical'
                  ? 'border-red-500 bg-red-950/90 ring-1 ring-red-400/70 animate-pulse'
                  : conflict?.severity === 'warning'
                    ? 'border-amber-500/80 bg-amber-950/60'
                    : 'border-slate-700/90 bg-slate-950/95 hover:border-cyan-400/70 hover:bg-slate-900',
                theme.stripAccent,
              ].join(' ')}
            >
              <div className="flex min-w-0 items-center gap-1">
                <GripVertical size={11} className="shrink-0 text-slate-600 group-hover/strip:text-slate-400" />
                <span className="truncate font-black tracking-wide text-white">{displayCs}</span>
                {conflict && (
                  <span
                    className={
                      conflict.severity === 'critical'
                        ? 'inline-flex items-center gap-0.5 rounded bg-red-600 px-1 py-0.2 text-[8px] font-black uppercase text-white'
                        : 'inline-flex items-center gap-0.5 rounded bg-amber-500/25 border border-amber-400/50 px-1 py-0.2 text-[8px] font-bold uppercase text-amber-200'
                    }
                  >
                    <AlertTriangle size={8} />
                    {conflict.severity === 'critical' ? 'CONFLIT FL' : 'PROX FL'}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <span
                  className={
                    selcal
                      ? 'rounded border border-amber-400/40 bg-amber-500/15 px-1 py-0.2 text-[9px] font-bold tracking-wider text-amber-300'
                      : 'rounded border border-slate-800 bg-slate-900/80 px-1 py-0.2 text-[9px] text-slate-500'
                  }
                >
                  {selcal || 'SELCAL'}
                </span>

                <span
                  className={
                    fl
                      ? 'min-w-[38px] text-right text-[10px] font-bold text-cyan-300'
                      : 'min-w-[38px] text-right text-[10px] text-slate-500'
                  }
                >
                  {fl || 'FL---'}
                </span>

                <div className="ml-0.5 flex items-center gap-0.5 opacity-40 transition-opacity group-hover/strip:opacity-100">
                  {slot !== 'P4' && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        advanceFlight(cs, track, slot);
                      }}
                      title="Avancer au point suivant"
                      className="rounded p-0.5 text-emerald-400 hover:bg-emerald-500/20"
                    >
                      <ArrowRight size={11} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      removeFlight(cs);
                    }}
                    title="Retirer de la Track"
                    className="rounded p-0.5 text-slate-400 hover:bg-red-500/20 hover:text-red-300"
                  >
                    <X size={11} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => setPickerTarget({ trackId: track.id, slot, label: track.name + ' · ' + pointLabel })}
          title={'Placer un vol sur ' + track.name + ' (' + pointLabel + ')'}
          className="mx-auto mt-0.5 inline-flex h-4 w-6 items-center justify-center rounded border border-white/10 bg-black/25 text-white/35 transition hover:border-white/40 hover:bg-white/10 hover:text-white"
        >
          <Plus size={10} />
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-2">
      <div className="flex flex-1 min-h-0 w-full flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950/95 text-slate-100 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-cyan-200">
              <Plane size={13} /> IZOC OCEANIC · NAT TRACKS
            </span>
            <span
              title={'Découpage automatique : ' + sectorization.count + ' contrôleur(s) océanique(s) en ligne'}
              className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-950/70 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-200"
            >
              <Users size={12} className="text-emerald-400" />
              <span>{atcPosition || 'Oceanic 1'}</span>
              <span className="text-emerald-400">· TRACKS {sectorization.myTracksLabel}</span>
              <span className="hidden text-[10px] font-normal text-emerald-300/80 xl:inline">
                ({sectorization.mySectorName})
              </span>
            </span>
            {criticalConflictCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-red-400 bg-red-600/90 px-2 py-0.5 font-mono text-[11px] font-black text-white animate-pulse">
                <AlertTriangle size={12} />
                CONFLIT FL ({criticalConflictCount})
              </span>
            )}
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
          </div>

          <div className="flex items-center gap-1.5 text-[11px]">
            {sectorization.count > 1 && (
              <button
                type="button"
                onClick={() => setOnlyMyTracks(v => !v)}
                className={[
                  'rounded border px-2 py-0.5 font-mono text-[10px] font-bold transition',
                  onlyMyTracks
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700',
                ].join(' ')}
              >
                {onlyMyTracks ? 'MES TRACKS (' + sectorization.myTracksLabel + ')' : 'TOUTES (12)'}
              </button>
            )}
            <span className="rounded border border-sky-500/40 bg-sky-950/70 px-1.5 py-0.5 font-mono text-sky-200">NORTH</span>
            <span className="rounded border border-fuchsia-500/40 bg-fuchsia-950/70 px-1.5 py-0.5 font-mono text-fuchsia-200">SOUTH</span>
            <span className="rounded border border-amber-500/40 bg-amber-950/70 px-1.5 py-0.5 font-mono text-amber-200">EAST</span>
            <span className="rounded border border-emerald-500/40 bg-emerald-950/70 px-1.5 py-0.5 font-mono text-emerald-200">WEST</span>
            {Object.keys(placements).length > 0 && (
              <button
                type="button"
                onClick={resetAllPlacements}
                title="Renvoyer tous les mini-strips dans la file d'attente"
                className="ml-1 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:bg-slate-700"
              >
                <RotateCcw size={11} /> RESET
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[780px] border-collapse font-mono text-xs">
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
              {displayedTracks.map(track => {
                const theme = COURSE_THEME[track.course];
                const owner = sectorization.byTrack[track.id];
                const isMine = owner?.isMine ?? true;

                const makeCellProps = (slot: SlotKey) => {
                  const key = track.id + ':' + slot;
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
                    onDrop: (e: React.DragEvent) => handleDropOnCell(e, track.id, slot),
                    className: [
                      'border',
                      theme.border,
                      'px-2 py-1.5 text-center align-top transition-colors',
                      isOver ? 'ring-2 ring-inset ring-cyan-400 bg-cyan-500/20' : '',
                    ].join(' '),
                  };
                };

                return (
                  <tr
                    key={track.id}
                    className={[
                      theme.rowBg,
                      !isMine && sectorization.count > 1 ? 'opacity-55 hover:opacity-95 transition-opacity' : '',
                    ].join(' ')}
                  >
                    <td className={['border', theme.border, 'px-2.5 py-2 align-middle font-bold tracking-wide text-white'].join(' ')}>
                      <div>{track.name}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span
                          className={
                            isMine
                              ? 'rounded border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-0.2 text-[9px] font-black uppercase text-emerald-200'
                              : 'rounded border border-slate-600/70 bg-slate-900/90 px-1.5 py-0.2 text-[9px] font-bold uppercase text-slate-300'
                          }
                        >
                          {owner?.position || 'Oceanic 1'}
                        </span>
                        <span className="text-[9px] font-normal text-slate-300/75">
                          {owner?.sectorName || track.oca}
                        </span>
                      </div>
                    </td>

                    <td {...makeCellProps('COURSE')}>
                      <span className={['inline-block rounded border px-2 py-0.5 text-[11px] font-bold tracking-wider', theme.badge].join(' ')}>
                        {track.course}
                      </span>
                      {renderCellFlights(track, 'COURSE', track.course)}
                    </td>

                    <td {...makeCellProps('P1')}>
                      <div className={['font-bold tracking-wider', theme.text].join(' ')}>{track.p1}</div>
                      {renderCellFlights(track, 'P1', track.p1)}
                    </td>

                    {track.p3 ? (
                      <>
                        <td {...makeCellProps('P2')}>
                          <div className={['font-bold tracking-wider', theme.text].join(' ')}>{track.p2}</div>
                          {renderCellFlights(track, 'P2', track.p2)}
                        </td>
                        <td {...makeCellProps('P3')}>
                          <div className={['font-bold tracking-wider', theme.text].join(' ')}>{track.p3}</div>
                          {renderCellFlights(track, 'P3', track.p3)}
                        </td>
                      </>
                    ) : (
                      <td colSpan={2} {...makeCellProps('P2')}>
                        <div className={['font-bold tracking-wider', theme.text].join(' ')}>{track.p2}</div>
                        {renderCellFlights(track, 'P2', track.p2)}
                      </td>
                    )}

                    <td {...makeCellProps('P4')}>
                      <div className={['font-bold tracking-wider', theme.text].join(' ')}>{track.p4}</div>
                      {renderCellFlights(track, 'P4', track.p4)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Barre du bas : File d'attente océanique + Carré rouge poubelle Autosurveillance à droite */}
      <div className="flex shrink-0 items-stretch gap-2">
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
          className={[
            'min-w-0 flex-1 rounded-xl border px-3 py-2 transition-colors',
            dragOverCell === 'STAGING'
              ? 'border-cyan-400 bg-cyan-950/30'
              : 'border-slate-700/80 bg-slate-900/85',
          ].join(' ')}
        >
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-mono">
            <span className="font-bold uppercase tracking-wider text-slate-300">
              STRIPS OCÉANIQUES EN ATTENTE ({stagingStrips.length})
            </span>
            <span className="hidden text-slate-400 sm:inline">Synchronisé en temps réel · Glisser vers P1–P4</span>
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
                const fl = meta?.fl;

                return (
                  <div
                    key={strip.id}
                    draggable
                    onDragStart={e => handleDragStart(e, cs)}
                    onDragEnd={() => {
                      lastDragAtRef.current = Date.now();
                      setDraggedCallsign(null);
                      setDragOverCell(null);
                    }}
                    className="inline-flex cursor-grab items-center gap-2 rounded-lg border border-sky-500/40 border-l-[3px] border-l-cyan-400 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white shadow hover:border-cyan-400 active:cursor-grabbing"
                  >
                    <GripVertical size={13} className="text-slate-500" />
                    <span className="font-black tracking-wide text-white">{cs === '????' ? 'NO CALL' : cs}</span>
                    {selcal && (
                      <span className="rounded border border-amber-400/40 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        {selcal}
                      </span>
                    )}
                    <span className="text-xs font-semibold text-cyan-300">{fl || 'FL---'}</span>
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

        {/* Carré rouge poubelle = Release vers Autosurveillance */}
        <div
          onDragOver={e => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dragOverCell !== 'TRASH') setDragOverCell('TRASH');
          }}
          onDragLeave={() => {
            if (dragOverCell === 'TRASH') setDragOverCell(null);
          }}
          onDrop={handleDropOnTrash}
          title="Glisser-déposer un strip ici pour le passer en autosurveillance (Release)"
          className={[
            'flex w-28 shrink-0 flex-col items-center justify-center rounded-xl border-2 px-2 py-2 text-center font-mono transition-all select-none',
            dragOverCell === 'TRASH'
              ? 'scale-105 border-red-400 bg-red-600/45 text-white shadow-lg shadow-red-600/30'
              : 'border-red-600/75 bg-red-950/60 text-red-200 hover:border-red-500 hover:bg-red-900/50',
          ].join(' ')}
        >
          {releasingCallsign ? (
            <Loader2 className="h-5 w-5 animate-spin text-red-200" />
          ) : (
            <Trash2 className={dragOverCell === 'TRASH' ? 'h-5 w-5 text-white' : 'h-5 w-5 text-red-400'} />
          )}
          <span className="mt-1 text-[10px] font-black uppercase tracking-wider leading-tight">
            {releasingCallsign ? releasingCallsign : 'AUTOSURV.'}
          </span>
          <span className="mt-0.5 text-[9px] text-red-300/80 leading-none">
            Glisser ici
          </span>
        </div>
      </div>

      {/* Modal d'ajout sur un point */}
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

      {/* Modal d'édition rapide SELCAL & Altitude au clic sur un mini-strip */}
      {editingStrip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setEditingStrip(null)}>
          <div
            className="w-full max-w-xs rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-xs font-black tracking-wide text-white">
                MINI-STRIP · {editingStrip.callsign}
              </span>
              <button type="button" onClick={() => setEditingStrip(null)} className="text-slate-400 hover:text-white">
                <X size={15} />
              </button>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                saveMiniStripEdits(editingStrip.callsign, editingStrip.selcal, editingStrip.fl);
              }}
              className="space-y-3 font-mono text-xs"
            >
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                  Code SELCAL (4 lettres)
                </label>
                <input
                  type="text"
                  maxLength={5}
                  placeholder="SE-PC"
                  value={editingStrip.selcal}
                  onChange={e => setEditingStrip({ ...editingStrip, selcal: e.target.value.toUpperCase() })}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs font-bold uppercase text-amber-300 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                  Niveau de vol (FL)
                </label>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="FL360"
                  value={editingStrip.fl}
                  onChange={e => setEditingStrip({ ...editingStrip, fl: e.target.value.toUpperCase() })}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs font-bold uppercase text-cyan-300 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingStrip(null)}
                  className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="rounded bg-cyan-600 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-500"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
