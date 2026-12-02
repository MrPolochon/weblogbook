import { CODES_OACI_VALIDES } from '@/lib/aeroports-ptfs';
import { AIRPORT_TO_FIR } from '@/lib/cartography-data';
import { TMA_CORE_BY_FIR, TMA_SATELLITES_BY_FIR } from '@/lib/atis-priority';
import { isValidVhfFrequency } from '@/lib/vhf-frequencies';
import type { CpdlcInit, CpdlcStation } from './types';

export class CpdlcError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const ACTIVE_PLANS = ['depose', 'en_attente', 'en_attente_copilote', 'accepte', 'en_cours', 'automonitoring', 'en_attente_cloture', 'en_pause'];
export const OCEANIC_STATIONS = new Set(['IZOC']);
const SELCAL_ALLOWED = new Set('ABCDEFGHJKLMPQRS'.split(''));

const NAT_TRACK_WAYPOINTS: Record<string, string[]> = {
  A: ['ENDER', '32N13W', '35N12W', 'TUDEP'],
  B: ['REDNR', '35N10W', '32N11W', 'ENDER'],
  C: ['KENED', '31N09W', '35N07W', 'JOOPY'],
  D: ['KENED', '31N07W', '35N05W', 'ALLRY'],
  E: ['STRAX', '35N03W', '31N05W', 'KENED'],
  F: ['SETHR', '30N02W', '35N02E', 'TALIS'],
  G: ['CAMEL', '30N01E', 'SETHR'],
  H: ['SETHR', '20N00W', '29N03E', 'CYRIL'],
  I: ['CYRIL', '27N05E', '25N02E', 'ATPEV'],
  J: ['ATPEV', '24N02E', '25N05E', '26N10E'],
  K: ['25N10E', '24N05E', '23N02E', 'ATPEV'],
  L: ['JAMSI', '22N02E', '23N05E', '24N10E'],
};

const OCEANIC_SECTOR_SPLITS: Record<number, string[][]> = {
  1: [['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']],
  2: [
    ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    ['H', 'I', 'J', 'K', 'L'],
  ],
  3: [
    ['A', 'B', 'C', 'D'],
    ['E', 'F', 'G'],
    ['H', 'I', 'J', 'K', 'L'],
  ],
  4: [
    ['A', 'B', 'C', 'D'],
    ['E', 'F', 'G'],
    ['H', 'I'],
    ['J', 'K', 'L'],
  ],
  5: [
    ['A', 'B'],
    ['C', 'D', 'E'],
    ['F', 'G'],
    ['H', 'I'],
    ['J', 'K', 'L'],
  ],
};

export function inferNatTrackFromText(rawText?: string | null): string | null {
  if (!rawText) return null;
  const upper = rawText.toUpperCase();
  const trackMatch = upper.match(/\b(?:NAT\s*(?:TRACK\s*)?|TRACK\s+)([A-L])\b/);
  if (trackMatch) return trackMatch[1];

  const words = new Set(upper.split(/[^A-Z0-9]+/).filter(Boolean));
  for (const [trackId, pts] of Object.entries(NAT_TRACK_WAYPOINTS)) {
    const midpoints = pts.slice(1, -1);
    if (midpoints.some(mp => words.has(mp))) return trackId;
    if (words.has(pts[0]) && words.has(pts[pts.length - 1])) return trackId;
  }
  for (const [trackId, pts] of Object.entries(NAT_TRACK_WAYPOINTS)) {
    if (pts.some(pt => words.has(pt))) return trackId;
  }
  return null;
}

export function isOceanicPosition(position: string): boolean {
  const p = position.trim().toLowerCase();
  return p === 'oceanic' || p.startsWith('oceanic ');
}

