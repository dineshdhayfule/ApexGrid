import { isClassifiedStatus, normalizePct, resolveStartingGrid } from '../../shared/utils/format';
import type { DriverPredictionRow, PredictionStage } from '../../shared/api/types';

export const DEFAULT_STANDARD_STAGES: PredictionStage[] = [
  'pre_fp1',
  'after_fp1',
  'after_fp2',
  'after_fp3',
  'after_qualifying',
  'before_race',
  'post_race',
];

export const SHORT_STAGE_LABELS: Record<string, string> = {
  pre_fp1: 'Pre',
  after_fp1: 'FP1',
  after_fp2: 'FP2',
  after_fp3: 'FP3',
  after_sprint_qualifying: 'SQ',
  after_sprint_race: 'SPR',
  after_qualifying: 'Q',
  before_race: 'Grid',
  post_race: 'Race',
};

export type SortKey =
  | 'predicted_position'
  | 'abbreviation'
  | 'actual_starting_grid'
  | 'delta'
  | 'expected_finish'
  | 'p10_p90_spread'
  | 'win_probability'
  | 'top3_probability'
  | 'points_probability'
  | 'dnf_probability'
  | 'recommended_strategy'
  | 'actual_position';

export type QuickFilter = 'all' | 'top10' | 'high_dnf' | 'pinned';
export type SplitPanel = 'flow' | 'odds' | 'focus' | 'stints' | 'pulse';

export const SPLIT_PANELS: Array<{ key: SplitPanel; label: string; title: string }> = [
  { key: 'flow', label: 'Flow', title: 'Grid → Predicted → Actual dumbbell flow' },
  { key: 'odds', label: 'Odds', title: '100% stacked outcome probability bars' },
  { key: 'focus', label: 'Focus', title: 'Selected driver & teammate inspector' },
  { key: 'stints', label: 'Stints', title: 'Pit strategy & tyre stint timeline' },
  { key: 'pulse', label: 'Summary', title: 'Win contenders, biggest movers & DNF risk' },
];

export function parseAllPitLaps(raw: string | null | undefined): number[] {
  if (!raw) return [];
  const parenMatch = raw.match(/\(([^)]+)\)/);
  const inner = parenMatch ? parenMatch[1] : raw;
  const lapSection = inner.match(/L(?:ap)?\s*([\d,\s/&+-]+)/i);
  if (!lapSection) return [];
  return lapSection[1]
    .split(/[,/&-]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0 && n < 120);
}

export function fmtFixed(val: number | null | undefined, digits: number): string {
  return val != null && Number.isFinite(val) ? val.toFixed(digits) : '';
}

export function pct(val: number | null | undefined): number {
  return normalizePct(val, 'percent') ?? 0;
}

export function formatPosRange(low: number | null | undefined, high: number | null | undefined): string {
  if (low == null || high == null) return '-';
  return `P${Math.round(low)}–P${Math.round(high)}`;
}

export function clamp01(val: number): number {
  return Math.min(1, Math.max(0, val));
}

export function getStrategyAccent(stops: number | null | undefined): string {
  if (stops === 1) return 'var(--ice)';
  if (stops === 2) return 'var(--amber)';
  if (stops != null && stops >= 3) return 'var(--red)';
  return 'var(--text-muted)';
}

export interface ParsedStrategy {
  compounds: string[];
  lapLabel: string | null;
  stopsLabel: string;
}

