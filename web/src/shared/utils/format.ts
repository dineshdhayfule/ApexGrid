export const STAGE_ORDER: readonly string[] = [
  'pre_fp1',
  'after_fp1',
  'after_fp2',
  'after_fp3',
  'after_sprint_qualifying',
  'after_sprint_race',
  'after_qualifying',
  'before_race',
  'post_race',
];

export function sortStagesChronologically(stages: string[]): string[] {
  const rank = (s: string) => {
    const idx = STAGE_ORDER.indexOf(s);
    return idx === -1 ? STAGE_ORDER.length : idx;
  };
  return [...stages].sort((a, b) => rank(a) - rank(b));
}

export const STAGE_LABELS: Record<string, string> = {
  pre_fp1: 'Pre-FP1',
  after_fp1: 'After FP1',
  after_fp2: 'After FP2',
  after_fp3: 'After FP3',
  after_sprint_qualifying: 'After Sprint Q',
  after_sprint_race: 'After Sprint',
  after_qualifying: 'After Qualifying',
  before_race: 'Before Race',
  post_race: 'Post-Race',
};

export function isPredictionStage(value: string): value is import('../api/types').PredictionStage {
  return STAGE_ORDER.includes(value);
}

export function formatCompactModel(name: string | null | undefined): string {
  if (!name) return 'Auto';
  const weights = name.match(/(\d+)%\s*RF\s*\/\s*(\d+)%\s*XGB\s*\/\s*(\d+)%\s*Ridge/i);
  if (weights) {
    const prefix = name.toLowerCase().includes('prior') ? 'Prior' : 'Multi-Model';
    return `${prefix} ${weights[1]}/${weights[2]}/${weights[3]}`;
  }
  return name.length > 26 ? `${name.slice(0, 24)}…` : name;
}

const UNCLASSIFIED_PATTERN = /\b(dnf|dns|dsq|dq|ret|retired|disqualified|withdrew|withdrawn|not\s+classified|nc|dnp|dnq|black\s+flag|accident|crash|collision|debris|chassis|engine|gearbox|hydraulics|brakes|power\s*unit|electrical|electronics|suspension|puncture|overheating|oil|fuel|water|fire|excluded|did\s+not\s+start|did\s+not\s+finish|spun|mechanical|damage|transmission|turbo|ers|exhaust|cooling|battery|radiator|floor|steering|wheel|differential|throttle|driveshaft|halfshaft|clutch|stalled|front\s+wing|rear\s+wing|vibrations|illness)\b/i;

export function isDnsStatus(status: string | null | undefined): boolean {
  const s = String(status ?? '').toLowerCase().trim();
  if (!s) return false;
  return /\b(did\s+not\s+start|dns)\b/i.test(s);
}

export function formatStatusFallback(status: string | null | undefined): string {
  const trimmed = String(status ?? '').trim();
  return trimmed || 'Unknown';
}

export function isClassifiedStatus(status: string | null | undefined): boolean {
  const s = String(status ?? '').toLowerCase().trim();
  if (!s) return false;
  if (UNCLASSIFIED_PATTERN.test(s)) return false;
  if (s === 'finished' || s === 'classified' || s === 'lapped') return true;
  if (/^\+\d+\s*lap/.test(s) || /^\+\d+(?:\.\d+)?s?$/.test(s)) return true;
  return false;
}

/**
 * Converts a numeric probability to a 0–100 percentage scale.
 * Defaults to 'percent' (already 0–100) so genuine values in (0, 1] such as
 * 0.7% are never erroneously multiplied by 100. Pass 'unit' for 0–1 ratios
 * such as pairwise_accuracy.
 */
export function normalizePct(
  val: number | null | undefined,
  scale: 'percent' | 'unit' = 'percent',
): number | null {
  if (val == null || !Number.isFinite(val)) return null;
  const pct = scale === 'unit' ? val * 100 : val;
  return Number.isFinite(pct) ? pct : null;
}

export function getPodiumColor(pos: number): string {
  if (pos === 1) return '#fbbf24';
  if (pos === 2) return '#d4d4d8';
  if (pos === 3) return '#cd7f32';
  return '#38bdf8';
}

export function getPodiumColorVar(pos: number): string {
  if (pos === 1) return 'var(--medal-gold)';
  if (pos === 2) return 'var(--medal-silver)';
  if (pos === 3) return 'var(--medal-bronze)';
  return 'var(--ice)';
}

export function resolveStartingGrid(row: {
  actual_starting_grid?: number | null;
  qualifying_position?: number | null;
}): number | null {
  return row.actual_starting_grid ?? row.qualifying_position ?? null;
}

export function ariaSortFor<T extends string>(
  sortKey: T,
  sortDir: 'asc' | 'desc',
  key: T,
): 'ascending' | 'descending' | 'none' {
  return sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
}
