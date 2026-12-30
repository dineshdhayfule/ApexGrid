import { useEffect, useMemo, useState } from 'react';
import { CustomSelect } from '../../shared/components/CustomSelect';
import { useInView } from '../../shared/hooks/useInView';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { useSpring } from '../../shared/hooks/useSpring';
import { isClassifiedStatus } from '../../shared/utils/format';
import { getTooltipFlipPosition } from './evalHelpers';
import type { SeasonOverviewRound, SeasonSummaryMetrics } from '../../shared/api/types';

interface EvalSeasonChartsProps {
  year: number;
  rounds: SeasonOverviewRound[];
  summary: SeasonSummaryMetrics | null;
  selectedTrackKey: string;
  hoveredTrackKey?: string | null;
  onHoverRound?: (trackKey: string | null) => void;
  onSelectRound: (trackKey: string) => void;
  onSelectRoundAndDriver?: (trackKey: string, driverAbbr: string) => void;
}

interface ChartTipState {
  title: string;
  sub: string;
  pctX: number;
  cx?: number;
  cy?: number;
}

function avg(arr: number[]): number | null {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
}

export function EvalSeasonCharts({
  year,
  rounds,
  summary,
  selectedTrackKey,
  hoveredTrackKey,
  onHoverRound,
  onSelectRound,
  onSelectRoundAndDriver,
}: EvalSeasonChartsProps) {
  const [maeTip, setMaeTip] = useState<ChartTipState | null>(null);
  const [baseTip, setBaseTip] = useState<ChartTipState | null>(null);
  const [rightChartMode, setRightChartMode] = useState<'baseline' | 'scatter' | 'calibration'>('baseline');
  const [scatterDriver, setScatterDriver] = useState<string>('');
  const [scatterTip, setScatterTip] = useState<ChartTipState | null>(null);
  const [scatterFocusIdx, setScatterFocusIdx] = useState<number | null>(null);
  const [calTip, setCalTip] = useState<ChartTipState | null>(null);
  const { ref: leftChartRef, inView: leftChartInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
  const { ref: rightChartRef, inView: rightChartInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
  const rightMotionEnabled = useMotionEnabled(rightChartInView);
  const springCalX = useSpring(calTip?.cx ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });
  const springCalY = useSpring(calTip?.cy ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });
  const springScatterX = useSpring(scatterTip?.cx ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });
  const springScatterY = useSpring(scatterTip?.cy ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });

  useEffect(() => {
    setScatterDriver('');
    setScatterFocusIdx(null);
    setScatterTip(null);
    setMaeTip(null);
    setBaseTip(null);
    setCalTip(null);
  }, [year]);

  const maeChart = useMemo(() => {
    const W = 640;
    const H = 215;
    const padL = 34;
    const padR = 58;
    const padT = 16;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const vals = rounds.map((r) => (typeof r.mae_expected === 'number' && Number.isFinite(r.mae_expected) ? r.mae_expected : 0));
    const maxVal = Math.max(4.5, Math.ceil(Math.max(...vals, 1) * 1.12));
    const step = rounds.length > 0 ? plotW / rounds.length : plotW;
    const barW = Math.max(6, Math.min(28, step - 6));
    const gridLevels = [0, 1, 2, 3, 4].filter((v) => v <= maxVal);
    return { W, H, padL, padR, padT, padB, plotH, maxVal, step, barW, gridLevels };
  }, [rounds]);

  const baseline = useMemo(() => {
    let gridErrSum = 0;
    let gridErrCnt = 0;
    let gridRoundCnt = 0;
    const predPosMaes: number[] = [];
    const rfMaes: number[] = [];
    const xgbMaes: number[] = [];
    const ridgeMaes: number[] = [];

    for (const r of rounds) {
      if (typeof r.mae_predicted === 'number' && Number.isFinite(r.mae_predicted)) {
        predPosMaes.push(r.mae_predicted);
      }
      let roundHasGrid = false;
      for (const d of r.drivers) {
        if (
          d.grid !== null &&
          d.actual_position !== null &&
          Number.isFinite(d.grid) &&
          Number.isFinite(d.actual_position) &&
          isClassifiedStatus(d.status)
        ) {
          gridErrSum += Math.abs(d.grid - d.actual_position);
          gridErrCnt += 1;
          roundHasGrid = true;
        }
      }
      if (roundHasGrid) gridRoundCnt += 1;
      for (const m of r.model_comparison) {
        if (typeof m.mae !== 'number' || !Number.isFinite(m.mae)) continue;
        if (m.model_name === '100% RF') rfMaes.push(m.mae);
        else if (m.model_name === '100% XGB') xgbMaes.push(m.mae);
        else if (m.model_name === '100% Ridge') ridgeMaes.push(m.mae);
      }
    }

    const gridMae = gridErrCnt > 0 ? gridErrSum / gridErrCnt : null;
    const ensExpMae = summary?.avg_mae_expected ?? null;
    const ensPredMae = avg(predPosMaes);
    const evalRoundTotal = summary?.evaluated_rounds ?? rounds.filter((r) => r.mae_expected != null).length;

    const rawItems = [
      { label: `Grid-Only (${gridRoundCnt}R micro)`, val: gridMae, kind: 'baseline', sampleNote: `${gridErrCnt} classified driver-starts across ${gridRoundCnt} rounds` },
      { label: `ApexGrid Ord (${predPosMaes.length}R)`, val: ensPredMae, kind: 'pred', sampleNote: `Macro-avg across ${predPosMaes.length} rounds` },
      { label: `ApexGrid Exp (${evalRoundTotal}R)`, val: ensExpMae, kind: 'exp', sampleNote: `Macro-avg across ${evalRoundTotal} evaluated rounds` },
      { label: `WF 100% RF (${rfMaes.length}R)`, val: avg(rfMaes), kind: 'model', sampleNote: `Macro-avg across ${rfMaes.length} rounds with model_comparison` },
      { label: `WF 100% XGB (${xgbMaes.length}R)`, val: avg(xgbMaes), kind: 'model', sampleNote: `Macro-avg across ${xgbMaes.length} rounds with model_comparison` },
      { label: `WF 100% Ridge (${ridgeMaes.length}R)`, val: avg(ridgeMaes), kind: 'model', sampleNote: `Macro-avg across ${ridgeMaes.length} rounds with model_comparison` },
    ].filter((x): x is { label: string; val: number; kind: string; sampleNote: string } => x.val !== null && Number.isFinite(x.val));

    const hasSampleMismatch =
      (rfMaes.length > 0 && rfMaes.length < evalRoundTotal) ||
      (xgbMaes.length > 0 && xgbMaes.length < evalRoundTotal) ||
      (ridgeMaes.length > 0 && ridgeMaes.length < evalRoundTotal);

    const minMae = rawItems.length > 0 ? Math.min(...rawItems.map((x) => x.val)) : null;
    const items = rawItems.map((x) => {
      const isLowest = minMae !== null && Math.abs(x.val - minMae) < 1e-6;
      const color = isLowest
        ? 'var(--green)'
        : x.kind === 'baseline'
          ? 'var(--whisker-stroke)'
          : x.kind === 'exp'
            ? 'var(--ice)'
            : x.kind === 'pred'
              ? 'var(--amber)'
              : 'var(--text-muted)';
      return { label: x.label, val: x.val, color, isLowest, sampleNote: x.sampleNote };
    });

    const deltaBetter =
      gridMae !== null && ensExpMae !== null ? gridMae - ensExpMae >= 0 : null;
    const deltaText =
      gridMae !== null && ensExpMae !== null
        ? gridMae - ensExpMae >= 0
          ? `Ensemble ${(gridMae - ensExpMae).toFixed(2)} MAE better than grid-only`
          : `Grid-only ${Math.abs(gridMae - ensExpMae).toFixed(2)} MAE lower on classified set`
        : 'Comparing classified MAE';

    const cohortNote = hasSampleMismatch
      ? `Note: Grid-Only is micro-avg (${gridErrCnt} rows); WF single models cover ${rfMaes.length}R subset where model_comparison is exported.`
      : `Note: Grid-Only is micro-avg (${gridErrCnt} rows); ApexGrid rows are macro-avg by round.`;

    const W = 540;
    const rowH = 26;
    const padT = 14;
    const padB = 22;
    const labelW = 178;
    const valW = 52;
    const H = Math.max(76, padT + padB + items.length * rowH);
    const trackW = W - labelW - valW - 10;
    const maxVal = Math.max(3.5, Math.max(...items.map((x) => x.val), 1) * 1.12);

    return { items, deltaText, deltaBetter, cohortNote, gridMae, W, H, rowH, padT, padB, labelW, trackW, maxVal };
  }, [rounds, summary]);

  const scatterData = useMemo(() => {
    const pts: Array<{
      abbr: string;
      team: string;
      trackKey: string;
      rd: string;
      exp: number;
      act: number;
      err: number;
      color: string;
    }> = [];
    const driverSet = new Set<string>();
    for (let i = 0; i < rounds.length; i++) {
      const r = rounds[i];
      const rd = `R${String(r.round_num ?? i + 1).padStart(2, '0')}`;
      for (const d of r.drivers) {
        if (!isClassifiedStatus(d.status)) continue;
        if (d.expected_finish == null || d.actual_position == null) continue;
        const err = Math.abs(d.expected_finish - d.actual_position);
        const color = err <= 2 ? 'var(--ice)' : err <= 5 ? 'var(--amber)' : 'var(--red-text)';
        driverSet.add(d.abbreviation);
        pts.push({
          abbr: d.abbreviation,
          team: d.team_name,
          trackKey: r.track_key,
          rd,
          exp: d.expected_finish,
          act: d.actual_position,
          err,
          color,
        });
      }
    }
    return { pts, drivers: Array.from(driverSet).sort() };
  }, [rounds]);

  const calibrationSeries = useMemo(() => {
    const bins = [
      { label: '0–20%', lo: 0, hi: 20 },
      { label: '20–40%', lo: 20, hi: 40 },
      { label: '40–60%', lo: 40, hi: 60 },
      { label: '60–80%', lo: 60, hi: 80 },
      { label: '80–100%', lo: 80, hi: 100.1 },
    ];
    const buildSeries = (
      name: string,
      color: string,
      extractor: (d: (typeof rounds)[number]['drivers'][number]) => { prob: number; hit: number } | null,
    ) => {
      const agg = bins.map((b) => ({ ...b, n: 0, predSum: 0, hitSum: 0 }));
      for (const r of rounds) {
        for (const d of r.drivers) {
          const item = extractor(d);
          if (!item) continue;
          const pct = item.prob > 0 && item.prob <= 1 ? item.prob * 100 : item.prob;
          const idx = Math.min(4, Math.max(0, Math.floor(pct / 20)));
          agg[idx].n += 1;
          agg[idx].predSum += pct;
          agg[idx].hitSum += item.hit * 100;
        }
      }
      const pts = agg
        .filter((b) => b.n > 0)
        .map((b) => ({
          label: b.label,
          n: b.n,
          predPct: b.predSum / b.n,
          obsPct: b.hitSum / b.n,
        }));
      return { name, color, pts };
    };

    return [
      buildSeries('Podium', 'var(--ice)', (d) => {
        if (d.podium_probability == null || !isClassifiedStatus(d.status) || d.actual_position == null) return null;
        return { prob: d.podium_probability, hit: d.actual_position <= 3 ? 1 : 0 };
      }),
      buildSeries('Points', 'var(--amber)', (d) => {
        if (d.points_probability == null || !isClassifiedStatus(d.status) || d.actual_position == null) return null;
        return { prob: d.points_probability, hit: d.actual_position <= 10 ? 1 : 0 };
      }),
      buildSeries('DNF', 'var(--red-text)', (d) => {
        if (d.dnf_probability == null) return null;
        const status = String(d.status || '').toLowerCase();
        if (status.includes('did not start')) return null;
        return { prob: d.dnf_probability, hit: !isClassifiedStatus(d.status) ? 1 : 0 };
      }),
    ].filter((s) => s.pts.length > 0);
  }, [rounds]);

  if (rounds.length === 0) return null;

  return (
    <div className="grid-2 eval-charts-grid" aria-label={`${year} season telemetry charts`}>
      <div ref={leftChartRef} className="panel">
        <div className="panel-header">
          <span className="panel-title">
            <span className="badge">C1</span>
            MAE by Round ({year})
          </span>
          <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--ice)', display: 'inline-block' }} /> &le;2.5</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--amber)', display: 'inline-block' }} /> &le;3.3</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--red-text)', display: 'inline-block' }} /> &gt;3.3</span>
          </span>
        </div>
        <div className="panel-body chart-tooltip-host">
          {maeTip && (
            <div
              className="chart-tooltip"
              role="tooltip"
              style={getTooltipFlipPosition(maeTip.pctX, undefined, 55)}
            >
              <span>{maeTip.title}</span>
              <span className="chart-tooltip-sub">{maeTip.sub}</span>
            </div>
          )}
          <div className="eval-chart-scroll" role="img" aria-label={`Bar chart of classified MAE for ${rounds.length} rounds in ${year}`}>
            <svg
              className="eval-chart-svg"
              viewBox={`0 0 ${maeChart.W} ${maeChart.H}`}
              onMouseLeave={() => {
                setMaeTip(null);
                onHoverRound?.(null);
              }}
            >
              {maeChart.gridLevels.map((v) => {
                const y = maeChart.padT + maeChart.plotH - (v / maeChart.maxVal) * maeChart.plotH;
                return (
                  <g key={v}>
                    <line
                      x1={maeChart.padL}
                      y1={y}
                      x2={maeChart.W - maeChart.padR}
                      y2={y}
                      stroke="var(--svg-grid)"
                      strokeWidth="1"
                    />
                    <text
                      x={maeChart.padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="var(--svg-axis)"
                      fontFamily="var(--font-mono)"
                      fontSize="9.5"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {v}
                    </text>
                  </g>
                );
              })}

              {2.5 <= maeChart.maxVal && (
                <g pointerEvents="none">
                  <line
                    x1={maeChart.padL}
                    y1={maeChart.padT + maeChart.plotH - (2.5 / maeChart.maxVal) * maeChart.plotH}
                    x2={maeChart.W - maeChart.padR}
                    y2={maeChart.padT + maeChart.plotH - (2.5 / maeChart.maxVal) * maeChart.plotH}
                    stroke="var(--ice)"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                    opacity="0.55"
                  />
                  <text
                    x={maeChart.W - 4}
                    y={maeChart.padT + maeChart.plotH - (2.5 / maeChart.maxVal) * maeChart.plotH + 3}
                    textAnchor="end"
                    fill="var(--ice)"
                    fontFamily="var(--font-mono)"
                    fontSize="9.5"
                    opacity="0.9"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    2.5 target
                  </text>
                </g>
              )}

              {3.3 <= maeChart.maxVal && (
                <g pointerEvents="none">
                  <line
                    x1={maeChart.padL}
                    y1={maeChart.padT + maeChart.plotH - (3.3 / maeChart.maxVal) * maeChart.plotH}
                    x2={maeChart.W - maeChart.padR}
                    y2={maeChart.padT + maeChart.plotH - (3.3 / maeChart.maxVal) * maeChart.plotH}
                    stroke="var(--amber)"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                    opacity="0.45"
                  />
                  <text
                    x={maeChart.W - 4}
                    y={maeChart.padT + maeChart.plotH - (3.3 / maeChart.maxVal) * maeChart.plotH + 3}
                    textAnchor="end"
                    fill="var(--amber)"
                    fontFamily="var(--font-mono)"
                    fontSize="9.5"
                    opacity="0.9"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    3.3 alert
                  </text>
                </g>
              )}

              <g key={`mae-${year}`}>
              {rounds.map((r, idx) => {
                const mae = typeof r.mae_expected === 'number' && Number.isFinite(r.mae_expected) ? r.mae_expected : null;
                const val = mae ?? 0;
                const h = Math.max(2, (val / maeChart.maxVal) * maeChart.plotH);
                const x = maeChart.padL + idx * maeChart.step + (maeChart.step - maeChart.barW) / 2;
                const y = maeChart.padT + maeChart.plotH - h;
                const fill =
                  mae === null ? 'var(--surface-3)' : mae <= 2.5 ? 'var(--ice)' : mae <= 3.3 ? 'var(--amber)' : 'var(--red-text)';
                const rd = r.round_num !== null ? String(r.round_num).padStart(2, '0') : String(idx + 1).padStart(2, '0');
                const isActive = r.track_key === selectedTrackKey;
                const isHovered = r.track_key === hoveredTrackKey;
                const label = `R${rd} ${r.display_name}: MAE ${mae !== null ? mae.toFixed(2) : 'N/A'}`;
                const tip: ChartTipState = {
                  title: `R${rd} · ${r.display_name}`,
                  sub: `MAE ${mae !== null ? mae.toFixed(2) : 'N/A'} · ${r.pred_winner ?? '—'} → ${r.actual_winner ?? '—'}`,
                  pctX: ((x + maeChart.barW / 2) / maeChart.W) * 100,
                };
                return (
                  <g
                    key={r.track_key}
                    className={`mae-bar-group${isActive ? ' active-round' : ''}`}
                    style={{
                      opacity: maeTip && hoveredTrackKey && hoveredTrackKey !== r.track_key ? 0.42 : 1,
                      transition: 'opacity var(--dur-micro) var(--ease-out)',
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={label}
                    aria-pressed={isActive}
                    onMouseEnter={() => {
                      setMaeTip(tip);
                      onHoverRound?.(r.track_key);
                    }}
                    onFocus={() => {
                      setMaeTip(tip);
                      onHoverRound?.(r.track_key);
                    }}
                    onBlur={() => {
                      setMaeTip(null);
                      onHoverRound?.(null);
                    }}
                    onClick={() => onSelectRound(r.track_key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectRound(r.track_key);
                      }
                    }}
                  >
                    {isHovered && !isActive && (
                      <rect
                        x={x - 1}
                        y={y - 1}
                        width={maeChart.barW + 2}
                        height={h + 2}
                        fill="none"
                        stroke="var(--ice)"
                        strokeWidth="1"
                        opacity="0.7"
                      />
                    )}
                    <rect
                      x={x}
                      y={y}
                      width={maeChart.barW}
                      height={h}
                      fill={fill}
                      className={leftChartInView ? 'eval-bar-rise' : undefined}
                      style={{ animationDelay: `${Math.min(idx, 12) * 32}ms` }}
                    />
                    <text
                      x={x + maeChart.barW / 2}
                      y={maeChart.H - 10}
                      textAnchor="middle"
                      fill={isActive ? 'var(--ice)' : 'var(--svg-axis)'}
                      fontFamily="var(--font-mono)"
                      fontSize="9.5"
                      fontWeight={isActive ? '700' : '400'}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {rd}
                    </text>
                  </g>
                );
              })}
              </g>
            </svg>
          </div>
        </div>
      </div>

      <div ref={rightChartRef} className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className="panel-title">
            <span className="badge badge-amber">
              {rightChartMode === 'baseline' ? 'C2' : rightChartMode === 'scatter' ? 'C3' : 'C4'}
            </span>
            {rightChartMode === 'baseline'
              ? 'Model vs. Grid-Only Baseline'
              : rightChartMode === 'scatter'
                ? 'Expected vs. Actual Calibration'
                : 'Probability Calibration Curve'}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="seg-control" role="group" aria-label="Right chart mode">
              <button
                type="button"
                className={`seg-btn ${rightChartMode === 'baseline' ? 'active' : ''}`}
                style={{ padding: '2px 7px', fontSize: 10 }}
                aria-pressed={rightChartMode === 'baseline'}
                onClick={() => {
                  setRightChartMode('baseline');
                  setCalTip(null);
                  setScatterTip(null);
                  setScatterFocusIdx(null);
                }}
              >
                BASELINE
              </button>
              <button
                type="button"
                className={`seg-btn ${rightChartMode === 'scatter' ? 'active' : ''}`}
                style={{ padding: '2px 7px', fontSize: 10 }}
                aria-pressed={rightChartMode === 'scatter'}
                onClick={() => {
                  setRightChartMode('scatter');
                  setBaseTip(null);
                  setCalTip(null);
                }}
              >
                SCATTER
              </button>
              <button
                type="button"
                className={`seg-btn ${rightChartMode === 'calibration' ? 'active' : ''}`}
                style={{ padding: '2px 7px', fontSize: 10 }}
                aria-pressed={rightChartMode === 'calibration'}
                onClick={() => {
                  setRightChartMode('calibration');
                  setBaseTip(null);
                  setScatterTip(null);
                  setScatterFocusIdx(null);
                }}
              >
                RELIABILITY
              </button>
            </div>
            {rightChartMode === 'scatter' && scatterData.drivers.length > 0 && (
              <CustomSelect
                ariaLabel="Highlight driver on calibration scatter"
                value={scatterDriver}
                onChange={(val) => {
                  setScatterDriver(val);
                  setScatterFocusIdx(null);
                  setScatterTip(null);
                }}
                options={[
                  { value: '', label: 'All Drivers' },
                  ...scatterData.drivers.map((d) => ({ value: d, label: d })),
                ]}
                style={{ minWidth: 110, fontSize: 10 }}
              />
            )}
          </div>
        </div>
        <div className="panel-body chart-tooltip-host">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginBottom: 6 }}>
            {rightChartMode === 'baseline' ? (
              <span
                className="mono"
                style={{
                  fontSize: 10,
                  color:
                    baseline.deltaBetter === null
                      ? 'var(--text-secondary)'
                      : baseline.deltaBetter
                        ? 'var(--green)'
                        : 'var(--red-text)',
                }}
              >
                {baseline.deltaText}
              </span>
            ) : rightChartMode === 'scatter' ? (
              <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--ice)', display: 'inline-block' }} /> ≤2</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--amber)', display: 'inline-block' }} /> ≤5</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--red-text)', display: 'inline-block' }} /> &gt;5</span>
              </span>
            ) : (
              <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--ice)', display: 'inline-block' }} /> Pod%</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--amber)', display: 'inline-block' }} /> Pts%</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--red-text)', display: 'inline-block' }} /> DNF%</span>
              </span>
            )}
          </div>
          {rightChartMode === 'calibration' ? (
            (() => {
              const seriesList = calibrationSeries;

              if (seriesList.length === 0) {
                return (
                  <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                    Probability calibration fields unavailable for {year}.
                  </div>
                );
              }

              const W = 560;
              const H = 212;
              const padL = 42;
              const padR = 14;
              const padT = 14;
              const padB = 34;
              const plotW = W - padL - padR;
              const plotH = H - padT - padB;
              const xFor = (p: number) => padL + (Math.max(0, Math.min(100, p)) / 100) * plotW;
              const yFor = (p: number) => padT + plotH - (Math.max(0, Math.min(100, p)) / 100) * plotH;
              const ticks = [0, 20, 40, 60, 80, 100];

              return (
                <>
                  {calTip && (
                    <div
                      className="chart-tooltip"
                      role="tooltip"
                      style={getTooltipFlipPosition(calTip.pctX)}
                    >
                      <span>{calTip.title}</span>
                      <span className="chart-tooltip-sub">{calTip.sub}</span>
                    </div>
                  )}
                  <div className="eval-chart-scroll" role="img" aria-label="Binned probability calibration reliability curve">
                    <svg
                      className="eval-chart-svg"
                      viewBox={`0 0 ${W} ${H}`}
                      onMouseLeave={() => setCalTip(null)}
                    >
                      {ticks.map((t) => (
                        <g key={t}>
                          <line x1={padL} y1={yFor(t)} x2={W - padR} y2={yFor(t)} stroke="var(--svg-grid)" strokeWidth="1" />
                          <line x1={xFor(t)} y1={padT} x2={xFor(t)} y2={H - padB} stroke="var(--border-subtle)" strokeWidth="1" />
                          <text x={padL - 5} y={yFor(t) + 3} textAnchor="end" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {t}%
                          </text>
                          <text x={xFor(t)} y={H - 17} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {t}%
                          </text>
                        </g>
                      ))}
                      <text x={padL + plotW / 2} y={H - 3} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5">
                        PREDICTED PROBABILITY
                      </text>
                      <text x={11} y={padT + plotH / 2} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" transform={`rotate(-90 11 ${padT + plotH / 2})`}>
                        OBSERVED %
                      </text>
                      <line
                        x1={xFor(0)}
                        y1={yFor(0)}
                        x2={xFor(100)}
                        y2={yFor(100)}
                        stroke="var(--whisker-stroke)"
                        strokeWidth="1.2"
                        strokeDasharray="4 3"
                      />
                      {calTip && calTip.cx != null && calTip.cy != null && (
                        <g pointerEvents="none">
                          <line x1={springCalX ?? calTip.cx} y1={padT} x2={springCalX ?? calTip.cx} y2={H - padB} stroke="var(--ice)" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
                          <line x1={padL} y1={springCalY ?? calTip.cy} x2={W - padR} y2={springCalY ?? calTip.cy} stroke="var(--ice)" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
                        </g>
                      )}
                      {seriesList.map((s) => (
                        <g key={s.name}>
                          <polyline
                            key={`cal-line-${year}-${s.name}`}
                            className={rightChartInView ? 'apex-line-draw' : undefined}
                            pathLength={1}
                            fill="none"
                            stroke={s.color}
                            strokeWidth="1.8"
                            opacity="0.9"
                            points={s.pts.map((pt) => `${xFor(pt.predPct).toFixed(1)},${yFor(pt.obsPct).toFixed(1)}`).join(' ')}
                          />
                          {s.pts.map((pt) => {
                            const cx = xFor(pt.predPct);
                            const cy = yFor(pt.obsPct);
                            const tip: ChartTipState = {
                              title: `${s.name} (${pt.label})`,
                              sub: `Pred ${pt.predPct.toFixed(1)}% vs Obs ${pt.obsPct.toFixed(1)}% (n=${pt.n})`,
                              pctX: (cx / W) * 100,
                              cx,
                              cy,
                            };
                            const baseR = Math.min(6, Math.max(3.5, 2.5 + Math.sqrt(pt.n) * 0.25));
                            return (
                              <g
                                key={`${s.name}-${pt.label}`}
                                className="svg-focus-target"
                                role="button"
                                tabIndex={0}
                                aria-label={`${s.name} bin ${pt.label}: predicted ${pt.predPct.toFixed(1)}%, observed ${pt.obsPct.toFixed(1)}%, n=${pt.n}`}
                                onMouseEnter={() => setCalTip(tip)}
                                onFocus={() => setCalTip(tip)}
                                onBlur={() => setCalTip(null)}
                                style={{ cursor: 'pointer' }}
                              >
                                <circle cx={cx} cy={cy} r={Math.max(9, baseR + 4)} fill="transparent" />
                                <circle
                                  cx={cx}
                                  cy={cy}
                                  r={calTip?.cx === cx && calTip?.cy === cy ? baseR + 1.5 : baseR}
                                  fill={s.color}
                                  stroke="var(--bg)"
                                  strokeWidth="1.2"
                                />
                              </g>
                            );
                          })}
                        </g>
                      ))}
                    </svg>
                  </div>
                </>
              );
            })()
          ) : rightChartMode === 'scatter' ? (
            (() => {
              const pts = scatterData.pts;
              if (pts.length === 0) {
                return (
                  <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                    No classified expected vs. actual pairs for {year}.
                  </div>
                );
              }
              const W = 560;
              const H = 212;
              const padL = 42;
              const padR = 14;
              const padT = 14;
              const padB = 34;
              const plotW = W - padL - padR;
              const plotH = H - padT - padB;
              const xFor = (p: number) => padL + ((Math.max(1, Math.min(22, p)) - 1) / 21) * plotW;
              const yFor = (p: number) => padT + plotH - ((Math.max(1, Math.min(22, p)) - 1) / 21) * plotH;
              const ticks = [1, 5, 10, 15, 20, 22];
              const visiblePts = scatterDriver ? pts.filter((p) => p.abbr === scatterDriver) : pts;
              const handleScatterKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
                if (visiblePts.length === 0) return;
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = scatterFocusIdx == null ? 0 : (scatterFocusIdx + 1) % visiblePts.length;
                  setScatterFocusIdx(next);
                  const pt = visiblePts[next];
                  const cx = xFor(pt.exp);
                  const cy = yFor(pt.act);
                  setScatterTip({
                    title: `${pt.abbr} · ${pt.rd}`,
                    sub: `Exp P${pt.exp.toFixed(1)} vs Act P${pt.act} (Enter to inspect)`,
                    pctX: (cx / W) * 100,
                    cx,
                    cy,
                  });
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const next = scatterFocusIdx == null ? visiblePts.length - 1 : (scatterFocusIdx - 1 + visiblePts.length) % visiblePts.length;
                  setScatterFocusIdx(next);
                  const pt = visiblePts[next];
                  const cx = xFor(pt.exp);
                  const cy = yFor(pt.act);
                  setScatterTip({
                    title: `${pt.abbr} · ${pt.rd}`,
                    sub: `Exp P${pt.exp.toFixed(1)} vs Act P${pt.act} (Enter to inspect)`,
                    pctX: (cx / W) * 100,
                    cx,
                    cy,
                  });
                } else if ((e.key === 'Enter' || e.key === ' ') && scatterFocusIdx != null && visiblePts[scatterFocusIdx]) {
                  e.preventDefault();
                  const pt = visiblePts[scatterFocusIdx];
                  onSelectRoundAndDriver?.(pt.trackKey, pt.abbr);
                } else if (e.key === 'Escape') {
                  setScatterFocusIdx(null);
                  setScatterTip(null);
                }
              };

              return (
                <>
                  {scatterTip && (
                    <div
                      className="chart-tooltip"
                      role="tooltip"
                      style={getTooltipFlipPosition(scatterTip.pctX)}
                    >
                      <span>{scatterTip.title}</span>
                      <span className="chart-tooltip-sub">{scatterTip.sub}</span>
                    </div>
                  )}
                  <div className="eval-chart-scroll">
                    <svg
                      className="eval-chart-svg svg-focus-target"
                      viewBox={`0 0 ${W} ${H}`}
                      tabIndex={0}
                      role="img"
                      aria-label={`Expected vs actual finish position scatter plot (${visiblePts.length} observations). Use arrow keys to step through points and Enter to inspect.`}
                      onKeyDown={handleScatterKeyDown}
                      onBlur={() => {
                        setScatterFocusIdx(null);
                        setScatterTip(null);
                      }}
                      onMouseLeave={() => {
                        setScatterFocusIdx(null);
                        setScatterTip(null);
                      }}
                    >
                      {ticks.map((t) => (
                        <g key={t}>
                          <line x1={padL} y1={yFor(t)} x2={W - padR} y2={yFor(t)} stroke="var(--svg-grid)" strokeWidth="1" />
                          <line x1={xFor(t)} y1={padT} x2={xFor(t)} y2={H - padB} stroke="var(--border-subtle)" strokeWidth="1" />
                          <text x={padL - 5} y={yFor(t) + 3} textAnchor="end" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            P{t}
                          </text>
                          <text x={xFor(t)} y={H - 17} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            P{t}
                          </text>
                        </g>
                      ))}
                      <text x={padL + plotW / 2} y={H - 3} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5">
                        EXPECTED FINISH
                      </text>
                      <text x={11} y={padT + plotH / 2} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" transform={`rotate(-90 11 ${padT + plotH / 2})`}>
                        ACTUAL
                      </text>
                      <line
                        x1={xFor(1)}
                        y1={yFor(1)}
                        x2={xFor(22)}
                        y2={yFor(22)}
                        stroke="var(--whisker-stroke)"
                        strokeWidth="1.2"
                        strokeDasharray="4 3"
                      />
                      {scatterTip && scatterTip.cx != null && scatterTip.cy != null && (
                        <g pointerEvents="none">
                          <line x1={springScatterX ?? scatterTip.cx} y1={padT} x2={springScatterX ?? scatterTip.cx} y2={H - padB} stroke="var(--ice)" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
                          <line x1={padL} y1={springScatterY ?? scatterTip.cy} x2={W - padR} y2={springScatterY ?? scatterTip.cy} stroke="var(--ice)" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
                        </g>
                      )}
                      {pts.map((pt, idx) => {
                        const cx = xFor(pt.exp);
                        const cy = yFor(pt.act);
                        const isActive = scatterTip?.cx === cx && scatterTip?.cy === cy;
                        const isHighlighted = !scatterDriver || pt.abbr === scatterDriver;
                        const tip: ChartTipState = {
                          title: `${pt.abbr} · ${pt.rd}`,
                          sub: `Exp P${pt.exp.toFixed(1)} vs Act P${pt.act} (Click to inspect)`,
                          pctX: (cx / W) * 100,
                          cx,
                          cy,
                        };
                        return (
                          <g
                            key={`${pt.rd}-${pt.abbr}-${idx}`}
                            style={{ cursor: onSelectRoundAndDriver ? 'pointer' : undefined }}
                            onClick={() => onSelectRoundAndDriver?.(pt.trackKey, pt.abbr)}
                            onMouseEnter={() => setScatterTip(tip)}
                          >
                            <circle cx={cx} cy={cy} r="7" fill="transparent" />
                            <circle
                              cx={cx}
                              cy={cy}
                              r={isActive ? '5' : scatterDriver && pt.abbr === scatterDriver ? '4.4' : '3.2'}
                              fill={pt.color}
                              opacity={isActive ? '1' : isHighlighted ? (scatterDriver ? '0.95' : '0.58') : '0.12'}
                              stroke={isActive || (scatterDriver && pt.abbr === scatterDriver) ? 'var(--text)' : 'none'}
                              strokeWidth={isActive ? '1.2' : '0.8'}
                              className={rightChartInView ? 'eval-scatter-dot' : undefined}
                              style={{ animationDelay: `${Math.min(idx % 10, 10) * 24}ms` }}
                            />
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </>
              );
            })()
          ) : (
          <>
          {baseTip && (
            <div
              className="chart-tooltip"
              role="tooltip"
              style={{ left: 10, top: 26 }}
            >
              <span>{baseTip.title}</span>
              <span className="chart-tooltip-sub">{baseTip.sub}</span>
            </div>
          )}
          {baseline.items.length > 0 ? (
            <>
              <div className="eval-chart-scroll" role="img" aria-label="Horizontal bar chart comparing grid-only baseline MAE against ApexGrid models">
                <svg
                  className="eval-chart-svg"
                  viewBox={`0 0 ${baseline.W} ${baseline.H}`}
                  onMouseLeave={() => setBaseTip(null)}
                >
                  {[0, baseline.maxVal * 0.5, baseline.maxVal].map((t, idx) => {
                    const tx = baseline.labelW + (t / baseline.maxVal) * baseline.trackW;
                    return (
                      <g key={idx}>
                        <line x1={tx} y1={baseline.padT} x2={tx} y2={baseline.H - baseline.padB} stroke="var(--svg-grid)" strokeWidth="1" />
                        <text
                          x={tx}
                          y={baseline.H - 7}
                          textAnchor="middle"
                          fill="var(--svg-axis)"
                          fontFamily="var(--font-mono)"
                          fontSize="9.5"
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                          {t.toFixed(1)}
                        </text>
                      </g>
                    );
                  })}
                  {baseline.gridMae !== null && (
                    <g pointerEvents="none">
                      <line
                        x1={baseline.labelW + Math.max(4, (baseline.gridMae / baseline.maxVal) * baseline.trackW)}
                        y1={baseline.padT}
                        x2={baseline.labelW + Math.max(4, (baseline.gridMae / baseline.maxVal) * baseline.trackW)}
                        y2={baseline.H - baseline.padB}
                        stroke="var(--text-secondary)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        opacity="0.55"
                      />
                      <text
                        x={baseline.labelW + Math.max(4, (baseline.gridMae / baseline.maxVal) * baseline.trackW)}
                        y={baseline.padT - 3}
                        textAnchor="middle"
                        fill="var(--text-secondary)"
                        fontFamily="var(--font-mono)"
                        fontSize="9"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        Grid {baseline.gridMae.toFixed(2)}
                      </text>
                    </g>
                  )}
                  <g key={`base-${year}`}>
                  {baseline.items.map((it, i) => {
                    const y = baseline.padT + i * baseline.rowH;
                    const bw = Math.max(4, (it.val / baseline.maxVal) * baseline.trackW);
                    const diff = baseline.gridMae !== null ? baseline.gridMae - it.val : null;
                    const tip: ChartTipState = {
                      title: it.label,
                      sub:
                        diff !== null && !it.label.startsWith('Grid-Only')
                          ? `MAE ${it.val.toFixed(2)} (${diff >= 0 ? `-${diff.toFixed(2)} vs grid` : `+${Math.abs(diff).toFixed(2)} vs grid`}) · ${it.sampleNote}`
                          : `MAE ${it.val.toFixed(2)} · ${it.sampleNote}`,
                      pctX: 80,
                    };
                    return (
                      <g
                        key={it.label}
                        className="mae-bar-group svg-focus-target"
                        role="button"
                        tabIndex={0}
                        aria-label={`${it.label}: MAE ${it.val.toFixed(2)}. ${it.sampleNote}`}
                        onMouseEnter={() => setBaseTip(tip)}
                        onFocus={() => setBaseTip(tip)}
                        onBlur={() => setBaseTip(null)}
                      >
                        <text
                          x={baseline.labelW - 8}
                          y={y + 16}
                          textAnchor="end"
                          fill="var(--text)"
                          fontFamily="var(--font-mono)"
                          fontSize="10.5"
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                          {it.label}
                        </text>
                        <rect x={baseline.labelW} y={y + 6} width={baseline.trackW} height={12} fill="var(--surface-2)" />
                        <rect
                          x={baseline.labelW}
                          y={y + 6}
                          width={bw}
                          height={12}
                          fill={it.color}
                          className={rightChartInView ? 'eval-bar-grow-x' : undefined}
                          style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}
                        />
                        <text
                          x={baseline.labelW + baseline.trackW + 8}
                          y={y + 16}
                          fill="var(--text)"
                          fontFamily="var(--font-mono)"
                          fontSize="10.5"
                          fontWeight="700"
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                          {it.val.toFixed(2)}
                        </text>
                      </g>
                    );
                  })}
                  </g>
                </svg>
              </div>
              <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>
                {baseline.cohortNote}
              </div>
            </>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
              Not enough baseline data for {year}.
            </div>
          )}
          </>
          )}
        </div>
      </div>
    </div>
  );
}
