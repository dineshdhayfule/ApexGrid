export type DriverNameMode = 'full' | 'short' | 'code';

export const DRIVER_FULL_NAMES: Record<string, string> = {
  ALB: 'Alexander Albon',
  ALO: 'Fernando Alonso',
  ANT: 'Kimi Antonelli',
  BEA: 'Oliver Bearman',
  BOR: 'Gabriel Bortoleto',
  BOT: 'Valtteri Bottas',
  CAM: 'Rafael Camara',
  COL: 'Franco Colapinto',
  DEV: 'Nyck de Vries',
  DOO: 'Jack Doohan',
  GAS: 'Pierre Gasly',
  GIO: 'Antonio Giovinazzi',
  HAD: 'Isack Hadjar',
  HAM: 'Lewis Hamilton',
  HIR: 'Ryo Hirakawa',
  HUL: 'Nico Hülkenberg',
  KUB: 'Robert Kubica',
  LAT: 'Nicholas Latifi',
  LAW: 'Liam Lawson',
  LEC: 'Charles Leclerc',
  LIN: 'Arvid Lindblad',
  MAG: 'Kevin Magnussen',
  MAZ: 'Nikita Mazepin',
  MSC: 'Mick Schumacher',
  NOR: 'Lando Norris',
  OCO: 'Esteban Ocon',
  PER: 'Sergio Pérez',
  PIA: 'Oscar Piastri',
  RAI: 'Kimi Räikkönen',
  RIC: 'Daniel Ricciardo',
  RUS: 'George Russell',
  SAI: 'Carlos Sainz',
  SAR: 'Logan Sargeant',
  STR: 'Lance Stroll',
  TSU: 'Yuki Tsunoda',
  VER: 'Max Verstappen',
  VET: 'Sebastian Vettel',
  ZHO: 'Guanyu Zhou',
};

export function getDriverFullName(abbr: string, provided?: string | null): string {
  const clean = provided?.trim();
  if (clean) return clean;
  return DRIVER_FULL_NAMES[abbr.trim().toUpperCase()] ?? '';
}

function toShortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return fullName.trim();
  const initial = parts[0].charAt(0).toUpperCase();
  const surname = parts.slice(1).join(' ');
  return `${initial}. ${surname}`;
}

export function formatDriverName(
  code: string | null | undefined,
  mode: DriverNameMode = 'full',
  providedFullName?: string | null,
): string {
  const upper = (code ?? '').trim().toUpperCase();
  if (!upper) return '';
  if (mode === 'code') return upper;
  const full = getDriverFullName(upper, providedFullName);
  if (!full) return upper;
  if (mode === 'short') return toShortName(full);
  return full;
}
