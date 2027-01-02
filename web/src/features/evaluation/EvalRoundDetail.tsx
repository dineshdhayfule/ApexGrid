import { memo, useMemo, useRef, useState } from 'react';
import { BarChart3, Layers } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { DriverName } from '../../shared/components/DriverName';
import {
  ariaSortFor,
  formatStatusFallback,
  getPodiumColorVar,
  isClassifiedStatus,
  normalizePct,
  STAGE_LABELS,
} from '../../shared/utils/format';
import { formatRaceStatusLabel } from './evalHelpers';
import { useAnimatedNumber } from '../../shared/hooks/useAnimatedNumber';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import type {
  DriverDelta,
  EvaluationDetailResponse,
  ModelComparisonResponse,
} from '../../shared/api/types';

type DeltaSortKey =
  | 'actual_position'
  | 'abbreviation'
  | 'grid'
  | 'predicted_position'
  | 'expected_finish'
  | 'track_gain'
  | 'delta'
  | 'abs_error';

type CmpSortKey =
  | 'model_name'
  | 'rf_weight'
  | 'xgb_weight'
  | 'ridge_weight'
  | 'mae'
  | 'medae'
  | 'rmse'
  | 'spearman'
  | 'pairwise_accuracy';

interface EvalRoundDetailProps {
  year: number;
  loading: boolean;
  detail: EvaluationDetailResponse | null;
  comparison: ModelComparisonResponse | null;
  trackedDriver: string;
  onJumpToDriver: (abbr: string) => void;
}

const isUnclassifiedRow = (d: DriverDelta): boolean =>
  d.actual_position === null || d.actual_position <= 0 || !isClassifiedStatus(d.status);

const getTrackGain = (d: DriverDelta): number | null =>
  !isUnclassifiedRow(d) && !d.is_pit_lane_start && d.grid != null && d.actual_position != null && d.actual_position > 0
    ? d.grid - d.actual_position
    : null;

const getAbsError = (d: DriverDelta): number | null =>
  !isUnclassifiedRow(d) && d.actual_position != null && d.actual_position > 0 && d.predicted_position != null
    ? Math.abs(d.actual_position - d.predicted_position)
    : null;

