export interface WeekendSession {
  name: string;
  slug: string;
  utc: string;
}

export interface StageStatus {
  num: number;
  key: string;
  desc: string;
  status: string;
  session_slug: string | null;
  selectable: boolean;
  block_reason: string | null;
  scheduled_utc: string | null;
}

export interface ReadinessCheck {
  status: string;
  message: string;
}

export interface ReadinessSummary {
  is_ready: boolean;
  classification: string;
  expected_grid_size: number;
  completed_historical_rounds: number;
  total_training_rounds: number;
  driver_observations: number;
  can_walk_forward: boolean;
  items: ReadinessCheck[];
}

export interface CircuitTopology {
  circuit_type: string;
  track_length_km: number | null;
  laps: number | null;
  turns: number | null;
  drs_zones: number | null;
  downforce_level: string | null;
  tyre_stress: string | null;
  full_throttle_pct: number | null;
  overtaking_ease: number | null;
  first_gp_year: number | null;
  lap_record: {
    time?: string;
    driver?: string;
    year?: number;
  } | null;
}

export interface RoundSummary {
  year: number;
  round_number: number;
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
  stages: StageStatus[];
  readiness: ReadinessSummary;
  cached_stages: string[];
  has_evaluation: boolean;
  model_name?: string | null;
  selection_method?: string | null;
  selection_mae?: number | null;
  weights?: Record<string, number> | null;
}

export interface RoundsResponse {
  year: number;
  count: number;
  source: string;
  rounds: RoundSummary[];
}

export type PredictionStage =
  | 'pre_fp1'
  | 'after_fp1'
  | 'after_fp2'
  | 'after_fp3'
  | 'after_sprint_qualifying'
  | 'after_sprint_race'
  | 'after_qualifying'
  | 'before_race'
  | 'post_race';

export interface ModelManifest {
  schema_version: number;
  generated_at: string;
  default_season: number;
  model_mode: string;
  last_published_key?: string;
  latest_p1_favorite?: string;
  latest_model_name?: string;
  published_stages?: string[];
  seasons: number[];
  files: Record<
    string,
    {
      predictions?: string;
      circuits?: string;
      index?: string;
      hashes?: {
        predictions?: string;
        circuits?: string;
        index?: string;
      };
    }
  >;
}

export interface DriverPredictionRow {
  abbreviation: string;
  team_name: string;
  team_color?: string | null;
  qualifying_position: number | null;
  grid_penalty: number | null;
  actual_starting_grid: number | null;
  expected_finish: number | null;
  exp_finish_classified: number | null;
  median_finish: number | null;
  expected_points?: number | null;
  predicted_position: number | null;
  win_probability: number;
  top3_probability: number;
  top5_probability: number;
  points_probability: number;
  dnf_probability: number;
  p5: number | null;
  p10: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  p90: number | null;
  p95: number | null;
  ml_expected_finish: number | null;
  starting_grid_status: string | null;
  is_pit_lane_start: boolean;
  recommended_strategy: string | null;
  optimal_stops: number | null;
  strategy_delta_sec: number | null;
  actual_position?: number | null;
  actual_status?: string | null;
}

export interface PredictionResultPayload {
  year: number;
  track_key: string;
  display_name: string;
  round_num: number | null;
  stage: string;
  requested_stage?: string;
  stage_fallback?: boolean;
  warnings?: string[];
  n_simulations: number;
  n_simulations_estimated?: boolean;
  model: string;
  model_name?: string | null;
  selection_method?: string | null;
  selection_mae?: number | null;
  weights: Record<string, number> | null;
  weekend_only: boolean;
  capabilities: Record<string, boolean>;
  source: 'live_pipeline' | 'cached_artifact';
  model_comparison?: ModelComparisonRow[];
  rows: DriverPredictionRow[];
}

export interface EvaluationMetrics {
  mae_expected_finish: number | null;
  mae_predicted_pos: number | null;
  spearman: number | null;
  win_brier?: number | null;
  win_brier_estimated?: boolean;
  podium_brier: number | null;
  podium_brier_estimated?: boolean;
  points_brier?: number | null;
  points_brier_estimated?: boolean;
  dnf_brier: number | null;
  dnf_brier_estimated?: boolean;
  rps: number | null;
  rps_estimated?: boolean;
  win_log_loss?: number | null;
  win_log_loss_estimated?: boolean;
  podium_log_loss?: number | null;
  top10_hit_rate: number | null;
  top10_hits: number | null;
  top5_overlap: number | null;
  top3_overlap: number | null;
  dnf_accuracy: number | null;
  classified_count: number | null;
  dnf_count: number | null;
  dns_count: number | null;
  starters_count: number | null;
  cv_mae: number | null;
  cv_mae_is_selection?: boolean;
}

