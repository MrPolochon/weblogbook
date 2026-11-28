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
    if (!/^[A-Z0-9_]{4,12}$/.test(st)) throw new CpdlcError('INVALID STATION FORMAT');
    init.station = st;
  }
  if (value.atis_id) {
    init.atis_id = stationCode(value.atis_id);
    if (!/^[A-Z]$/.test(init.atis_id)) throw new CpdlcError('ATIS ID FORMAT - ONE LETTER REQUIRED');
  }
  if (init.ete && !/^\d{2}[0-5]\d$/.test(init.ete)) throw new CpdlcError('ETE FORMAT HHMM');
  if (init.utc && !/^(?:[01]\d|2[0