export function displayText(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .replace(/[^\x20-\x7E\n]/g, ' ').replace(/[ \t]+/g, ' ').trim();
}
export function stationCode(value: unknown): string { return displayText(value).replace(/\s+/g, ''); }
export function requiredText(value: unknown, name: string, max = 1500): string {
  if (typeof value !== 'string') throw new CpdlcError(`${name} REQUIRED`);
  const text = displayText(value);
  if (!text || text.length > max) throw new CpdlcError(`${name} REQUIRED (MAX ${max} CHARACTERS)`);
  return text;
}
export function normalizeSelcal(raw: unknown): string {
  const letters = stationCode(raw).replace(/[^A-Z]/g, '');
  if (!/^[A-Z]{4}$/.test(letters)) throw new CpdlcError('SELCAL FORMAT ABCD (4 LETTERS)');
  if (new Set(letters).size !== 4) throw new CpdlcError('SELCAL LETTERS MUST BE UNIQUE');
  for (const ch of letters) {
    if (!SELCAL_ALLOWED.has(ch)) throw new CpdlcError(`INVALID SELCAL LETTER ${ch} (A-S EXCLUDING I,N,O)`);
  }
  return `${letters.slice(0, 2)}-${letters.slice(2, 4)}`;
}
export function airportCode(value: unknown): string {
  const code = stationCode(value);
  if (!CODES_OACI_VALIDES.has(code) && !OCEANIC_STATIONS.has(code)) throw new CpdlcError('INVALID AIRPORT');
  return code;
}
export function uuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new CpdlcError('INVALID IDENTIFIER');
  return value;
}
export function validateInit(raw: unknown): CpdlcInit {
  if (!raw || typeof raw !== 'object') throw new CpdlcError('DEPARTURE REQUEST DATA REQUIRED');
  const value = raw as Record<string, unknown>;
  const airportFormat = (input: unknown) => { const code = stationCode(input); if (!/^[A-Z]{4}$/.test(code)) throw new CpdlcError('INVALID AIRPORT FORMAT - FOUR LETTERS REQUIRED'); return code; };
  const init: CpdlcInit = { flight_no: stationCode(requiredText(value.flight_no, 'FLT NO', 16)), dep: airportFormat(value.dep), dest: airportFormat(value.dest),
    altn: value.altn ? airportFormat(value.altn) : '', ete: value.ete ? requiredText(value.ete, 'ETE', 4) : '', utc: value.utc ? requiredText(value.utc, 'UTC', 4) : '', date: value.date ? requiredText(value.date, 'DATE', 10) : '' };
  for (const [key, label, max] of [['gate', 'GATE NUMBER', 32], ['aircraft_type', 'A/C TYPE', 32], ['text', 'FREE TEXT', 1500]] as const) {
    if (value[key]) init[key] = requiredText(value[key], label, max);
  }
  if (value.station) {
    const st = stationCode(value.station);
    if (!/^[A-Z0-9_]{4,16}$/.test(st)) throw new CpdlcError('INVALID STATION FORMAT');
    init.station = st;
  }
  if (value.atis_id) {
    init.atis_id = stationCode(value.atis_id);
    if (!/^[A-Z]$/.test(init.atis_id)) throw new CpdlcError('ATIS ID FORMAT - ONE LETTER REQUIRED');
  }
  if (init.ete && !/^\d{2}[0-5]\d$/.test(init.ete)) throw new CpdlcError('ETE FORMAT HHMM');
  if (init.utc && !/^(?:[01]\d|2[0-3])[0-5]\d$/.test(init.utc)) throw new CpdlcError('UTC FORMAT HHMM');
  if (!init.date) return init;
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(init.date)) throw new CpdlcError('DATE FORMAT DD/MM/YYYY');
  const [day, month, year] = init.date.split('/').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 2000 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new CpdlcError('INVALID DATE');
  return init;
}
export function departureRequestText(init: CpdlcInit): string {
  return ['DEPARTURE REQUEST', `ORIG/DEST ${init.dep}/${init.dest}`, `ATC CALLSIGN ${init.flight_no}`,
    init.gate && `GATE NUMBER ${init.gate}`, init.atis_id && `ATIS ID ${init.atis_id}`,
    init.text, init.aircraft_type && `A/C TYPE ${init.aircraft_type}`, `STATION ${init.station || init.dep}`].filter(Boolean).join('\n');
}

export function coversAirport(station: CpdlcStation, airport: string): boolean {
  const baseAirport = airport.split('_')[0];
  const baseStation = station.code.split('_')[0];
  if (baseStation === baseAirport) return true;

  if (OCEANIC_STATIONS.has(baseStation)) {
    return OCEANIC_STATIONS.has(baseAirport);
  }

  const fir = AIRPORT_TO_FIR[baseStation];
  if (!fir || fir !== AIRPORT_TO_FIR[baseAirport]) return false;

  const tmaAirports = [...(TMA_CORE_BY_FIR[fir] ?? []), ...(TMA_SATELLITES_BY_FIR[fir] ?? [])];
  const isTmaAirport = tmaAirports.includes(baseAirport);

  if (['Delivery', 'Clairance'].includes(station.position)) {
    return isTmaAirport && (TMA_CORE_BY_FIR[fir] ?? []).includes(baseStation);
  }

  if (['DEP', 'APP'].includes(station.position)) {
    return isTmaAirport;
  }

  return station.position === 'Center' || isOceanicPosition(station.position);
}

