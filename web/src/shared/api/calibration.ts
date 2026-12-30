import { isClassifiedStatus, isDnsStatus } from '../utils/format';
import { isRecord } from './client';
import type { StaticArchiveDriverRow, StaticArchiveRound } from './archiveTypes';
import type { EvaluationSummary, SeasonSummaryMetrics } from './types';

export function sanitizeSeasonSummary(raw: unknown): SeasonSummaryMetrics | null {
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

export function computeFallbackCalibration(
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
    if (isDnsStatus(p.actual_status)) continue;
    if (statusStr.length > 0) {
      const pDnf = toUnit(p.dnf_prob);
      if (pDnf != null) {
        dnfSq.push((pDnf - (classified ? 0 : 1)) ** 2);
      }
    }
    const act =
      classified && p.actual_pos != null && Number.isFinite(p.actual_pos) && p.actual_pos > 0
        ? p.actual_pos
        : null;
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

export function mapEvaluationSummary(round: StaticArchiveRound, year: number): EvaluationSummary {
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
      dnf_brier: ev?.dnf_brier ?? fallbackCal.dnfBrier,
      dnf_brier_estimated: dnfBrierEst,
      rps: ev?.rps ?? fallbackCal.rps,
      rps_estimated: rpsEst,
      win_log_loss: ev?.win_log_loss ?? fallbackCal.winLogLoss,
      win_log_loss_estimated: winLlEst,
      podium_log_loss: ev?.podium_log_loss ?? null,
      top10_hit_rate: ev?.top10_overlap != null ? (ev.top10_overlap / 10) * 100 : null,
      top10_hits: ev?.top10_overlap ?? null,
      top5_overlap: ev?.top5_overlap ?? null,
      top3_overlap: ev?.top3_overlap ?? null,
      dnf_accuracy: ev?.dnf_accuracy ?? null,
      classified_count: ev?.classified ?? null,
      dnf_count: ev?.dnf_count ?? null,
      dns_count: ev?.dns_count ?? null,
      starters_count: ev?.starters ?? null,
      cv_mae: ev?.cv_mae ?? round.selection_mae ?? null,
      cv_mae_is_selection: cvIsSel,
    },
  };
}
