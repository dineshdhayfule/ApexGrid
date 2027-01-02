import { memo } from 'react';
import { useAnimatedNumber } from '../../shared/hooks/useAnimatedNumber';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import type { SeasonSummaryMetrics } from '../../shared/api/types';

interface EvalKpiStripProps {
  year: number;
  summary: SeasonSummaryMetrics;
  avgWinBrier: number | null;
  avgPodiumBrier: number | null;
  avgPointsBrier: number | null;
  avgDnfBrier: number | null;
  avgRps?: number | null;
  avgWinLogLoss?: number | null;
  avgCvMae?: number | null;
  winBrierEstimated?: boolean;
  podiumBrierEstimated?: boolean;
  pointsBrierEstimated?: boolean;
  dnfBrierEstimated?: boolean;
  rpsEstimated?: boolean;
  winLogLossEstimated?: boolean;
  cvMaeIsSelection?: boolean;
}

export const EvalKpiStrip = memo(function EvalKpiStrip({
  year,
  summary: s,
  avgWinBrier,
  avgPodiumBrier,
  avgPointsBrier,
  avgDnfBrier,
  avgRps = null,
  avgWinLogLoss = null,
  avgCvMae = null,
  winBrierEstimated = false,
  podiumBrierEstimated = false,
  pointsBrierEstimated = false,
  dnfBrierEstimated = false,
  rpsEstimated = false,
  winLogLossEstimated = false,
  cvMaeIsSelection = false,
}: EvalKpiStripProps) {
  const motionEnabled = useMotionEnabled();
  const evalRoundsCount = s.evaluated_rounds ?? 0;
  const winPct = evalRoundsCount > 0 ? ((s.winner_hits / evalRoundsCount) * 100).toFixed(1) : null;
  const podPct = evalRoundsCount > 0 ? ((s.winner_in_podium_hits / evalRoundsCount) * 100).toFixed(1) : null;
  const animMae = useAnimatedNumber(s.avg_mae_expected ?? null, { durationMs: 900, enabled: motionEnabled });
  const animTop10 = useAnimatedNumber(s.avg_top10_overlap ?? null, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });
  const animDnfAcc = useAnimatedNumber(s.avg_dnf_accuracy ?? null, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });
  const animPodBrier = useAnimatedNumber(avgPodiumBrier, { durationMs: 900, enabled: motionEnabled });

  return (
    <div className="eval-kpi-strip" aria-label={`${year} season telemetry summary`}>
      <div className="kpi">
        <span className="kpi-label">Rounds Evaluated</span>
        <span className="kpi-value mono">{s.evaluated_rounds} / {s.total_rounds}</span>
        <span className="kpi-sub">Post-Race Complete</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Exact Winners</span>
        <span className="kpi-value mono">
          {s.winner_hits} / {s.evaluated_rounds}
        </span>
        <span className="kpi-sub">{winPct !== null ? `${winPct}% P1 HIT` : '-'}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Winner on Podium</span>
        <span className="kpi-value ice mono">
          {s.winner_in_podium_hits} / {s.evaluated_rounds}
        </span>
        <span className="kpi-sub">{podPct !== null ? `${podPct}% TOP-3` : '-'}</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Classified MAE</span>
        <span className="kpi-value ice mono">{animMae?.toFixed(2) ?? '-'}</span>
        <span
          className="kpi-sub"
          title={
            cvMaeIsSelection
              ? 'MAE & WF Sel MAE: position error (lower is better, 0 = ideal). Walk-forward selection MAE shown where archive omits CV MAE. Spearman ρ: -1 to +1 (1 = ideal).'
              : 'MAE & CV MAE: position error (lower is better, 0 = ideal). Spearman ρ: rank correlation (-1 to +1, 1 = ideal).'
          }
        >
          ↓ 0 = ideal · ρ {s.avg_spearman?.toFixed(4) ?? '-'}
          {avgCvMae !== null ? ` · ${cvMaeIsSelection ? 'WF Sel' : 'CV'} ${avgCvMae.toFixed(2)}` : ''}
        </span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Exact 3/3 Podiums</span>
        <span className="kpi-value mono">
          {s.exact_podium_set_hits} / {s.evaluated_rounds}
        </span>
        <span className="kpi-sub">AVG {s.avg_top3_overlap?.toFixed(2) ?? '-'} / 3</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Top-10 Overlap</span>
        <span className="kpi-value mono">{animTop10?.toFixed(2) ?? '-'} / 10</span>
        <span className="kpi-sub">TOP-5: {s.avg_top5_overlap?.toFixed(2) ?? '-'} / 5</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">DNF Accuracy</span>
        <span className="kpi-value green mono">
          {animDnfAcc !== null ? `${animDnfAcc.toFixed(1)}%` : '-'}
        </span>
        <span className="kpi-sub">Starters reliability</span>
      </div>
      <div className="kpi">
        <span className="kpi-label">
          Podium Brier{podiumBrierEstimated ? '*' : ''}
        </span>
        <span className="kpi-value ice mono">
          {animPodBrier !== null ? animPodBrier.toFixed(4) : '-'}
        </span>
        <span
          className="kpi-sub"
          title={
            winBrierEstimated || podiumBrierEstimated || pointsBrierEstimated || dnfBrierEstimated || rpsEstimated || winLogLossEstimated
              ? 'Brier / RPS / Log-Loss: lower is better (0 = ideal). * Estimated client-side from archive probabilities (not pre-exported).'
              : 'Brier / RPS / Log-Loss: lower is better (0 = ideal)'
          }
        >
          {avgWinBrier !== null || avgPointsBrier !== null || avgDnfBrier !== null || avgRps !== null || avgWinLogLoss !== null
            ? `W${winBrierEstimated ? '*' : ''} ${avgWinBrier?.toFixed(3) ?? '-'} · P${pointsBrierEstimated ? '*' : ''} ${avgPointsBrier?.toFixed(3) ?? '-'} · RPS${rpsEstimated ? '*' : ''} ${avgRps?.toFixed(3) ?? '-'} · LL${winLogLossEstimated ? '*' : ''} ${avgWinLogLoss?.toFixed(3) ?? '-'}`
            : 'Monte Carlo Calibration · ↓ 0'}
        </span>
      </div>
    </div>
  );
});