const PRIORITY = [
  'Delivery',
  'Clairance',
  'Ground',
  'Tower',
  'DEP',
  'APP',
  'Center',
  'Oceanic',
  'Oceanic 1',
  'Oceanic 2',
  'Oceanic 3',
  'Oceanic 4',
  'Oceanic 5',
];

function isSupportedAtcPosition(position: string): boolean {
  return PRIORITY.includes(position) || isOceanicPosition(position);
}

function positionRank(position: string): number {
  const idx = PRIORITY.indexOf(position);
  if (idx !== -1) return idx;
  if (isOceanicPosition(position)) return PRIORITY.indexOf('Oceanic 5') + 1;
  return 999;
}

export function routeStation(stations: CpdlcStation[], airport: string, clearance: boolean, hintText?: string | null): CpdlcStation | null {
  const target = airport.trim().toUpperCase();
  const exact = stations.find(s => {
    const code = s.code.trim().toUpperCase();
    const pos = s.position.trim().toUpperCase().replace(/\s+/g, '');
    const posRaw = s.position.trim().toUpperCase();
    return isSupportedAtcPosition(s.position) && (code === target || `${code}_${pos}` === target || `${code}_${posRaw}` === target);
  });
  // A qualified station selects a position. A bare airport still needs the
  // normal role/age routing, regardless of the input array's order.
  if (target.includes('_')) return exact ?? null;

  const baseAirport = target.split('_')[0];
  const candidates = stations.filter(s => isSupportedAtcPosition(s.position) && coversAirport(s, baseAirport));

  if (OCEANIC_STATIONS.has(baseAirport) && candidates.length > 1) {
    const orderedOceanics = [...candidates].sort((a, b) =>
      a.position.localeCompare(b.position, undefined, { numeric: true }),
    );
    const trackId = inferNatTrackFromText(hintText);
    if (trackId) {
      const count = Math.min(orderedOceanics.length, 5);
      const splits = OCEANIC_SECTOR_SPLITS[count] ?? OCEANIC_SECTOR_SPLITS[1];
      const sectorIndex = splits.findIndex(tracks => tracks.includes(trackId));
      if (sectorIndex >= 0 && orderedOceanics[sectorIndex]) {
        return orderedOceanics[sectorIndex];
      }
    }
    return orderedOceanics[0];
  }

  candidates.sort((a, b) => {
    if (clearance) {
      const priority = positionRank(a.position) - positionRank(b.position);
      if (priority) return priority;

      const local = Number(b.code.split('_')[0] === baseAirport) - Number(a.code.split('_')[0] === baseAirport);
      if (local) return local;
    }

    return Date.parse(a.started_at) - Date.parse(b.started_at) || a.session_id.localeCompare(b.session_id);
  });
  return candidates[0] ?? null;
}

export function clearanceText(raw: unknown): string {
  if (!raw || typeof raw !== 'object') throw new CpdlcError('CLEARANCE DATA REQUIRED');
  const c = raw as Record<string, unknown>;
  const destination = airportCode(c.destination), departure = requiredText(c.departure, 'DEPARTURE', 120);
  const altitude = requiredText(c.altitude, 'ALTITUDE', 12).replace(/\s+/g, '');
  if (!/^(FL\d{3}|[1-9]\d{1,4}FT)$/.test(altitude)) throw new CpdlcError('ALTITUDE FORMAT 5000 FT OR FL050');
  const squawk = requiredText(c.squawk, 'SQUAWK', 4);
  if (!/^[0-7]{4}$/.test(squawk)) throw new CpdlcError('SQUAWK MUST BE FOUR OCTAL DIGITS');
  const frequency = requiredText(c.frequency, 'FREQUENCY', 7).replace(',', '.');
  if (!isValidVhfFrequency(frequency)) throw new CpdlcError('INVALID VHF FREQUENCY');
  const departureLine = /^(EXPECT VECTORS|DIRECT\b)/.test(departure) ? departure : `${departure} DEPARTURE`;
  return `CLD TO ${destination}.\n${departureLine}.\nMNTN ${altitude.replace(/FT$/, ' FT')}.\nDPRTR ON ${frequency} SQUAWK ${squawk}${c.text ? `\n${requiredText(c.text, 'TEXT', 1000)}` : ''}`;
}

export type OceanicRequest = {
  flight_no: string;
  station: string;
  entry_point: string;
  eta: string;
  level: string;
  mach: string;
  track_route: string;
  tmi?: string;
  slop?: string;
  selcal?: string;
  max_level?: string;
};

export type OceanicClearance = {
  flight_no: string;
  track_route: string;
  tmi?: string;
  entry_point: string;
  eta: string;
  level: string;
  mach: string;
  slop?: string;
  restriction?: string;
  text?: string;
};