export function parseStrategy(raw: string | null | undefined, optimalStops: number | null | undefined): ParsedStrategy | null {
  if (!raw) return null;
  const stopsMatch = raw.match(/(\d+)\s*-?\s*stop/i);
  const stopsLabel = stopsMatch
    ? `${stopsMatch[1]}S`
    : optimalStops != null
      ? `${optimalStops}S`
      : '-';
  const parenMatch = raw.match(/\(([^)]+)\)/);
  const inner = parenMatch ? parenMatch[1] : raw;
  const lapMatch = inner.match(/L(?:ap)?\s*(\d+(?:\s*[,/&-]\s*\d+)*)/i);
  const lapLabel = lapMatch ? `L${lapMatch[1].replace(/\s+/g, '')}` : null;
  const compTokens = inner
    .split(/[\s,]+/)[0]
    ?.split(/[-/>]+/)
    .map((c) => c.trim().toUpperCase())
    .filter((c) => ['S', 'M', 'H', 'I', 'W', 'SOFT', 'MED', 'MEDIUM', 'HARD', 'INTER', 'WET'].includes(c))
    .map((c) => c[0]);
  return {
    compounds: compTokens ?? [],
    lapLabel,
    stopsLabel,
  };
}

export function compoundColor(code: string): string {
  if (code === 'S') return 'var(--red)';
  if (code === 'M') return 'var(--amber)';
  if (code === 'H') return 'var(--medal-silver)';
  if (code === 'I') return 'var(--green)';
  if (code === 'W') return 'var(--ice)';
  return 'var(--text-muted)';
}

export function compoundTextColor(code: string): string {
  if (code === 'S') return 'var(--red-text)';
  if (code === 'M') return 'var(--amber)';
  if (code === 'H') return 'var(--text)';
  if (code === 'I') return 'var(--green)';
  if (code === 'W') return 'var(--ice)';
  return 'var(--text-muted)';
}

export function compoundContrastColor(code: string): string {
  return code === 'S' ? 'var(--text)' : 'var(--bg)';
}

export function getStrategySortValue(r: DriverPredictionRow): number | null {
  const parsed = parseStrategy(r.recommended_strategy, r.optimal_stops);
  if (r.optimal_stops == null && !parsed) return null;
  const stops = r.optimal_stops ?? (parsed ? parseInt(parsed.stopsLabel, 10) || 9 : 9);
  const lapMatch = r.recommended_strategy?.match(/L(?:ap)?\s*(\d+)/i);
  const lap = lapMatch ? Number(lapMatch[1]) : 99;
  const delta = r.strategy_delta_sec != null && Number.isFinite(r.strategy_delta_sec) ? r.strategy_delta_sec : 0;
  return stops * 10000 + lap * 100 + delta;
}

export function getSortValue(r: DriverPredictionRow, key: SortKey): string | number | null {
  if (key === 'delta') {
    const g = resolveStartingGrid(r);
    const p = r.predicted_position;
    return g != null && p != null ? g - p : null;
  }
  if (key === 'p10_p90_spread') {
    return r.p90 != null && r.p10 != null ? r.p90 - r.p10 : null;
  }
  if (key === 'recommended_strategy') {
    return getStrategySortValue(r);
  }
  if (key === 'actual_position') {
    if (r.actual_position != null && Number.isFinite(r.actual_position)) {
      const classified = r.actual_status != null ? isClassifiedStatus(r.actual_status) : true;
      return classified ? r.actual_position : 100 + r.actual_position;
    }
    return null;
  }
  if (
    key === 'win_probability' ||
    key === 'top3_probability' ||
    key === 'points_probability' ||
    key === 'dnf_probability'
  ) {
    return pct(r[key]);
  }
  const raw = r[key];
  return raw === undefined ? null : raw;
}

export function posToPct(pos: number, maxField: number): number {
  return ((Math.max(1, Math.min(maxField, pos)) - 1) / Math.max(1, maxField - 1)) * 100;
}

export function getActErrorInfo(predPos: number | null, actPos: number | null | undefined, actClassified: boolean) {
  if (!actClassified || predPos == null || actPos == null) return null;
  const diff = predPos - actPos;
  const abs = Math.abs(diff);
  const cls = abs <= 1 ? 'hit' : abs === 2 ? 'close' : 'miss';
  const label = diff === 0 ? '±0' : diff > 0 ? `+${diff}` : `${diff}`;
  return { diff, abs, cls, label };
}
