// Constructor stripe palette (exact keys)
const TEAM_COLORS: Record<string, string> = {
  'red bull racing': '#3B82F6',
  'red bull': '#3B82F6',
  mercedes: '#27F4D2',
  ferrari: '#FF2A3A',
  mclaren: '#FF8000',
  'aston martin': '#229971',
  alpine: '#0093CC',
  williams: '#64C4FF',
  'racing bulls': '#7FA6FF',
  rb: '#7FA6FF',
  alphatauri: '#4E7C9B',
  'haas f1 team': '#9CA3AF',
  haas: '#9CA3AF',
  audi: '#F0F0F5',
  sauber: '#52E252',
  'kick sauber': '#52E252',
  'alfa romeo': '#C92D4B',
  cadillac: '#D4AF37',
};

// Specific constructor prefixes ordered ahead of engine-supplier suffixes
// (e.g. "McLaren Mercedes", "Haas Ferrari", "Kick Sauber Ferrari").
const ORDERED_CONSTRUCTOR_PATTERNS: ReadonlyArray<[string, string]> = [
  ['aston martin', '#229971'],
  ['kick sauber', '#52E252'],
  ['red bull racing', '#3B82F6'],
  ['racing bulls', '#7FA6FF'],
  ['haas f1 team', '#9CA3AF'],
  ['alfa romeo', '#C92D4B'],
  ['alphatauri', '#4E7C9B'],
  ['mclaren', '#FF8000'],
  ['williams', '#64C4FF'],
  ['alpine', '#0093CC'],
  ['red bull', '#3B82F6'],
  ['sauber', '#52E252'],
  ['haas', '#9CA3AF'],
  ['audi', '#F0F0F5'],
  ['cadillac', '#D4AF37'],
  ['mercedes', '#27F4D2'],
  ['ferrari', '#FF2A3A'],
];

function deterministicFallbackColor(key: string): string {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  // Map into [0, 295) then skip purple hues [255, 320]
  const raw = (hash >>> 0) % 295;
  const hue = raw >= 255 ? raw + 65 : raw;
  return `hsl(${hue}, 72%, 58%)`;
}

export function normalizeTeamName(rawName: string | undefined | null): string {
  const trimmed = (rawName ?? '').trim();
  if (!trimmed) return '';
  const key = trimmed.toLowerCase();
  const CANONICAL_RULES: ReadonlyArray<[string, string]> = [
    ['aston martin', 'Aston Martin'],
    ['kick sauber', 'Kick Sauber'],
    ['red bull racing', 'Red Bull Racing'],
    ['racing bulls', 'Racing Bulls'],
    ['haas f1 team', 'Haas F1 Team'],
    ['alfa romeo', 'Alfa Romeo'],
    ['alphatauri', 'AlphaTauri'],
    ['mclaren', 'McLaren'],
    ['williams', 'Williams'],
    ['alpine', 'Alpine'],
    ['red bull', 'Red Bull Racing'],
    ['sauber', 'Kick Sauber'],
    ['haas', 'Haas F1 Team'],
    ['audi', 'Audi'],
    ['cadillac', 'Cadillac'],
    ['mercedes', 'Mercedes'],
    ['ferrari', 'Ferrari'],
  ];
  for (const [pattern, canonical] of CANONICAL_RULES) {
    if (key.includes(pattern)) return canonical;
  }
  if (/\brb\b/.test(key)) return 'RB';
  return trimmed;
}

export function getTeamColor(
  teamName: string | undefined | null,
  overrideColor?: string | null,
): string {
  if (overrideColor && /^#[0-9a-f]{3,8}$/i.test(overrideColor.trim())) {
    return overrideColor.trim();
  }
  if (!teamName) return '#8a8a93';
  const key = teamName.trim().toLowerCase();
  if (!key) return '#8a8a93';
  if (TEAM_COLORS[key]) return TEAM_COLORS[key];
  for (const [pattern, color] of ORDERED_CONSTRUCTOR_PATTERNS) {
    if (key.includes(pattern)) return color;
  }
  if (/\brb\b/.test(key)) return '#7FA6FF';
  return deterministicFallbackColor(key);
}