export function oceanicRequestText(raw: OceanicRequest): string {
  const flt = stationCode(requiredText(raw.flight_no, 'FLT NO', 16));
  const station = stationCode(requiredText(raw.station, 'OCA STATION', 16));
  if (!/^[A-Z0-9_]{4,16}$/.test(station)) throw new CpdlcError('INVALID OCA STATION');
  const entry = stationCode(requiredText(raw.entry_point, 'ENTRY POINT', 12));
  const eta = stationCode(requiredText(raw.eta, 'ENTRY ETA', 5)).replace(/Z$/, '');
  if (!/^(?:[01]\d|2[0-3])[0-5]\d$/.test(eta)) throw new CpdlcError('ETA FORMAT HHMM');
  const level = stationCode(requiredText(raw.level, 'REQ FL', 8));
  if (!/^FL\d{3}$/.test(level)) throw new CpdlcError('LEVEL FORMAT FL350');
  const mach = stationCode(requiredText(raw.mach, 'REQ MACH', 6)).replace(',', '.');
  if (!/^M0\.\d{2}$/.test(mach)) throw new CpdlcError('MACH FORMAT M0.82');
  const route = requiredText(raw.track_route, 'TRACK / ROUTE', 120);
  const tmi = raw.tmi?.trim() ? stationCode(raw.tmi).replace(/^TMI/, '') : '';
  if (tmi && !/^\d{3}[A-Z]?$/.test(tmi)) throw new CpdlcError('TMI FORMAT 332 OR 332A');
  const slop = raw.slop?.trim() ? requiredText(raw.slop, 'SLOP', 24) : '';
  const selcal = raw.selcal?.trim() ? normalizeSelcal(raw.selcal) : '';
  const maxFl = raw.max_level ? stationCode(raw.max_level) : '';
  if (maxFl && !/^FL\d{3}$/.test(maxFl)) throw new CpdlcError('MAX FL FORMAT FL380');

  return [
    'OCEANIC CLEARANCE REQUEST',
    `FLT ${flt}`,
    `OCA ${station}`,
    `ENTRY ${entry} AT ${eta}Z`,
    `REQ ${level} MACH ${mach}`,
    `ROUTE ${route}${tmi ? ` TMI ${tmi}` : ''}`,
    slop && slop !== '0 NM (CENTERLINE)' ? `SLOP ${slop}` : '',
    selcal ? `SELCAL ${selcal}` : '',
    maxFl ? `MAX ${maxFl}` : '',
  ].filter(Boolean).join('\n');
}

export function oceanicClearanceText(raw: OceanicClearance): string {
  const flt = stationCode(requiredText(raw.flight_no, 'FLT NO', 16));
  const route = requiredText(raw.track_route, 'TRACK / ROUTE', 120);
  const tmi = raw.tmi?.trim() ? stationCode(raw.tmi).replace(/^TMI/, '') : '';
  if (tmi && !/^\d{3}[A-Z]?$/.test(tmi)) throw new CpdlcError('TMI FORMAT 332 OR 332A');
  const entry = stationCode(requiredText(raw.entry_point, 'ENTRY POINT', 12));
  const eta = stationCode(requiredText(raw.eta, 'ENTRY ETA', 5)).replace(/Z$/, '');
  if (!/^(?:[01]\d|2[0-3])[0-5]\d$/.test(eta)) throw new CpdlcError('ETA FORMAT HHMM');
  const level = stationCode(requiredText(raw.level, 'CLEARED FL', 8));
  if (!/^FL\d{3}$/.test(level)) throw new CpdlcError('LEVEL FORMAT FL350');
  const mach = stationCode(requiredText(raw.mach, 'CLEARED MACH', 6)).replace(',', '.');
  if (!/^M0\.\d{2}$/.test(mach)) throw new CpdlcError('MACH FORMAT M0.82');
  const slop = raw.slop?.trim() ? requiredText(raw.slop, 'SLOP', 24) : '';
  const restriction = raw.restriction?.trim() ? requiredText(raw.restriction, 'RESTRICTION', 100) : '';
  const extra = raw.text?.trim() ? requiredText(raw.text, 'FREE TEXT', 400) : '';

  return [
    'OCEANIC CLEARANCE',
    `${flt} CLD VIA ${route}${tmi ? ` TMI ${tmi}` : ''}.`,
    `CROSS ${entry} AT ${eta}Z.`,
    `MNTN ${level} MACH ${mach}.`,
    slop && slop !== '0 NM' ? `SLOP ${slop}.` : '',
    restriction ? `${restriction}.` : '',
    extra,
  ].filter(Boolean).join('\n');
}
