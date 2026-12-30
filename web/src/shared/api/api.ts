import type {
  CircuitTopology,
  DriverDelta,
  DriverPredictionRow,
  EvaluationDetailResponse,
  EvaluationsListResponse,
  EvaluationSummary,
  ModelComparisonResponse,
  ModelComparisonRow,
  ModelManifest,
  PredictionResultPayload,
  RoundSummary,
  RoundsResponse,
  SeasonOverviewDriverPoint,
  SeasonOverviewResponse,
  SeasonOverviewRound,
  SeasonSummaryMetrics,
  ChampionshipProjection,
  StageStatus,
  WeekendSession,
} from './types';
import {
  isClassifiedStatus,
  isDnsStatus,
  sortStagesChronologically,
  STAGE_LABELS,
} from '../utils/format';

interface StaticCircuitRecord {
  round: number;
  track_key: string;
  display_name: string;
  circuit_name: string;
  country: string;
  location: string;
  event_date: string | null;
  weekend_start_utc?: string | null;
  weekend_end_utc?: string | null;
  timezone?: string | null;
  is_sprint: boolean;
  sessions?: WeekendSession[];
  topology: CircuitTopology;
}

interface StaticCircuitsFile {
  season: number;
  count: number;
  circuits: StaticCircuitRecord[];
}

interface StaticArchiveDriverRow {
  abbr: string;
  team: string;
  team_color?: string | null;
  quali_pos: number | null;
  grid_pos: number | null;
  is_pit_lane_start?: boolean;
  predicted_pos: number | null;
  expected_finish: number | null;
  median_finish?: number | null;
  expected_points?: number | null;
  p5?: number | null;
  p10?: number | null;
  p25?: number | null;
  p50?: number | null;
  p75?: number | null;
  p90?: number | null;
  p95?: number | null;
  win_prob: number;
  top3_prob: number;
  top5_prob: number;
  points_prob: number;
  dnf_prob: number;
  strategy?: string | null;
  optimal_stops?: number | null;
  strategy_delta_sec?: number | null;
  actual_pos: number | null;
  actual_status: string | null;
  actual_points: number | null;
  sprint_pos?: number | null;
  sprint_points?: number | null;
  sprint_status?: string | null;
}

interface StaticArchiveEvaluation {
  starters: number | null;
  classified: number | null;
  dnf_count: number | null;
  dns_count: number | null;
  mae_expected: number | null;
  mae_predicted: number | null;
  spearman: number | null;
  top3_overlap: number | null;
  top5_overlap: number | null;
  top10_overlap: number | null;
  win_brier?: number | null;
  podium_brier: number | null;
  points_brier?: number | null;
  dnf_brier: number | null;
  rps?: number | null;
  win_log_loss?: number | null;
  podium_log_loss?: number | null;
  cv_mae?: number | null;
  dnf_accuracy: number | null;
}

interface StaticStageSnapshot {
  stage: string;
  evaluated: boolean;
  status_quality: string | null;
  winner_hit: boolean;
  winner_in_podium: boolean;
  n_simulations?: number | null;
  model_name?: string | null;
  selection_method?: string | null;
  selection_mae?: number | null;
  weights?: { rf?: number | null; xgb?: number | null; ridge?: number | null };
  evaluation: StaticArchiveEvaluation;
  model_comparison?: ModelComparisonRow[];
  predictions: StaticArchiveDriverRow[];
}

interface StaticArchiveRound extends StaticStageSnapshot {
  round: number;
  track_key: string;
  race_name: string;
  championship_projection?: ChampionshipProjection | null;
  stages?: Record<string, StaticStageSnapshot>;
}

interface StaticSeasonIndexRound {
  round: number;
  track_key: string;
  race_name: string;
  stage?: string;
  evaluated?: boolean;
  status_quality?: string | null;
  winner_hit?: boolean;
  winner_in_podium?: boolean;
  n_simulations?: number | null;
  model_name?: string | null;
  selection_method?: string | null;
  selection_mae?: number | null;
  weights?: { rf?: number | null; xgb?: number | null; ridge?: number | null };
  cached_stages?: string[];
  driver_count?: number;
  starters?: number | null;
  evaluation?: StaticArchiveEvaluation;
}

interface StaticSeasonIndexFile {
  schema_version: number;
  season: number;
  model_mode?: string;
  n_simulations?: number | null;
  summary: SeasonSummaryMetrics;
  rounds: StaticSeasonIndexRound[];
}

interface StaticSeasonFile {
  schema_version: number;
  season: number;
  model_mode?: string;
  n_simulations?: number | null;
  summary: SeasonSummaryMetrics;
  rounds: StaticArchiveRound[];
}

const DEFAULT_REMOTE_DATA_BASE = '/data';
const ENV_DATA_BASE = (import.meta.env.VITE_DATA_BASE_URL || '').trim().replace(/\/+$/, '');
const REMOTE_DATA_BASE = ENV_DATA_BASE || DEFAULT_REMOTE_DATA_BASE;
const LOCAL_DATA_BASE = `${import.meta.env.BASE_URL}data`;

