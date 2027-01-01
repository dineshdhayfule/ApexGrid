import { isClassifiedStatus, sortStagesChronologically, STAGE_LABELS } from '../utils/format';
import type { StaticArchiveDriverRow, StaticArchiveRound, StaticSeasonIndexRound } from './archiveTypes';
import { mapEvaluationSummary, sanitizeSeasonSummary } from './calibration';
import { loadCircuits, loadManifest, loadSeasonIndex, loadSeasonPredictions } from './client';
import type {
  DriverDelta,
  DriverPredictionRow,
  EvaluationDetailResponse,
  EvaluationsListResponse,
  ModelComparisonResponse,
  ModelManifest,
  PredictionResultPayload,
  RoundSummary,
  RoundsResponse,
  SeasonOverviewDriverPoint,
  SeasonOverviewResponse,
  SeasonOverviewRound,
  StageStatus,
  WeekendSession,
} from './types';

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

function computeDriverDelta(p: StaticArchiveDriverRow): number | null {
  const classified = isClassifiedStatus(p.actual_status);
  return classified && p.actual_pos != null && p.actual_pos > 0 && p.predicted_pos != null
    ? p.predicted_pos - p.actual_pos
    : null;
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
    const manifest = await loadManifest(signal, bypassCache).catch((err) => {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (!/\b404\b|not found/i.test(msg)) {
        console.warn('[ApexGrid] Manifest unavailable while loading rounds:', err);
      }
      return null;
    });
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
      const drivers: SeasonOverviewDriverPoint[] = preds.map((p) => ({
        abbreviation: p.abbr,
        team_name: p.team,
        quali_pos: p.quali_pos ?? null,
        grid: p.grid_pos ?? null,
        is_pit_lane_start: Boolean(p.is_pit_lane_start),
        predicted_position: p.predicted_pos ?? null,
        expected_finish: p.expected_finish ?? null,
        actual_position: p.actual_pos ?? null,
        delta: computeDriverDelta(p),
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
      }));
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
    const driver_deltas: DriverDelta[] = preds.map((p) => ({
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
      delta: computeDriverDelta(p),
      status: p.actual_status ?? null,
      points: p.actual_points ?? null,
    }));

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