export const EvalRoundDetail = memo(function EvalRoundDetail({
  year,
  loading,
  detail,
  comparison,
  trackedDriver,
  onJumpToDriver,
}: EvalRoundDetailProps) {
  const [activeTab, setActiveTab] = useState<'deltas' | 'comparison'>('deltas');
  const [sortKey, setSortKey] = useState<DeltaSortKey>('actual_position');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [cmpSortKey, setCmpSortKey] = useState<CmpSortKey>('mae');
  const [cmpSortDir, setCmpSortDir] = useState<'asc' | 'desc'>('asc');
  const tabDeltasRef = useRef<HTMLButtonElement | null>(null);
  const tabComparisonRef = useRef<HTMLButtonElement | null>(null);

  const toggleCmpSort = (key: CmpSortKey) => {
    if (cmpSortKey === key) {
      setCmpSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setCmpSortKey(key);
      setCmpSortDir(key === 'spearman' || key === 'pairwise_accuracy' ? 'desc' : 'asc');
    }
  };

  const handleSubTabKeyDown = (e: React.KeyboardEvent) => {
    let next: 'deltas' | 'comparison' | null = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      next = activeTab === 'deltas' ? 'comparison' : 'deltas';
    } else if (e.key === 'Home') {
      next = 'deltas';
    } else if (e.key === 'End') {
      next = 'comparison';
    }
    if (!next) return;
    e.preventDefault();
    setActiveTab(next);
    (next === 'deltas' ? tabDeltasRef : tabComparisonRef).current?.focus();
  };

  const toggleSort = (key: DeltaSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'track_gain' || key === 'delta' ? 'desc' : 'asc');
    }
  };

  const sortedDeltas = useMemo(() => {
    if (!detail) return [];
    const copy = [...detail.driver_deltas];
    copy.sort((a, b) => {
      const aUncls = isUnclassifiedRow(a);
      const bUncls = isUnclassifiedRow(b);
      if (aUncls !== bUncls) return aUncls ? 1 : -1;

      const getVal = (d: DriverDelta): string | number | null | undefined => {
        if (sortKey === 'track_gain') return getTrackGain(d);
        if (sortKey === 'abs_error') return getAbsError(d);
        return d[sortKey];
      };
      const av = getVal(a);
      const bv = getVal(b);
      const aNull = av === null || av === undefined;
      const bNull = bv === null || bv === undefined;
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;
      const cmp =
        typeof av === 'string' && typeof bv === 'string'
          ? av.localeCompare(bv)
          : Number(av) - Number(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [detail, sortKey, sortDir]);

  const podiums = useMemo(() => {
    if (!detail) return { predicted: [] as DriverDelta[], actual: [] as DriverDelta[] };
    const predicted = [...detail.driver_deltas]
      .filter((d) => d.predicted_position !== null && d.predicted_position >= 1 && d.predicted_position <= 3)
      .sort((a, b) => (a.predicted_position ?? 99) - (b.predicted_position ?? 99));
    const actual = [...detail.driver_deltas]
      .filter(
        (d) =>
          d.actual_position !== null &&
          d.actual_position >= 1 &&
          d.actual_position <= 3 &&
          isClassifiedStatus(d.status),
      )
      .sort((a, b) => (a.actual_position ?? 99) - (b.actual_position ?? 99));
    return { predicted, actual };
  }, [detail]);

  const bestModelMae = useMemo(() => {
    if (!comparison || comparison.rows.length === 0) return null;
    const vals = comparison.rows.map((r) => r.mae).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return vals.length > 0 ? Math.min(...vals) : null;
  }, [comparison]);

  const maxModelMae = useMemo(() => {
    if (!comparison || comparison.rows.length === 0) return 1;
    const vals = comparison.rows.map((r) => r.mae).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return vals.length > 0 ? Math.max(...vals, 1) : 1;
  }, [comparison]);

  const sortedComparisonRows = useMemo(() => {
    if (!comparison) return [];
    const copy = [...comparison.rows];
    copy.sort((a, b) => {
      const av = a[cmpSortKey];
      const bv = b[cmpSortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp =
        typeof av === 'string' && typeof bv === 'string'
          ? av.localeCompare(bv)
          : Number(av) - Number(bv);
      return cmpSortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [comparison, cmpSortKey, cmpSortDir]);

  const sortAttr = (key: DeltaSortKey) => ariaSortFor(sortKey, sortDir, key);
  const cmpSortAttr = (key: CmpSortKey) => ariaSortFor(cmpSortKey, cmpSortDir, key);
  const motionEnabled = useMotionEnabled();
  const m = detail?.metrics;
  const animMaeExp = useAnimatedNumber(m?.mae_expected_finish ?? null, { durationMs: 900, enabled: motionEnabled });
  const animMaeOrd = useAnimatedNumber(m?.mae_predicted_pos ?? null, { durationMs: 900, enabled: motionEnabled });
  const animSpearman = useAnimatedNumber(m?.spearman ?? null, { durationMs: 900, enabled: motionEnabled });
  const animPodBrier = useAnimatedNumber(m?.podium_brier ?? null, { durationMs: 900, enabled: motionEnabled });
  const animDnfBrier = useAnimatedNumber(m?.dnf_brier ?? null, { durationMs: 900, enabled: motionEnabled });
  const animTop10Hits = useAnimatedNumber(m?.top10_hits ?? null, { durationMs: 900, enabled: motionEnabled });

  return (
    <div
      className={`eval-detail${loading && detail ? ' panel-stale' : ''}`}
      style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}
    >
      {detail && m ? (
        detail.metrics.starters_count == null && detail.driver_deltas.every((d) => d.actual_position == null) ? (
          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">
                {detail.round_num ? `R${String(detail.round_num).padStart(2, '0')} · ` : ''}
                {detail.display_name}
              </span>
              <span className="badge badge-amber">{STAGE_LABELS[detail.stage] || detail.stage}</span>
            </div>
            <div className="panel-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)', marginBottom: 6 }}>
                Awaiting Post-Race Classification
              </div>
              <div style={{ fontSize: 12 }}>
                Official race classification and post-race error metrics will appear once the Grand Prix finishes.
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="panel">
              <div className="panel-header">
                <span className="panel-title">
                  {detail.round_num ? `R${String(detail.round_num).padStart(2, '0')} · ` : ''}
                  {detail.display_name}
                </span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="badge">{STAGE_LABELS[detail.stage] || detail.stage}</span>
                </div>
              </div>
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="grid-6">
                  <div className="kpi">
                    <span className="kpi-label">MAE (Exp)</span>
                    <span className="kpi-value ice mono">{animMaeExp?.toFixed(2) ?? '-'}</span>
                    <span
                      className="kpi-sub"
                      title={
                        m.cv_mae_is_selection
                          ? 'Lower is better (0 = ideal). Derived from walk-forward model selection MAE (archive lacks separate CV MAE).'
                          : 'Lower is better (0 = ideal). Cross-validation MAE.'
                      }
                    >
                      {m.cv_mae_is_selection ? 'WF Sel' : 'CV'}: {m.cv_mae?.toFixed(2) ?? '-'} · ↓ 0 = ideal
                    </span>
                  </div>
                  <div className="kpi">
                    <span className="kpi-label">MAE (Ord)</span>
                    <span className="kpi-value mono">{animMaeOrd?.toFixed(2) ?? '-'}</span>
                    <span className="kpi-sub" title="Ordinal position MAE over classified finishers (lower is better, 0 = ideal)">
                      Cls: {m.classified_count ?? '-'} · ↓ lower
                    </span>
                  </div>
                  <div className="kpi">
                    <span className="kpi-label">Spearman ρ</span>
                    <span className="kpi-value green mono">{animSpearman?.toFixed(4) ?? '-'}</span>
                    <span className="kpi-sub" title="Rank correlation between predicted and actual finish (-1 to +1, 1 = ideal)">
                      ↑ 1 = ideal
                    </span>
                  </div>
                  <div className="kpi">
                    <span className="kpi-label">
                      Podium Brier{m.podium_brier_estimated ? '*' : ''}
                    </span>
                    <span className="kpi-value mono">{animPodBrier?.toFixed(4) ?? '-'}</span>
                    <span
                      className="kpi-sub"
                      title={
                        m.win_brier_estimated || m.podium_brier_estimated
                          ? 'Brier score: lower is better (0 = ideal, 1 = worst). * Estimated client-side over classified drivers (not exported in archive JSON).'
                          : 'Brier score: lower is better (0 = ideal, 1 = worst)'
                      }
                    >
                      Win{m.win_brier_estimated ? '*' : ''}: {m.win_brier?.toFixed(4) ?? '-'} · Top-3: {m.top3_overlap ?? '-'}/3 · ↓ 0 = ideal
                    </span>
                  </div>
                  <div className="kpi">
                    <span className="kpi-label">
                      DNF Brier{m.dnf_brier_estimated ? '*' : ''}
                    </span>
                    <span className="kpi-value mono">{animDnfBrier?.toFixed(4) ?? '-'}</span>
                    <span
                      className="kpi-sub"
                      title={
                        m.points_brier_estimated || m.dnf_brier_estimated
                          ? 'Brier score: lower is better (0 = ideal, 1 = worst). * Estimated client-side from archive probabilities (DNF excludes DNS).'
                          : 'Brier score: lower is better (0 = ideal, 1 = worst)'
                      }
                    >
                      Pts{m.points_brier_estimated ? '*' : ''}: {m.points_brier?.toFixed(4) ?? '-'} · Acc: {m.dnf_accuracy != null ? `${m.dnf_accuracy.toFixed(1)}%` : '-'} · ↓ 0 = ideal
                    </span>
                  </div>
                  <div className="kpi">
                    <span className="kpi-label">Top-10 / RPS</span>
                    <span className="kpi-value mono">{animTop10Hits != null ? Math.round(animTop10Hits) : '-'}/10</span>
                    <span
                      className="kpi-sub"
                      title={
                        m.rps_estimated
                          ? '4-threshold RPS (Win/Top-3/Top-5/Points): lower is better (0 = ideal, 1 = worst). * Estimated client-side over classified drivers.'
                          : 'Ranked Probability Score: lower is better (0 = ideal, 1 = worst)'
                      }
                    >
                      RPS{m.rps_estimated ? '*' : ''}: {m.rps?.toFixed(4) ?? '-'} · ↓ 0 = ideal
                    </span>
                  </div>
                </div>

                {/* Predicted vs Actual Podium Strip */}
                <div className="podium-strip">
                  <div className="podium-box apex-enter">
                    <span className="kpi-label">Predicted Podium</span>
                    <div className="podium-items">
                      {podiums.predicted.map((d) => (
                        <button
                          key={`pred-${d.abbreviation}`}
                          type="button"
                          className="driver-link-btn"
                          onClick={() => onJumpToDriver(d.abbreviation)}
                        >
                          <span className="mono" style={{ color: 'var(--text-muted)' }}>P{d.predicted_position}</span>
                          <span className="team-stripe" style={{ background: getTeamColor(d.team_name) }} />
                          <span className="driver-abbr"><DriverName code={d.abbreviation} /></span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="podium-box apex-enter" style={{ animationDelay: '60ms' }}>
                    <span className="kpi-label">Actual Podium</span>
                    <div className="podium-items">
                      {podiums.actual.map((d) => (
                        <button
                          key={`act-${d.abbreviation}`}
                          type="button"
                          className="driver-link-btn"
                          onClick={() => onJumpToDriver(d.abbreviation)}
                        >
                          <span className="mono" style={{ color: 'var(--text-muted)' }}>P{d.actual_position}</span>
                          <span className="team-stripe" style={{ background: getTeamColor(d.team_name) }} />
                          <span className="driver-abbr"><DriverName code={d.abbreviation} /></span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {detail.warnings.length > 0 && (
                  <div className="warning-box" role="status">
                    {detail.warnings.join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {/* Driver Deltas / Model Comparison */}
            <div className="panel">
              <div className="panel-header">
                <div className="sub-tabs" role="tablist" aria-label="Evaluation views" onKeyDown={handleSubTabKeyDown}>
                  <button
                    ref={tabDeltasRef}
                    id="eval-subtab-deltas"
                    type="button"
                    role="tab"
                    tabIndex={activeTab === 'deltas' ? 0 : -1}
                    aria-selected={activeTab === 'deltas'}
                    aria-controls="eval-subpanel-deltas"
                    className={`sub-tab ${activeTab === 'deltas' ? 'active' : ''}`}
                    onClick={() => setActiveTab('deltas')}
                  >
                    <BarChart3 size={12} style={{ marginRight: 5, verticalAlign: 'middle' }} aria-hidden="true" />
                    Driver Deltas
                  </button>
                  <button
                    ref={tabComparisonRef}
                    id="eval-subtab-comparison"
                    type="button"
                    role="tab"
                    tabIndex={activeTab === 'comparison' ? 0 : -1}
                    aria-selected={activeTab === 'comparison'}
                    aria-controls="eval-subpanel-comparison"
                    className={`sub-tab ${activeTab === 'comparison' ? 'active' : ''}`}
                    onClick={() => setActiveTab('comparison')}
                  >
                    <Layers size={12} style={{ marginRight: 5, verticalAlign: 'middle' }} aria-hidden="true" />
                    Model Comparison ({comparison?.rows.length ?? 0})
                  </button>
                </div>
                <span className="badge mono">
                  {detail.driver_deltas.length} Drivers · {m.dnf_count ?? '-'} DNF · {m.dns_count ?? '-'} DNS
                </span>
              </div>

              {activeTab === 'deltas' && (
                <div
                  key="deltas"
                  id="eval-subpanel-deltas"
                  role="tabpanel"
                  aria-labelledby="eval-subtab-deltas"
                  className="table-wrap apex-enter"
                >
                  <table className="timing-table">
                    <thead>
                      <tr>
                        <th scope="col" className="num" aria-sort={sortAttr('actual_position')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('actual_position')}>
                            Act
                          </button>
                        </th>
                        <th scope="col" aria-sort={sortAttr('abbreviation')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('abbreviation')}>
                            Driver
                          </button>
                        </th>
                        <th scope="col" className="num" aria-sort={sortAttr('grid')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('grid')}>
                            Grid
                          </button>
                        </th>
                        <th scope="col" className="num" aria-sort={sortAttr('predicted_position')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('predicted_position')}>
                            Pred
                          </button>
                        </th>
                        <th scope="col" className="num" aria-sort={sortAttr('expected_finish')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('expected_finish')}>
                            Exp
                          </button>
                        </th>
                        <th scope="col" className="num" aria-sort={sortAttr('track_gain')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('track_gain')}>
                            Track +/-
                          </button>
                        </th>
                        <th scope="col" className="num" aria-sort={sortAttr('delta')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('delta')}>
                            Δ
                          </button>
                        </th>
                        <th scope="col" className="num" aria-sort={sortAttr('abs_error')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSort('abs_error')}>
                            Abs Err
                          </button>
                        </th>
                        <th scope="col" className="num">Pts</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedDeltas.map((d) => {
                        const stripe = getTeamColor(d.team_name);
                        const uncls = isUnclassifiedRow(d);
                        const podiumCls =
                          !uncls && d.actual_position === 1
                            ? 'podium-p1'
                            : !uncls && d.actual_position === 2
                              ? 'podium-p2'
                              : !uncls && d.actual_position === 3
                                ? 'podium-p3'
                                : '';
                        const trackGain = getTrackGain(d);
                        const absErr = getAbsError(d);
                        const trackCls =
                          trackGain === null || trackGain === 0 ? 'zero' : trackGain > 0 ? 'pos' : 'neg';
                        const safeDelta = uncls ? null : d.delta;
                        const deltaCls =
                          safeDelta === null || safeDelta === 0 ? 'zero' : safeDelta > 0 ? 'pos' : 'neg';
                        const actLabel = uncls
                          ? formatRaceStatusLabel(d.status, null)
                          : `P${d.actual_position}`;
                        return (
                          <tr
                            key={d.abbreviation}
                            className={`${podiumCls}${trackedDriver === d.abbreviation ? ' driver-row-tracked' : ''}`}
                          >
                            <td
                              className="num mono"
                              style={{
                                fontWeight: 700,
                                color: uncls
                                  ? 'var(--red-text)'
                                  : d.actual_position != null && d.actual_position <= 3
                                    ? getPodiumColorVar(d.actual_position)
                                    : 'var(--text)',
                              }}
                            >
                              {actLabel}
                            </td>
                            <td>
                              <button
                                type="button"
                                className={`driver-link-btn ${trackedDriver === d.abbreviation ? 'tracked' : ''}`}
                                aria-label={`Track ${formatDriverName(d.abbreviation, 'full')} across ${year} season`}
                                onClick={() => onJumpToDriver(d.abbreviation)}
                              >
                                <span className="team-stripe" style={{ background: stripe, height: 15 }} />
                                <span className="driver-inline-cell">
                                  <span className="driver-abbr"><DriverName code={d.abbreviation} /></span>
                                  <span className="driver-team-inline">{d.team_name}</span>
                                </span>
                              </button>
                            </td>
                            <td className="num mono" style={{ color: 'var(--text-secondary)' }}>
                              {d.is_pit_lane_start ? 'pl' : d.grid !== null ? `P${d.grid}` : '-'}
                            </td>
                            <td className="num mono" style={{ fontWeight: 600 }}>
                              {d.predicted_position !== null ? `P${d.predicted_position}` : '-'}
                            </td>
                            <td className="num mono">{d.expected_finish?.toFixed(2) ?? '-'}</td>
                            <td className="num mono">
                              <span className={`delta-pill ${trackCls}`}>
                                {trackGain !== null ? (trackGain > 0 ? `+${trackGain}` : trackGain) : '-'}
                              </span>
                            </td>
                            <td className="num mono">
                              <span className={`delta-pill ${deltaCls}`}>
                                {safeDelta !== null ? (safeDelta > 0 ? `+${safeDelta}` : safeDelta) : '-'}
                              </span>
                            </td>
                            <td className="num mono" style={{ color: absErr !== null && absErr <= 1 ? 'var(--green)' : 'var(--text-secondary)' }}>
                              {absErr !== null ? absErr : '-'}
                            </td>
                            <td className="num mono">{d.points ?? '-'}</td>
                            <td>
                              <span
                                className={
                                  !d.status
                                    ? 'badge'
                                    : !isClassifiedStatus(d.status)
                                      ? 'badge badge-red'
                                      : d.status.toLowerCase().includes('lap')
                                        ? 'badge badge-amber'
                                        : 'badge badge-green'
                                }
                              >
                                {formatStatusFallback(d.status)}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === 'comparison' &&
                (comparison && sortedComparisonRows.length > 0 ? (
                  <div
                    key="comparison"
                    id="eval-subpanel-comparison"
                    role="tabpanel"
                    aria-labelledby="eval-subtab-comparison"
                    className="table-wrap apex-enter"
                  >
                    <table className="timing-table">
                      <thead>
                        <tr>
                          <th scope="col" className="sticky-col-primary" aria-sort={cmpSortAttr('model_name')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('model_name')}>Model Configuration</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('rf_weight')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('rf_weight')}>RF weight</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('xgb_weight')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('xgb_weight')}>XGB weight</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('ridge_weight')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('ridge_weight')}>Ridge W</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('mae')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('mae')}>MAE</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('medae')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('medae')}>MedAE</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('rmse')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('rmse')}>RMSE</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('spearman')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('spearman')}>Spearman</button>
                          </th>
                          <th scope="col" className="num" aria-sort={cmpSortAttr('pairwise_accuracy')}>
                            <button type="button" className="sort-btn" onClick={() => toggleCmpSort('pairwise_accuracy')}>Pairwise Acc</button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedComparisonRows.map((row) => {
                          const isBest = bestModelMae !== null && row.mae === bestModelMae;
                          const maeBarPct =
                            row.mae != null && Number.isFinite(row.mae)
                              ? Math.max(6, Math.min(100, (row.mae / maxModelMae) * 100))
                              : 0;
                          const pwPct = normalizePct(row.pairwise_accuracy, 'unit');
                          return (
                            <tr key={row.model_name}>
                              <td className="sticky-col-primary" style={{ fontWeight: 600 }}>
                                {row.model_name}
                                {isBest && (
                                  <span className="badge badge-green" style={{ marginLeft: 8 }}>
                                    Best MAE
                                  </span>
                                )}
                              </td>
                              <td className="num mono">{row.rf_weight?.toFixed(2) ?? '-'}</td>
                              <td className="num mono">{row.xgb_weight?.toFixed(2) ?? '-'}</td>
                              <td className="num mono">{row.ridge_weight?.toFixed(2) ?? '-'}</td>
                              <td className="num mono" style={{ color: isBest ? 'var(--green)' : undefined }}>
                                <div className="mae-inline-cell">
                                  <span>{row.mae?.toFixed(4) ?? '-'}</span>
                                  {row.mae != null && (
                                    <span className="mae-inline-track" aria-hidden="true">
                                      <span
                                        className="mae-inline-fill"
                                        style={{
                                          width: `${maeBarPct}%`,
                                          background: isBest ? 'var(--green)' : 'var(--ice)',
                                        }}
                                      />
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="num mono">{row.medae?.toFixed(4) ?? '-'}</td>
                              <td className="num mono">{row.rmse?.toFixed(4) ?? '-'}</td>
                              <td className="num mono">{row.spearman?.toFixed(4) ?? '-'}</td>
                              <td className="num mono">
                                {pwPct != null ? `${pwPct.toFixed(2)}%` : '-'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div
                    id="eval-subpanel-comparison"
                    role="tabpanel"
                    aria-labelledby="eval-subtab-comparison"
                    className="panel-body"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    No model comparison data found for this event.
                  </div>
                ))}
            </div>
          </>
        )
      ) : loading ? (
        <div className="view-skeleton" aria-live="polite" aria-busy="true">
          <div className="skeleton skeleton-card" style={{ height: 56 }} />
          <div className="grid-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-card" style={{ height: 64 }} />
            ))}
          </div>
          <div className="panel">
            <div className="panel-body">
              {Array.from({ length: 20 }).map((_, i) => (
                <div key={i} className="skeleton skeleton-row" />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="panel">
          <div className="panel-body" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 32 }}>
            Select a round from the timing rail.
          </div>
        </div>
      )}
    </div>
  );
});