const MAX_CACHED_SEASONS = 6;

class LruPromiseCache<K, V> {
  private readonly maxEntries: number;
  private readonly store = new Map<K, V>();

  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }

  get(key: K): V | undefined {
    const val = this.store.get(key);
    if (val !== undefined) {
      this.store.delete(key);
      this.store.set(key, val);
    }
    return val;
  }

  set(key: K, val: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) {
        this.store.delete(oldest);
      }
    }
    this.store.set(key, val);
  }

  delete(key: K): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

let manifestCachePromise: Promise<ModelManifest> | null = null;
const circuitsCache = new LruPromiseCache<number, Promise<StaticCircuitsFile>>(MAX_CACHED_SEASONS);
const seasonIndexCache = new LruPromiseCache<number, Promise<StaticSeasonIndexFile>>(MAX_CACHED_SEASONS);
const seasonCache = new LruPromiseCache<number, Promise<StaticSeasonFile>>(MAX_CACHED_SEASONS);

function buildDataCandidates(relPath: string): string[] {
  const localUrl = `${LOCAL_DATA_BASE}/${relPath}`;
  const remoteUrl = `${REMOTE_DATA_BASE}/${relPath}`;
  const defaultRemoteUrl = `${DEFAULT_REMOTE_DATA_BASE}/${relPath}`;

  if (import.meta.env.DEV) {
    const urls = [localUrl];
    if (ENV_DATA_BASE) {
      urls.push(`${ENV_DATA_BASE}/${relPath}`);
    }
    if (!urls.includes(defaultRemoteUrl)) {
      urls.push(defaultRemoteUrl);
    }
    return urls;
  }

  return remoteUrl === localUrl ? [remoteUrl] : [remoteUrl, localUrl];
}

const FETCH_TIMEOUT_MS = 12_000;

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function validateArchivePayload<T>(relPath: string, data: unknown): T {
  if (!isRecord(data)) {
    throw new Error(`Invalid JSON object for '${relPath}'`);
  }
  if (relPath.startsWith('circuits_') && (!Array.isArray(data.circuits) || !data.circuits.every(isRecord))) {
    throw new Error(`Invalid 'circuits' array in '${relPath}'`);
  }
  if ((relPath.startsWith('predictions_') || relPath.startsWith('season_')) && (!Array.isArray(data.rounds) || !data.rounds.every(isRecord))) {
    throw new Error(`Invalid 'rounds' array in '${relPath}'`);
  }
  if (relPath === 'manifest.json') {
    if (data.seasons !== undefined && !Array.isArray(data.seasons)) {
      throw new Error(`Invalid 'seasons' field in '${relPath}'`);
    }
    if (data.files !== undefined && !isRecord(data.files)) {
      throw new Error(`Invalid 'files' field in '${relPath}'`);
    }
  }
  return data as T;
}

function sanitizeSeasonSummary(raw: unknown): SeasonSummaryMetrics | null {
  if (!isRecord(raw)) return null;
  const numOrZero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    total_rounds: numOrZero(raw.total_rounds),
    predicted_rounds: numOrZero(raw.predicted_rounds),
    evaluated_rounds: numOrZero(raw.evaluated_rounds),
    winner_hits: numOrZero(raw.winner_hits),
    winner_in_podium_hits: numOrZero(raw.winner_in_podium_hits),
    exact_podium_set_hits: numOrZero(raw.exact_podium_set_hits),
    avg_top3_overlap: numOrNull(raw.avg_top3_overlap),
    avg_top5_overlap: numOrNull(raw.avg_top5_overlap),
    avg_top10_overlap: numOrNull(raw.avg_top10_overlap),
    avg_mae_expected: numOrNull(raw.avg_mae_expected),
    avg_spearman: numOrNull(raw.avg_spearman),
    avg_dnf_accuracy: numOrNull(raw.avg_dnf_accuracy),
    avg_win_brier: numOrNull(raw.avg_win_brier),
    avg_podium_brier: numOrNull(raw.avg_podium_brier),
    avg_points_brier: numOrNull(raw.avg_points_brier),
    avg_rps: numOrNull(raw.avg_rps),
    avg_win_log_loss: numOrNull(raw.avg_win_log_loss),
  };
}