export interface EvaluationSummary {
  year: number;
  track_key: string;
  display_name: string;
  round_num: number | null;
  stage: string;
  source_file: string;
  metrics: EvaluationMetrics;
}

export interface EvaluationsListResponse {
  count: number;
  evaluations: EvaluationSummary[];
}

export interface DriverDelta {
  actual_position: number | null;
  abbreviation: string;
  team_name: string;
  team_color?: string | null;
  quali_pos?: number | null;
  grid: number | null;
  is_pit_lane_start?: boolean;
  predicted_position: number | null;
  expected_finish: number | null;
  median_finish?: number | null;
  p5?: number | null;
  p10?: number | null;
  p90?: number | null;
  p95?: number | null;
  win_probability: number | null;
  podium_probability: number | null;
  top5_probability?: number | null;
  points_probability: number | null;
  dnf_probability: number | null;
  strategy?: string | null;
  optimal_stops?: number | null;
  strategy_delta_sec?: number | null;
  delta: number | null;
  status: string | null;
  points: number | null;
}

export interface SeasonSummaryMetrics {
  total_rounds: number;
  predicted_rounds: number;
  evaluated_rounds: number;
  winner_hits: number;
  winner_in_podium_hits: number;
  exact_podium_set_hits: number;
  avg_top3_overlap: number | null;
  avg_top5_overlap: number | null;
  avg_top10_overlap: number | null;
  avg_mae_expected: number | null;
  avg_spearman: number | null;
  avg_dnf_accuracy: number | null;
  avg_win_brier?: number | null;
  avg_podium_brier?: number | null;
  avg_points_brier?: number | null;
  avg_rps?: number | null;
  avg_win_log_loss?: number | null;
}

export interface ChampionshipDriverProj {
  abbr: string;
  team: string;
  current_points: number;
  proj_points_mean: number;
  proj_p10: number;
  proj_p90: number;
  title_prob: number;
}

export interface ChampionshipConstructorProj {
  team: string;
  current_points: number;
  proj_points_mean: number;
  proj_p10: number;
  proj_p90: number;
  title_prob: number;
}

export interface ChampionshipProjection {
  remaining_rounds: number;
  drivers: ChampionshipDriverProj[];
  constructors: ChampionshipConstructorProj[];
}

export interface SeasonOverviewDriverPoint {
  abbreviation: string;
  team_name: string;
  quali_pos?: number | null;
  grid: number | null;
  is_pit_lane_start: boolean;
  predicted_position: number | null;
  expected_finish: number | null;
  actual_position: number | null;
  delta: number | null;
  points: number | null;
  status: string | null;
  sprint_pos?: number | null;
  sprint_points?: number | null;
  sprint_status?: string | null;
  win_probability?: number | null;
  podium_probability?: number | null;
  points_probability?: number | null;
  dnf_probability?: number | null;
  optimal_stops?: number | null;
}

export interface SeasonOverviewRound {
  year: number;
  round_num: number | null;
  track_key: string;
  display_name: string;
  stage: string;
  source: 'live_output' | `archive_${number}`;
  evaluated?: boolean;
  model_name?: string | null;
  selection_method?: string | null;
  status_quality: string | null;
  winner_hit: boolean;
  winner_in_podium: boolean;
  pred_winner: string | null;
  actual_winner: string | null;
  mae_expected: number | null;
  mae_predicted: number | null;
  spearman: number | null;
  model_comparison: ModelComparisonRow[];
  drivers: SeasonOverviewDriverPoint[];
  championship_projection?: ChampionshipProjection | null;
}

export interface SeasonOverviewResponse {
  year: number;
  source: 'live_output' | `archive_${number}` | 'mixed' | 'empty';
  summary: SeasonSummaryMetrics | null;
  rounds: SeasonOverviewRound[];
}

export interface EvaluationDetailResponse {
  year: number;
  track_key: string;
  display_name: string;
  round_num: number | null;
  stage: string;
  source_file: string;
  metrics: EvaluationMetrics;
  driver_deltas: DriverDelta[];
  warnings: string[];
}

export interface ModelComparisonRow {
  model_name: string;
  rf_weight: number | null;
  xgb_weight: number | null;
  ridge_weight: number | null;
  mae: number | null;
  medae: number | null;
  rmse: number | null;
  spearman: number | null;
  pairwise_accuracy: number | null;
}

export interface ModelComparisonResponse {
  year: number;
  track_key: string;
  display_name: string;
  source_file: string;
  rows: ModelComparisonRow[];
}
