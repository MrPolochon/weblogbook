export const STANDARD_ATC_POSITIONS = ['Delivery', 'Clairance', 'Ground', 'Tower', 'APP', 'DEP', 'Center'] as const;
export const IZOC_OCEANIC_POSITIONS = ['Oceanic 1', 'Oceanic 2', 'Oceanic 3', 'Oceanic 4', 'Oceanic 5'] as const;

export const ATC_POSITIONS = [...STANDARD_ATC_POSITIONS, ...IZOC_OCEANIC_POSITIONS] as const;
export type AtcPosition = (typeof ATC_POSITIONS)[number];

export function isIzocAirport(aeroport: string | null | undefined): boolean {
  return String(aeroport ?? '').trim().toUpperCase().startsWith('IZOC');
}

export function getAtcPositionsForAirport(aeroport: string | null | undefined): readonly string[] {
  return isIzocAirport(aeroport) ? IZOC_OCEANIC_POSITIONS : STANDARD_ATC_POSITIONS;
}

/** Display name only; airport codes and position identifiers remain routing keys. */
export function atcStationLabel(aeroport: string, position: string, fallback: string): string {
  const ap = aeroport.trim().toUpperCase();
  if (ap === 'IZOL' && position === 'Center') {
    return 'Norsom Center';
  }
  if (ap.startsWith('IZOC')) {
    return `IZOC ${position}`;
  }
  return fallback;
}