async function fetchWithTimeout(
  url: string,
  callerSignal?: AbortSignal,
  timeoutMs = FETCH_TIMEOUT_MS,
  bypassCache = false,
): Promise<Response> {
  if (callerSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const controller = new AbortController();
  let timedOut = false;
  const timerId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onCallerAbort = () => controller.abort();
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: bypassCache ? 'reload' : 'default',
    });
  } catch (err) {
    if (timedOut) {
      throw new Error(`request timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timerId);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

interface FetchJsonOptions {
  bypassCache?: boolean;
  versionTag?: string | null;
}

async function fetchJsonWithFallback<T>(
  relPath: string,
  signal?: AbortSignal,
  options?: FetchJsonOptions,
): Promise<T> {
  const bypassCache = Boolean(options?.bypassCache);
  const versionTag = options?.versionTag?.trim() || null;
  const prefetchMap = (
    globalThis as typeof globalThis & { __APEXGRID_PREFETCH__?: Record<string, Promise<unknown>> }
  ).__APEXGRID_PREFETCH__;
  if (!bypassCache && !ENV_DATA_BASE && prefetchMap && relPath in prefetchMap) {
    const pending = prefetchMap[relPath];
    try {
      const prefetched = await withCallerAbort(pending, signal);
      delete prefetchMap[relPath];
      if (prefetched !== null && prefetched !== undefined) {
        return validateArchivePayload<T>(relPath, prefetched);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      delete prefetchMap[relPath];
      // Fall back to standard fetch candidates
    }
  }

  const requestPath =
    versionTag && !bypassCache
      ? `${relPath}${relPath.includes('?') ? '&' : '?'}v=${encodeURIComponent(versionTag)}`
      : relPath;
  const candidates = buildDataCandidates(requestPath);
  const errors: string[] = [];

  for (const url of candidates) {
    try {
      const res = await fetchWithTimeout(url, signal, FETCH_TIMEOUT_MS, bypassCache);
      if (!res.ok) {
        errors.push(`${url} -> HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`);
        continue;
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        errors.push(`${url} -> unexpected HTML response`);
        continue;
      }
      const json: unknown = await res.json();
      return validateArchivePayload<T>(relPath, json);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      errors.push(`${url} -> ${err instanceof Error ? err.message : 'network/parse error'}`);
    }
  }
  const detail = errors.length > 0 ? ` (${errors.join(' | ')})` : '';
  throw new Error(`Season data '${relPath}' unavailable locally or on data branch${detail}.`);
}

function loadManifest(signal?: AbortSignal, bypassCache = false): Promise<ModelManifest> {
  if (bypassCache) {
    manifestCachePromise = null;
  }
  if (!manifestCachePromise) {
    manifestCachePromise = fetchJsonWithFallback<ModelManifest>('manifest.json', undefined, {
      bypassCache,
    }).catch((err) => {
      manifestCachePromise = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      const year = new Date().getUTCFullYear();
      return {
        schema_version: 2,
        generated_at: '',
        default_season: year,
        model_mode: 'auto',
        seasons: [year],
        files: {},
      };
    });
  }
  return withCallerAbort(manifestCachePromise, signal);
}

async function resolveHistoricalVersionTag(
  year: number,
  kind: 'predictions' | 'circuits' | 'index',
  signal?: AbortSignal,
): Promise<string | null> {
  const currentUtcYear = new Date().getUTCFullYear();
  if (year >= currentUtcYear) return null;
  try {
    const manifest = await loadManifest(signal);
    if (manifest.default_season === year) return null;
    const digest = manifest.files?.[String(year)]?.hashes?.[kind];
    return typeof digest === 'string' && digest.length >= 8 ? digest.slice(0, 8) : null;
  } catch {
    return null;
  }
}

function withCallerAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function loadCircuits(
  year: number,
  signal?: AbortSignal,
  bypassCache = false,
): Promise<StaticCircuitsFile> {
  const existing = !bypassCache ? circuitsCache.get(year) : undefined;
  if (existing) return withCallerAbort(existing, signal);
  const promise = (async () => {
    const versionTag = !bypassCache
      ? await resolveHistoricalVersionTag(year, 'circuits')
      : null;
    return fetchJsonWithFallback<StaticCircuitsFile>(`circuits_${year}.json`, undefined, {
      bypassCache,
      versionTag,
    });
  })().catch((err) => {
    circuitsCache.delete(year);
    throw err;
  });
  circuitsCache.set(year, promise);
  return withCallerAbort(promise, signal);
}

function loadSeasonIndex(
  year: number,
  signal?: AbortSignal,
  bypassCache = false,
): Promise<StaticSeasonIndexFile> {
  const existing = !bypassCache ? seasonIndexCache.get(year) : undefined;
  if (existing) return withCallerAbort(existing, signal);
  const promise = (async () => {
    const versionTag = !bypassCache
      ? await resolveHistoricalVersionTag(year, 'index')
      : null;
    return fetchJsonWithFallback<StaticSeasonIndexFile>(`season_${year}_index.json`, undefined, {
      bypassCache,
      versionTag,
    });
  })().catch((err) => {
    seasonIndexCache.delete(year);
    throw err;
  });
  seasonIndexCache.set(year, promise);
  return withCallerAbort(promise, signal);
}

function loadSeasonPredictions(
  year: number,
  signal?: AbortSignal,
  bypassCache = false,
): Promise<StaticSeasonFile> {
  const existing = !bypassCache ? seasonCache.get(year) : undefined;
  if (existing) return withCallerAbort(existing, signal);
  const promise = (async () => {
    const versionTag = !bypassCache
      ? await resolveHistoricalVersionTag(year, 'predictions')
      : null;
    return fetchJsonWithFallback<StaticSeasonFile>(`predictions_${year}.json`, undefined, {
      bypassCache,
      versionTag,
    });
  })().catch((err) => {
    seasonCache.delete(year);
    throw err;
  });
  seasonCache.set(year, promise);
  return withCallerAbort(promise, signal);
}

export function clearArchiveCache(year?: number): void {
  manifestCachePromise = null;
  if (year != null) {
    circuitsCache.delete(year);
    seasonIndexCache.delete(year);
    seasonCache.delete(year);
  } else {
    circuitsCache.clear();
    seasonIndexCache.clear();
    seasonCache.clear();
  }
}

const STAGE_SESSION_SLUG: Record<string, string | null> = {
  pre_fp1: null,
  after_fp1: 'fp1',
  after_fp2: 'fp2',
  after_fp3: 'fp3',
  after_sprint_qualifying: 'sprint_qualifying',
  after_sprint_race: 'sprint_race',
  after_qualifying: 'qualifying',
  before_race: 'qualifying',
  post_race: 'race',
};

function buildStagesForRound(
  isSprint: boolean,
  cachedStages: string[],
  sessions: WeekendSession[] = [],
): StageStatus[] {
  const defs: Array<{ num: number; key: string; desc: string }> = isSprint
    ? [
        { num: 1, key: 'pre_fp1', desc: 'Pre-weekend baseline priors' },
        { num: 2, key: 'after_fp1', desc: 'FP1 telemetry & pace signals' },
        { num: 3, key: 'after_sprint_qualifying', desc: 'Sprint Shootout grid order' },
        { num: 4, key: 'after_sprint_race', desc: 'Sprint race pace & degradation' },
        { num: 5, key: 'after_qualifying', desc: 'Grand Prix qualifying grid' },
        { num: 6, key: 'before_race', desc: 'Final starting grid & penalties' },
        { num: 7, key: 'post_race', desc: 'Full post-race evaluation archive' },
      ]
    : [
        { num: 1, key: 'pre_fp1', desc: 'Pre-weekend baseline priors' },
        { num: 2, key: 'after_fp1', desc: 'FP1 telemetry & pace signals' },
        { num: 3, key: 'after_fp2', desc: 'FP2 long-run stint degradation' },
        { num: 4, key: 'after_fp3', desc: 'FP3 final practice trim' },
        { num: 5, key: 'after_qualifying', desc: 'Grand Prix qualifying grid' },
        { num: 6, key: 'before_race', desc: 'Final starting grid & penalties' },
        { num: 7, key: 'post_race', desc: 'Full post-race evaluation archive' },
      ];

  const available = new Set(cachedStages);
  const bySlug = new Map(sessions.map((s) => [s.slug, s.utc]));
  return defs.map((d) => {
    const isAvail = available.has(d.key);
    const targetSlug = Object.prototype.hasOwnProperty.call(STAGE_SESSION_SLUG, d.key)
      ? STAGE_SESSION_SLUG[d.key]
      : d.key;
    const scheduledUtc = targetSlug ? (bySlug.get(targetSlug) ?? null) : null;
    return {
      num: d.num,
      key: d.key,
      desc: d.desc,
      status: isAvail ? 'READY' : 'UNAVAILABLE',
      session_slug: targetSlug,
      selectable: isAvail,
      block_reason: isAvail ? null : 'Stage snapshot not yet exported for this round.',
      scheduled_utc: scheduledUtc,
    };
  });
}

function mapPredictionRow(row: StaticArchiveDriverRow): DriverPredictionRow {
  return {
    abbreviation: row.abbr,
    team_name: row.team,
    team_color: row.team_color ?? null,
    qualifying_position: row.quali_pos ?? null,
    grid_penalty:
      row.grid_pos != null && row.quali_pos != null ? row.grid_pos - row.quali_pos : null,
    actual_starting_grid: row.grid_pos ?? null,
    expected_finish: row.expected_finish ?? null,
    exp_finish_classified: row.expected_finish ?? null,
    median_finish: row.median_finish ?? null,
    expected_points: row.expected_points ?? null,
    predicted_position: row.predicted_pos ?? null,
    win_probability: row.win_prob ?? 0,
    top3_probability: row.top3_prob ?? 0,
    top5_probability: row.top5_prob ?? 0,
    points_probability: row.points_prob ?? 0,
    dnf_probability: row.dnf_prob ?? 0,
    p5: row.p5 ?? null,
    p10: row.p10 ?? null,
    p25: row.p25 ?? null,
    p50: row.p50 ?? row.median_finish ?? null,
    p75: row.p75 ?? null,
    p90: row.p90 ?? null,
    p95: row.p95 ?? null,
    ml_expected_finish: row.expected_finish ?? null,
    starting_grid_status: row.is_pit_lane_start ? 'PIT_LANE' : 'GRID',
    is_pit_lane_start: Boolean(row.is_pit_lane_start),
    recommended_strategy: row.strategy ?? null,
    optimal_stops: row.optimal_stops ?? null,
    strategy_delta_sec: row.strategy_delta_sec ?? null,
    actual_position: row.actual_pos ?? null,
    actual_status: row.actual_status ?? null,
  };
}

function computeFallbackCalibration(
  predictions: StaticArchiveDriverRow[],
): {
  winBrier: number | null;
  podiumBrier: number | null;
  pointsBrier: number | null;
  dnfBrier: number | null;
  rps: number | null;
  winLogLoss: number | null;
} {
  const sampleProbs: number[] = [];
  for (const p of predictions) {
    for (const v of [p.win_prob, p.top3_prob, p.top5_prob, p.points_prob, p.dnf_prob]) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) sampleProbs.push(v);
    }
  }
  // Support legacy 0–1 probability exports without corrupting 0–100 percentages
  const maxSample = sampleProbs.length > 0 ? Math.max(...sampleProbs) : null;
  const divisor = maxSample !== null && maxSample <= 1 ? 1 : 100;
  const toUnit = (v: number | null | undefined): number | null => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    const scaled = v / divisor;
    if (!Number.isFinite(scaled) || scaled < 0 || scaled > 1.0001) return null;
    return Math.min(1, Math.max(0, scaled));
  };

  const winSq: number[] = [];
  const podSq: number[] = [];
  const ptsSq: number[] = [];
  const dnfSq: number[] = [];
  const rpsSq: number[] = [];
  const winLl: number[] = [];
  for (const p of predictions) {
    const statusStr = String(p.actual_status ?? '').trim();
    const classified = isClassifiedStatus(p.actual_status);
    const isDns = isDnsStatus(p.actual_status);
    if (isDns) continue;
    if (statusStr.length > 0) {
      const pDnf = toUnit(p.dnf_prob);
      if (pDnf != null) {
        dnfSq.push((pDnf - (classified ? 0 : 1)) ** 2);
      }
    }
    const act = classified && p.actual_pos != null && Number.isFinite(p.actual_pos) && p.actual_pos > 0 ? p.actual_pos : null;
    const pWin = toUnit(p.win_prob);
    const pTop3 = toUnit(p.top3_prob);
    const pTop5 = toUnit(p.top5_prob);
    const pPts = toUnit(p.points_prob);
    const yWin = act != null && act <= 1 ? 1 : 0;
    const yPod = act != null && act <= 3 ? 1 : 0;
    const yTop5 = act != null && act <= 5 ? 1 : 0;
    const yPts = act != null && act <= 10 ? 1 : 0;
    if (pWin != null) {
      winSq.push((pWin - yWin) ** 2);
      const pClip = Math.min(1 - 1e-6, Math.max(1e-6, pWin));
      winLl.push(-(yWin * Math.log(pClip) + (1 - yWin) * Math.log(1 - pClip)));
    }
    if (pTop3 != null) podSq.push((pTop3 - yPod) ** 2);
    if (pPts != null) ptsSq.push((pPts - yPts) ** 2);
    if (pWin != null && pTop3 != null && pTop5 != null && pPts != null) {
      rpsSq.push(
        ((pWin - yWin) ** 2 +
          (pTop3 - yPod) ** 2 +
          (pTop5 - yTop5) ** 2 +
          (pPts - yPts) ** 2) /
          4,
      );
    }
  }
  const avg = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(4)) : null;
  return {
    winBrier: avg(winSq),
    podiumBrier: avg(podSq),
    pointsBrier: avg(ptsSq),
    dnfBrier: avg(dnfSq),
    rps: avg(rpsSq),
    winLogLoss: avg(winLl),
  };
}

function mapEvaluationSummary(round: StaticArchiveRound, year: number): EvaluationSummary {
  const ev = round.evaluation;
  const preds = Array.isArray(round.predictions) ? round.predictions : [];
  const needsFallback =
    Boolean(round.evaluated) &&
    (ev?.win_brier == null ||
      ev?.podium_brier == null ||
      ev?.points_brier == null ||
      ev?.dnf_brier == null ||
      ev?.rps == null ||
      ev?.win_log_loss == null);
  const fallbackCal = needsFallback
    ? computeFallbackCalibration(preds)
    : { winBrier: null, podiumBrier: null, pointsBrier: null, dnfBrier: null, rps: null, winLogLoss: null };
  const winBrierEst = ev?.win_brier == null && fallbackCal.winBrier != null;
  const podBrierEst = ev?.podium_brier == null && fallbackCal.podiumBrier != null;
  const ptsBrierEst = ev?.points_brier == null && fallbackCal.pointsBrier != null;
  const dnfBrierEst = ev?.dnf_brier == null && fallbackCal.dnfBrier != null;
  const rpsEst = ev?.rps == null && fallbackCal.rps != null;
  const winLlEst = ev?.win_log_loss == null && fallbackCal.winLogLoss != null;
  const cvIsSel = ev?.cv_mae == null && round.selection_mae != null;
  return {
    year,
    track_key: round.track_key,
    display_name: round.race_name,
    round_num: round.round,
    stage: round.stage || 'post_race',
    source_file: `predictions_${year}.json`,
    metrics: {
      mae_expected_finish: ev?.mae_expected ?? null,
      mae_predicted_pos: ev?.mae_predicted ?? null,
      spearman: ev?.spearman ?? null,
      win_brier: ev?.win_brier ?? fallbackCal.winBrier,
      win_brier_estimated: winBrierEst,
      podium_brier: ev?.podium_brier ?? fallbackCal.podiumBrier,
      podium_brier_estimated: podBrierEst,
      points_brier: ev?.points_brier ?? fallbackCal.pointsBrier,
      points_brier_estimated: ptsBrierEst,
      dnf_brier: ev.dnf_brier ?? fallbackCal.dnfBrier,
      dnf_brier_estimated: dnfBrierEst,
      rps: ev.rps ?? fallbackCal.rps,
      rps_estimated: rpsEst,
      win_log_loss: ev.win_log_loss ?? fallbackCal.winLogLoss,
      win_log_loss_estimated: winLlEst,
      podium_log_loss: ev.podium_log_loss ?? null,
      top10_hit_rate: ev.top10_overlap != null ? (ev.top10_overlap / 10) * 100 : null,
      top10_hits: ev.top10_overlap ?? null,
      top5_overlap: ev.top5_overlap ?? null,
      top3_overlap: ev.top3_overlap ?? null,
      dnf_accuracy: ev.dnf_accuracy ?? null,
      classified_count: ev.classified ?? null,
      dnf_count: ev.dnf_count ?? null,
      dns_count: ev.dns_count ?? null,
      starters_count: ev.starters ?? null,
      cv_mae: ev.cv_mae ?? round.selection_mae ?? null,
      cv_mae_is_selection: cvIsSel,
    },
  };
}

export const api = {
  manifest: (signal?: AbortSignal, options?: { bypassCache?: boolean }): Promise<ModelManifest> =>
    loadManifest(signal, Boolean(options?.bypassCache)),

  rounds: async (
    year: number,
    signal?: AbortSignal,
    options?: { bypassCache?: boolean },
  ): Promise<RoundsResponse> => {
    const bypassCache = Boolean(options?.bypassCache);
    const manifest = await loadManifest(signal, bypassCache).catch(() => null);
    const hasSeasonIndex = Boolean(manifest?.files?.[String(year)]?.index);
    const [circuitsFile, seasonMeta] = await Promise.all([
      loadCircuits(year, signal, bypassCache),
      hasSeasonIndex
        ? loadSeasonIndex(year, signal, bypassCache).catch((err) => {
            if (err instanceof DOMException && err.name === 'AbortError') {
              throw err;
            }
            return loadSeasonPredictions(year, signal, bypassCache);
          })
        : loadSeasonPredictions(year, signal, bypassCache),
    ]);
    const circuitList = Array.isArray(circuitsFile?.circuits) ? circuitsFile.circuits : [];
    const roundList = Array.isArray(seasonMeta?.rounds) ? seasonMeta.rounds : [];
    const archiveByTrack = new Map<string, StaticSeasonIndexRound | StaticArchiveRound>(
      roundList.map((r) => [r.track_key, r]),
    );

    const summaryObj = sanitizeSeasonSummary(seasonMeta.summary);
    const rounds: RoundSummary[] = circuitList.map((c) => {
      const arch = archiveByTrack.get(c.track_key);
      const driverCount =
        arch && 'driver_count' in arch && typeof arch.driver_count === 'number'
          ? arch.driver_count
          : arch && 'predictions' in arch && Array.isArray(arch.predictions)
            ? arch.predictions.length
            : 0;
      const hasArchive = Boolean(arch && driverCount > 0);
      const rawStages =
        arch && 'cached_stages' in arch && Array.isArray(arch.cached_stages) && arch.cached_stages.length > 0
          ? arch.cached_stages
          : arch
            ? Array.from(
                new Set([
                  arch.stage || 'post_race',
                  ...('stages' in arch && arch.stages ? Object.keys(arch.stages) : []),
                ]),
              )
            : [];
      const cachedStages = sortStagesChronologically(rawStages);
      const starters =
        (arch && 'starters' in arch ? arch.starters : undefined) ??
        arch?.evaluation?.starters ??
        driverCount;
      const sessions = c.sessions ?? [];
      return {
        year,
        round_number: c.round,
        track_key: c.track_key,
        display_name: c.display_name,
        circuit_name: c.circuit_name,
        country: c.country,
        location: c.location || '',
        event_date: c.event_date ?? null,
        weekend_start_utc: c.weekend_start_utc ?? null,
        weekend_end_utc: c.weekend_end_utc ?? null,
        timezone: c.timezone ?? null,
        is_sprint: Boolean(c.is_sprint),
        sessions,
        topology: c.topology,
        stages: buildStagesForRound(Boolean(c.is_sprint), cachedStages, sessions),
        readiness: {
          is_ready: hasArchive,
          classification: hasArchive ? 'VALIDATED' : 'PENDING',
          expected_grid_size: starters,
          completed_historical_rounds: summaryObj?.evaluated_rounds ?? 0,
          total_training_rounds: summaryObj?.total_rounds ?? roundList.length,
          driver_observations: driverCount,
          can_walk_forward: hasArchive,
          items: hasArchive
            ? [
                {
                  status: 'VALIDATED',
                  message: `Static ${year} auto archive loaded (${arch?.stage || 'post_race'}) with ${driverCount} drivers.`,
                },
                {
                  status: arch?.evaluated ? 'OK' : 'PENDING',
                  message: arch?.evaluated
                    ? 'Zero-leakage walk-forward tournament selection verified against official race classification.'
                    : 'Prediction archive available; awaiting post-race classification evaluation.',
                },
              ]
            : [
                {
                  status: 'PENDING',
                  message: `No exported ${year} prediction archive found for this round yet.`,
                },
              ],
        },
        cached_stages: cachedStages,
        has_evaluation: Boolean(arch?.evaluated),
        model_name: arch?.model_name ?? 'auto',
        selection_method: arch?.selection_method ?? null,
        selection_mae: arch?.selection_mae ?? null,
        weights: arch?.weights
          ? {
              rf: arch.weights.rf ?? 0,
              xgb: arch.weights.xgb ?? 0,
              ridge: arch.weights.ridge ?? 0,
            }
          : null,
      };
    });

    return {
      year,
      count: rounds.length,
      source: 'data_branch_auto',
      rounds,
    };
  },

  prediction: async (
    year: number,
    trackKey: string,
    requestedStage?: string,
    signal?: AbortSignal,
  ): Promise<PredictionResultPayload | null> => {
    const seasonFile = await loadSeasonPredictions(year, signal);
    const roundList = Array.isArray(seasonFile?.rounds) ? seasonFile.rounds : [];
    const round = roundList.find((r) => r.track_key === trackKey);
    if (!round) return null;
    const hasExactStage = Boolean(
      requestedStage &&
        ((round.stages && round.stages[requestedStage]) ||
          (round.stage || 'post_race') === requestedStage),
    );
    const snap =
      requestedStage && round.stages && round.stages[requestedStage]
        ? round.stages[requestedStage]
        : round;
    const resolvedStage = snap.stage || 'post_race';
    const stageFallback = Boolean(requestedStage && !hasExactStage);
    const warnings: string[] = [];
    if (stageFallback && requestedStage) {
      const reqLabel = STAGE_LABELS[requestedStage] || requestedStage;
      const resLabel = STAGE_LABELS[resolvedStage] || resolvedStage;
      warnings.push(
        `Requested stage '${reqLabel}' is not exported for this round; showing '${resLabel}' snapshot instead.`,
      );
    }
    const rawSimulations =
      snap.n_simulations ??
      round.n_simulations ??
      seasonFile.n_simulations ??
      null;
    const nSimulations = rawSimulations ?? 10000;
    const nSimulationsEstimated = rawSimulations == null;
    return {
      year,
      track_key: round.track_key,
      display_name: round.race_name,
      round_num: round.round,
      stage: resolvedStage,
      requested_stage: requestedStage,
      stage_fallback: stageFallback,
      warnings,
      n_simulations: nSimulations,
      n_simulations_estimated: nSimulationsEstimated,
      model: 'auto',
      model_name: snap.model_name ?? 'Auto (Walk-Forward)',
      selection_method: snap.selection_method ?? 'Dynamic Walk-Forward Tournament Winner',
      selection_mae: snap.selection_mae ?? null,
      weights: snap.weights
        ? {
            rf: snap.weights.rf ?? 0,
            xgb: snap.weights.xgb ?? 0,
            ridge: snap.weights.ridge ?? 0,
          }
        : null,
      weekend_only: false,
      capabilities: {
        race_pace_intelligence: true,
        tire_degradation_modeling: true,
        pit_strategy_simulator: true,
        race_control_model: true,
        weather_aware_prediction: true,
      },
      source: 'cached_artifact',
      model_comparison: Array.isArray(snap.model_comparison)
        ? snap.model_comparison
        : Array.isArray(round.model_comparison)
          ? round.model_comparison
          : [],
      rows: (Array.isArray(snap.predictions) ? snap.predictions : []).map(mapPredictionRow),
    };
  },

  evaluations: async (
    year = new Date().getUTCFullYear(),
    signal?: AbortSignal,
  ): Promise<EvaluationsListResponse> => {
    const seasonFile = await loadSeasonPredictions(year, signal);
    const roundList = Array.isArray(seasonFile?.rounds) ? seasonFile.rounds : [];
    const evaluations = roundList
      .filter((r) => r.evaluated)
      .map((r) => mapEvaluationSummary(r, year));
    return { count: evaluations.length, evaluations };
  },

  evaluationSeasonOverview: async (
    year: number,
    signal?: AbortSignal,
  ): Promise<SeasonOverviewResponse> => {
    const seasonFile = await loadSeasonPredictions(year, signal);
    const roundList = Array.isArray(seasonFile?.rounds) ? seasonFile.rounds : [];
    const rounds: SeasonOverviewRound[] = roundList.map((r) => {
      const preds = Array.isArray(r.predictions) ? r.predictions : [];
      const sortedPreds = [...preds].sort(
        (a, b) => (a.predicted_pos ?? 999) - (b.predicted_pos ?? 999),
      );
      const predWinner =
        sortedPreds.find((p) => p.predicted_pos === 1)?.abbr ??
        sortedPreds[0]?.abbr ??
        null;
      const actualWinner =
        preds.find((p) => p.actual_pos === 1 && isClassifiedStatus(p.actual_status))?.abbr ??
        null;
      const drivers: SeasonOverviewDriverPoint[] = preds.map((p) => {
        const classified = isClassifiedStatus(p.actual_status);
        return {
          abbreviation: p.abbr,
          team_name: p.team,
          quali_pos: p.quali_pos ?? null,
          grid: p.grid_pos ?? null,
          is_pit_lane_start: Boolean(p.is_pit_lane_start),
          predicted_position: p.predicted_pos ?? null,
          expected_finish: p.expected_finish ?? null,
          actual_position: p.actual_pos ?? null,
          delta:
            classified && p.actual_pos != null && p.actual_pos > 0 && p.predicted_pos != null
              ? p.predicted_pos - p.actual_pos
              : null,
          points: p.actual_points ?? null,
          status: p.actual_status ?? null,
          sprint_pos: p.sprint_pos ?? null,
          sprint_points: p.sprint_points ?? null,
          sprint_status: p.sprint_status ?? null,
          win_probability: p.win_prob ?? null,
          podium_probability: p.top3_prob ?? null,
          points_probability: p.points_prob ?? null,
          dnf_probability: p.dnf_prob ?? null,
          optimal_stops: p.optimal_stops ?? null,
        };
      });
      return {
        year,
        round_num: r.round,
        track_key: r.track_key,
        display_name: r.race_name,
        stage: r.stage || 'post_race',
        source: `archive_${year}`,
        evaluated: Boolean(r.evaluated),
        model_name: r.model_name ?? 'auto',
        selection_method: r.selection_method ?? null,
        status_quality: r.status_quality ?? null,
        winner_hit: Boolean(r.winner_hit),
        winner_in_podium: Boolean(r.winner_in_podium),
        pred_winner: predWinner,
        actual_winner: actualWinner,
        mae_expected: r.evaluation?.mae_expected ?? null,
        mae_predicted: r.evaluation?.mae_predicted ?? null,
        spearman: r.evaluation?.spearman ?? null,
        model_comparison: r.model_comparison ?? [],
        drivers,
        championship_projection: r.championship_projection ?? null,
      };
    });

    return {
      year,
      source: `archive_${year}`,
      summary: sanitizeSeasonSummary(seasonFile.summary),
      rounds,
    };
  },

  evaluationDetail: async (
    year: number,
    track: string,
    signal?: AbortSignal,
  ): Promise<EvaluationDetailResponse> => {
    const seasonFile = await loadSeasonPredictions(year, signal);
    const roundList = Array.isArray(seasonFile?.rounds) ? seasonFile.rounds : [];
    const round = roundList.find((r) => r.track_key === track);
    if (!round) {
      throw new Error(`Unknown track '${track}' in ${year} archive`);
    }
    const summary = mapEvaluationSummary(round, year);
    const preds = Array.isArray(round.predictions) ? round.predictions : [];
    const driver_deltas: DriverDelta[] = preds.map((p) => {
      const classified = isClassifiedStatus(p.actual_status);
      return {
        actual_position: p.actual_pos ?? null,
        abbreviation: p.abbr,
        team_name: p.team,
        team_color: p.team_color ?? null,
        quali_pos: p.quali_pos ?? null,
        grid: p.grid_pos ?? null,
        is_pit_lane_start: Boolean(p.is_pit_lane_start),
        predicted_position: p.predicted_pos ?? null,
        expected_finish: p.expected_finish ?? null,
        median_finish: p.median_finish ?? null,
        p5: p.p5 ?? null,
        p10: p.p10 ?? null,
        p90: p.p90 ?? null,
        p95: p.p95 ?? null,
        win_probability: p.win_prob ?? null,
        podium_probability: p.top3_prob ?? null,
        top5_probability: p.top5_prob ?? null,
        points_probability: p.points_prob ?? null,
        dnf_probability: p.dnf_prob ?? null,
        strategy: p.strategy ?? null,
        optimal_stops: p.optimal_stops ?? null,
        strategy_delta_sec: p.strategy_delta_sec ?? null,
        delta:
          classified && p.actual_pos != null && p.actual_pos > 0 && p.predicted_pos != null
            ? p.predicted_pos - p.actual_pos
            : null,
        status: p.actual_status ?? null,
        points: p.actual_points ?? null,
      };
    });

    return {
      year,
      track_key: round.track_key,
      display_name: round.race_name,
      round_num: round.round,
      stage: round.stage || 'post_race',
      source_file: `predictions_${year}.json`,
      metrics: summary.metrics,
      driver_deltas,
      warnings: [],
    };
  },

  modelComparison: async (
    year: number,
    track: string,
    signal?: AbortSignal,
  ): Promise<ModelComparisonResponse> => {
    const seasonFile = await loadSeasonPredictions(year, signal);
    const roundList = Array.isArray(seasonFile?.rounds) ? seasonFile.rounds : [];
    const round = roundList.find((r) => r.track_key === track);
    return {
      year,
      track_key: track,
      display_name: round?.race_name ?? track,
      source_file: `predictions_${year}.json`,
      rows: round?.model_comparison ?? [],
    };
  },
};
