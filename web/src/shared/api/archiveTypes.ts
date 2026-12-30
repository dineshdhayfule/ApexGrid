import type {
  ChampionshipProjection,
  CircuitTopology,
  ModelComparisonRow,
  SeasonSummaryMetrics,
  WeekendSession,
} from './types';

export interface StaticCircuitRecord {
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

export interface StaticCircuitsFile {
  season: number;
  count: number;
  circuits: StaticCircuitRecord[];
}

export interface StaticArchiveDriverRow {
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

export interface StaticArchiveEvaluation {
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

export interface StaticStageSnapshot {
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

export interface StaticArchiveRound extends StaticStageSnapshot {
  round: number;
  track_key: string;
  race_name: string;
  championship_projection?: ChampionshipProjection | null;
  stages?: Record<string, StaticStageSnapshot>;
}

export interface StaticSeasonIndexRound {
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

export interface StaticSeasonIndexFile {
  schema_version: number;
  season: number;
  model_mode?: string;
  n_simulations?: number | null;
  summary: SeasonSummaryMetrics;
  rounds: StaticSeasonIndexRound[];
}

export interface StaticSeasonFile {
  schema_version: number;
  season: number;
  model_mode?: string;
  n_simulations?: number | null;
  summary: SeasonSummaryMetrics;
  rounds: StaticArchiveRound[];
}
