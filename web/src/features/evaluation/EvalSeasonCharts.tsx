import { useMemo, useState } from 'react';
import { CustomSelect } from '../../shared/components/CustomSelect';
import { formatDriverName } from '../../shared/utils/driverNames';
import { useInView } from '../../shared/hooks/useInView';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { useSpring } from '../../shared/hooks/useSpring';
import { getTooltipFlipPosition } from './evalHelpers';
import {
  computeBaselineData,
  computeCalibrationSeries,
  computeScatterData,
  type ChartTipState,
} from './evalChartUtils';
import { EvalMaeChart } from './EvalMaeChart';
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
  const [baseTip, setBaseTip] = useState<ChartTipState | null>(null);
  const [rightChartMode, setRightChartMode] = useState<'baseline' | 'scatter' | 'calibration'>('baseline');
  const [scatterDriver, setScatterDriver] = useState<string>('');
  const [scatterTip, setScatterTip] = useState<ChartTipState | null>(null);
  const [scatterFocusIdx, setScatterFocusIdx] = useState<number | null>(null);
  const [calTip, setCalTip] = useState<ChartTipState | null>(null);
  const { ref: rightChartRef, inView: rightChartInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
  const rightMotionEnabled = useMotionEnabled(rightChartInView);
  const springCalX = useSpring(calTip?.cx ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });
  const springCalY = useSpring(calTip?.cy ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });
  const springScatterX = useSpring(scatterTip?.cx ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });
  const springScatterY = useSpring(scatterTip?.cy ?? null, { stiffness: 420, damping: 34, precision: 0.25, enabled: rightMotionEnabled });

  const baseline = useMemo(() => computeBaselineData(rounds, summary), [rounds, summary]);
  const scatterData = useMemo(() => computeScatterData(rounds), [rounds]);
  const calibrationSeries = useMemo(() => computeCalibrationSeries(rounds), [rounds]);

  if (rounds.length === 0) return null;

  return (
    <div className="grid-2 eval-charts-grid" aria-label={`${year} season telemetry charts`}>
      <EvalMaeChart
        year={year}
        rounds={rounds}
        selectedTrackKey={selectedTrackKey}
        hoveredTrackKey={hoveredTrackKey}
        onHoverRound={onHoverRound}
        onSelectRound={onSelectRound}
      />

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
                className={`seg-btn seg-btn-sm ${rightChartMode === 'baseline' ? 'active' : ''}`}
                aria-pressed={rightChartMode === 'baseline'}
                onClick={() => {
                  setRightChartMode('baseline');
                  setCalTip(null);
                  setScatterTip(null);
                  setScatterFocusIdx(null);
                }}
              >
                Baseline
              </button>
              <button
                type="button"
                className={`seg-btn seg-btn-sm ${rightChartMode === 'scatter' ? 'active' : ''}`}
                aria-pressed={rightChartMode === 'scatter'}
                onClick={() => {
                  setRightChartMode('scatter');
                  setBaseTip(null);
                  setCalTip(null);
                }}
              >
                Scatter
              </button>
              <button
                type="button"
                className={`seg-btn seg-btn-sm ${rightChartMode === 'calibration' ? 'active' : ''}`}
                aria-pressed={rightChartMode === 'calibration'}
                onClick={() => {
                  setRightChartMode('calibration');
                  setBaseTip(null);
                  setScatterTip(null);
                  setScatterFocusIdx(null);
                }}
              >
                Reliability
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
                style={{ minWidth: 110, fontSize: 11 }}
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
                  fontSize: 11,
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
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--ice)', display: 'inline-block' }} /> ≤2</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--amber)', display: 'inline-block' }} /> ≤5</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><i style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--red-text)', display: 'inline-block' }} /> &gt;5</span>
              </span>
            ) : (
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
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
              const padL = 48;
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
                          <text x={padL - 5} y={yFor(t) + 3} textAnchor="end" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {t}%
                          </text>
                          <text x={xFor(t)} y={H - 17} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {t}%
                          </text>
                        </g>
                      ))}
                      <text x={padL + plotW / 2} y={H - 3} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5">
                        Predicted probability
                      </text>
                      <text x={11} y={padT + plotH / 2} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5" transform={`rotate(-90 11 ${padT + plotH / 2})`}>
                        Observed %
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
              const padL = 48;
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
                    title: `${formatDriverName(pt.abbr, 'full')} · ${pt.rd}`,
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
                    title: `${formatDriverName(pt.abbr, 'full')} · ${pt.rd}`,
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
                          <text x={padL - 5} y={yFor(t) + 3} textAnchor="end" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            P{t}
                          </text>
                          <text x={xFor(t)} y={H - 17} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                            P{t}
                          </text>
                        </g>
                      ))}
                      <text x={padL + plotW / 2} y={H - 3} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5">
                        Expected finish
                      </text>
                      <text x={11} y={padT + plotH / 2} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="11.5" transform={`rotate(-90 11 ${padT + plotH / 2})`}>
                        Actual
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
                          title: `${formatDriverName(pt.abbr, 'full')} · ${pt.rd}`,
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
                          fontSize="11.5"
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
                        fontSize="11"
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
                          fontSize="11.5"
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
                          fontSize="11.5"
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
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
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
