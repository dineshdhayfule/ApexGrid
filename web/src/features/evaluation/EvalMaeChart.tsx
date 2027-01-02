import { useMemo, useState } from 'react';
import { useInView } from '../../shared/hooks/useInView';
import { formatDriverName } from '../../shared/utils/driverNames';
import { getTooltipFlipPosition } from './evalHelpers';
import { computeMaeChartLayout, type ChartTipState } from './evalChartUtils';
import type { SeasonOverviewRound } from '../../shared/api/types';

interface EvalMaeChartProps {
  year: number;
  rounds: SeasonOverviewRound[];
  selectedTrackKey: string;
  hoveredTrackKey?: string | null;
  onHoverRound?: (trackKey: string | null) => void;
  onSelectRound: (trackKey: string) => void;
}

export function EvalMaeChart({
  year,
  rounds,
  selectedTrackKey,
  hoveredTrackKey,
  onHoverRound,
  onSelectRound,
}: EvalMaeChartProps) {
  const [maeTip, setMaeTip] = useState<ChartTipState | null>(null);
  const { ref: leftChartRef, inView: leftChartInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
  const maeChart = useMemo(() => computeMaeChartLayout(rounds), [rounds]);

  return (
    <div ref={leftChartRef} className="panel">
      <div className="panel-header">
        <span className="panel-title">
          <span className="badge">C1</span>
          MAE by Round ({year})
        </span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
                    fontSize="11.5"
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
                  fontSize="11"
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
                  fontSize="11"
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
                  sub: `MAE ${mae !== null ? mae.toFixed(2) : 'N/A'} · ${r.pred_winner ? formatDriverName(r.pred_winner, 'full') : '-'} → ${r.actual_winner ? formatDriverName(r.actual_winner, 'full') : '-'}`,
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
                      className={idx !== 0 && idx !== rounds.length - 1 && idx !== Math.floor(rounds.length / 2) && idx % 4 !== 0 && !isActive ? 'svg-tick-minor' : undefined}
                      fill={isActive ? 'var(--ice)' : 'var(--svg-axis)'}
                      fontFamily="var(--font-mono)"
                      fontSize="11.5"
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
  );
}
