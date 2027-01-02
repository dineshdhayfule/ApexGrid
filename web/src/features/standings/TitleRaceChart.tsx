import { useMemo, useRef, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { RoundStepper } from '../../shared/components/RoundStepper';
import { formatDriverName } from '../../shared/utils/driverNames';
import { getTeamColor } from '../../shared/utils/teams';
import { useInView } from '../../shared/hooks/useInView';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { useSpring } from '../../shared/hooks/useSpring';
import type { RoundSummary } from '../../shared/api/types';
import type { SeasonStandingsAnalytics } from './standingsAnalytics';
import type { StandingsMode } from './StandingsView';

export type ChartScope = 'top6' | 'top10' | 'midfield' | 'all';
export type ChartMetric = 'points' | 'positions';

interface TitleRaceChartProps {
  year: number;
  analytics: SeasonStandingsAnalytics;
  boardTab: 'wdc' | 'wcc' | 'sprint';
  standingsMode: StandingsMode;
  calendarRounds: RoundSummary[];
  selectedRound: RoundSummary | null;
  canPrevRound: boolean;
  canNextRound: boolean;
  onStepRound?: (delta: -1 | 1) => void;
  chartScope: ChartScope;
  onChartScopeChange: (scope: ChartScope) => void;
  isolatedKeys: Set<string>;
  onIsolatedKeysChange: React.Dispatch<React.SetStateAction<Set<string>>>;
  panelRef?: React.RefObject<HTMLDivElement>;
}

export function TitleRaceChart({
  year,
  analytics,
  boardTab,
  standingsMode,
  calendarRounds,
  selectedRound,
  canPrevRound,
  canNextRound,
  onStepRound,
  chartScope,
  onChartScopeChange,
  isolatedKeys,
  onIsolatedKeysChange,
  panelRef,
}: TitleRaceChartProps) {
  const [chartMetric, setChartMetric] = useState<ChartMetric>('points');
  const [hoveredSeriesKey, setHoveredSeriesKey] = useState<string | null>(null);
  const [titleHoverIdx, setTitleHoverIdx] = useState<number | null>(null);
  const fallbackRef = useRef<HTMLDivElement>(null);
  const activePanelRef = panelRef ?? fallbackRef;

  const motionEnabled = useMotionEnabled();
  const { ref: titleChartViewRef, inView: titleChartInView } = useInView<HTMLDivElement>({ threshold: 0.15 });

  const chartSeries = useMemo(() => {
    const rounds = analytics.rounds;
    const fullList = boardTab === 'wcc' ? analytics.wcc : analytics.wdc;
    const totalCount = fullList.length;

    const rankMap = new Map<string, number[]>();
    fullList.forEach((item) => {
      const key = 'abbr' in item ? item.abbr : item.team;
      rankMap.set(key, new Array(rounds.length).fill(totalCount));
    });
    for (let rIdx = 0; rIdx < rounds.length; rIdx++) {
      const sorted = [...fullList]
        .map((item, finalIdx) => ({
          key: 'abbr' in item ? item.abbr : item.team,
          pts: item.cumPoints[rIdx] ?? 0,
          finalIdx,
        }))
        .sort((a, b) => b.pts - a.pts || a.finalIdx - b.finalIdx);
      sorted.forEach((entry, posIdx) => {
        const arr = rankMap.get(entry.key);
        if (arr) arr[rIdx] = posIdx + 1;
      });
    }

    const wdcSlice =
      chartScope === 'top6'
        ? analytics.wdc.slice(0, 6)
        : chartScope === 'top10'
          ? analytics.wdc.slice(0, 10)
          : chartScope === 'midfield'
            ? analytics.wdc.slice(6)
            : analytics.wdc;

    const entries =
      boardTab === 'wcc'
        ? analytics.wcc.map((c, idx) => ({
            key: c.team,
            team: c.team,
            label: `${c.team} (${c.points})`,
            points: c.cumPoints,
            ranks: rankMap.get(c.team) ?? [],
            featured: idx < 5,
          }))
        : wdcSlice.map((d, idx) => ({
            key: d.abbr,
            team: d.team,
            label: `${formatDriverName(d.abbr, 'short')} (${d.points})`,
            points: d.cumPoints,
            ranks: rankMap.get(d.abbr) ?? [],
            featured: idx < 6,
          }));

    const seenTeam = new Set<string>();
    const styled = entries.map((e) => {
      const dashed = boardTab !== 'wcc' && seenTeam.has(e.team);
      seenTeam.add(e.team);
      return {
        ...e,
        color: getTeamColor(e.team),
        dashed,
      };
    });

    const activeForScale =
      isolatedKeys.size > 0 ? styled.filter((s) => isolatedKeys.has(s.key)) : styled;
    const scalePool = activeForScale.length > 0 ? activeForScale : styled;
    const maxPts = Math.max(10, ...scalePool.flatMap((s) => s.points));
    return { rounds, series: styled, maxPts, totalCount };
  }, [analytics, boardTab, chartScope, isolatedKeys]);

  const titleCrosshairTargetX = useMemo(() => {
    if (titleHoverIdx === null) return null;
    const n = chartSeries.rounds.length;
    const padL = 38;
    const padR = 14;
    const plotW = 680 - padL - padR;
    return padL + (n > 1 ? (titleHoverIdx / (n - 1)) * plotW : plotW / 2);
  }, [titleHoverIdx, chartSeries]);

  const springTitleX = useSpring(titleCrosshairTargetX, {
    stiffness: 420,
    damping: 34,
    precision: 0.25,
    enabled: motionEnabled && titleChartInView,
  });

  const W = 680;
  const H = 250;
  const padL = 38;
  const padR = 14;
  const padT = 12;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const n = chartSeries.rounds.length;
  const xFor = (i: number) => padL + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const isPosMode = chartMetric === 'positions';
  const totalRank = Math.max(2, chartSeries.totalCount);
  const yForPts = (pts: number) => padT + plotH - (pts / chartSeries.maxPts) * plotH;
  const yForRank = (rank: number) => padT + ((rank - 1) / (totalRank - 1)) * plotH;
  const ticks = isPosMode
    ? [1, Math.round((1 + totalRank) / 2), totalRank]
    : [0, Math.round(chartSeries.maxPts * 0.5), Math.round(chartSeries.maxPts)];

  const handleTitleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    const frac = n > 1 ? (svgX - padL) / plotW : 0;
    const idx = Math.max(0, Math.min(n - 1, Math.round(frac * Math.max(1, n - 1))));
    setTitleHoverIdx(idx);
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (n === 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setTitleHoverIdx((cur) => (cur == null ? 0 : Math.min(n - 1, cur + 1)));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setTitleHoverIdx((cur) => (cur == null ? n - 1 : Math.max(0, cur - 1)));
    } else if (e.key === 'Escape') {
      setTitleHoverIdx(null);
    }
  };

  const nRounds = chartSeries.rounds.length;
  const legendIdx =
    titleHoverIdx != null && titleHoverIdx >= 0 && titleHoverIdx < nRounds
      ? titleHoverIdx
      : nRounds > 0
        ? nRounds - 1
        : -1;
  const orderedLegend =
    legendIdx >= 0
      ? [...chartSeries.series].sort((a, b) =>
          isPosMode ? a.ranks[legendIdx] - b.ranks[legendIdx] : b.points[legendIdx] - a.points[legendIdx],
        )
      : chartSeries.series;

  const list = boardTab === 'wdc' ? analytics.wdc : analytics.wcc;
  const leaderPts = list[0]?.points ?? 0;
  const chasers = list.slice(1, 5);

  return (
    <div ref={activePanelRef} className="panel standings-chart-panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="panel-title">
          <TrendingUp size={13} color="var(--text-secondary)" aria-hidden="true" />
          {boardTab === 'wdc' ? 'WDC Title Race' : 'WCC Title Race'}
        </span>
        {calendarRounds.length > 0 && onStepRound && (
          <div className="standings-chart-mobile-stepper" aria-label="Step title race round cutoff">
            <RoundStepper
              canPrev={canPrevRound}
              canNext={canNextRound}
              onPrev={() => onStepRound(-1)}
              onNext={() => onStepRound(1)}
            />
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 34, textAlign: 'center' }}>
              {standingsMode === 'through' && selectedRound
                ? `R${String(selectedRound.round_number).padStart(2, '0')}`
                : 'All'}
            </span>
          </div>
        )}
        <div className="standings-chart-controls" data-scroll-container>
          <div className="seg-control" role="group" aria-label="Chart metric mode">
            {(['points', 'positions'] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`seg-btn seg-btn-sm ${chartMetric === m ? 'active' : ''}`}
                aria-pressed={chartMetric === m}
                onClick={() => setChartMetric(m)}
              >
                {m === 'points' ? 'Points' : 'Positions'}
              </button>
            ))}
          </div>
          {boardTab === 'wdc' && (
            <div className="seg-control" role="group" aria-label="Title race chart driver scope">
              {(
                [
                  'top6',
                  'top10',
                  ...(analytics.wdc.length > 6 ? (['midfield'] as const) : []),
                  'all',
                ] as const
              ).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  className={`seg-btn seg-btn-sm ${chartScope === sc ? 'active' : ''}`}
                  aria-pressed={chartScope === sc}
                  onClick={() => onChartScopeChange(sc)}
                >
                  {sc === 'top6'
                    ? 'Top 6'
                    : sc === 'top10'
                      ? 'Top 10'
                      : sc === 'midfield'
                        ? 'P7+'
                        : `All (${analytics.wdc.length})`}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="standings-chart-legend mono" role="group" aria-label="Toggle series visibility">
        {nRounds > 0 && (() => {
          const r = chartSeries.rounds[legendIdx];
          return (
            <span
              className={`standings-legend-round-pill${titleHoverIdx != null ? ' is-scrubbing' : ''}`}
              aria-live="polite"
            >
              R{String(r.round_num ?? legendIdx + 1).padStart(2, '0')} · {r.display_name}
            </span>
          );
        })()}
        {orderedLegend.map((s) => {
          const isActive = isolatedKeys.size === 0 || isolatedKeys.has(s.key);
          const isIsolated = isolatedKeys.has(s.key);
          const isScrub = titleHoverIdx != null && legendIdx >= 0;
          const val = legendIdx >= 0 ? (isPosMode ? s.ranks[legendIdx] : s.points[legendIdx]) : null;
          const prev = !isPosMode && legendIdx > 0 ? s.points[legendIdx - 1] : 0;
          const delta = !isPosMode && legendIdx >= 0 && val != null ? Math.max(0, val - prev) : 0;
          return (
            <button
              key={s.key}
              type="button"
              className={`standings-legend-btn mono ${!isActive ? 'dimmed' : ''} ${isIsolated ? 'isolated' : ''} ${isScrub ? 'is-scrubbing' : ''}`}
              aria-pressed={isIsolated}
              title={isIsolated ? `Show all or remove ${s.key}` : `Isolate ${s.key}`}
              onMouseEnter={() => setHoveredSeriesKey(s.key)}
              onMouseLeave={() => setHoveredSeriesKey(null)}
              onFocus={() => setHoveredSeriesKey(s.key)}
              onBlur={() => setHoveredSeriesKey(null)}
              onClick={() => {
                onIsolatedKeysChange((prevSet) => {
                  const next = new Set(prevSet);
                  if (next.has(s.key)) {
                    next.delete(s.key);
                  } else {
                    next.add(s.key);
                  }
                  return next;
                });
              }}
            >
              <i
                style={{
                  width: 10,
                  height: s.dashed ? 0 : 2.5,
                  borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                  background: s.dashed ? undefined : s.color,
                  display: 'inline-block',
                }}
              />
              <span>
                {s.key}{' '}
                {val != null ? (isPosMode ? `P${val}` : `(${val.toFixed(0)})`) : ''}
              </span>
              {!isPosMode && delta > 0 && isScrub && (
                <span className="standings-legend-delta">+{delta.toFixed(0)}</span>
              )}
            </button>
          );
        })}
        {isolatedKeys.size > 0 && (
          <button
            type="button"
            className="standings-legend-reset mono"
            onClick={() => onIsolatedKeysChange(new Set())}
          >
            Reset
          </button>
        )}
      </div>

      <div className="panel-body standings-chart-body">
        <div ref={titleChartViewRef} className="standings-title-chart-wrap">
          <div className="eval-chart-scroll">
            <svg
              className="eval-chart-svg svg-focus-target"
              viewBox={`0 0 ${W} ${H}`}
              tabIndex={0}
              role="img"
              aria-label={`${year} ${boardTab.toUpperCase()} ${isPosMode ? 'championship position progression' : 'cumulative points progression'}. Use left and right arrow keys to scrub rounds.`}
              onMouseMove={handleTitleMove}
              onMouseLeave={() => setTitleHoverIdx(null)}
              onKeyDown={handleTitleKeyDown}
              onBlur={() => setTitleHoverIdx(null)}
            >
              {ticks.map((t) => {
                const y = isPosMode ? yForRank(t) : yForPts(t);
                return (
                  <g key={t}>
                    <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--svg-grid)" strokeWidth="1" />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="var(--svg-axis)"
                      fontFamily="var(--font-mono)"
                      fontSize="12"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {isPosMode ? `P${t}` : t}
                    </text>
                  </g>
                );
              })}
              {titleHoverIdx != null && (
                <line
                  x1={0}
                  y1={padT}
                  x2={0}
                  y2={H - padB}
                  stroke="var(--ice)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  opacity="0.55"
                  pointerEvents="none"
                  style={{
                    transform: `translateX(${springTitleX ?? xFor(titleHoverIdx)}px)`,
                  }}
                />
              )}
              {chartSeries.series.map((s) => {
                const isActive = isolatedKeys.size === 0 || isolatedKeys.has(s.key);
                const isFocusedHover = hoveredSeriesKey === s.key;
                const vals = isPosMode ? s.ranks : s.points;
                const pts = vals
                  .map((val, i) => `${xFor(i).toFixed(1)},${(isPosMode ? yForRank(val) : yForPts(val)).toFixed(1)}`)
                  .join(' ');
                const strokeWidth = isFocusedHover
                  ? '2.8'
                  : isolatedKeys.size > 0
                    ? isActive
                      ? '2.4'
                      : '1'
                    : s.featured
                      ? '2'
                      : '1.3';
                const opacity = hoveredSeriesKey
                  ? isFocusedHover
                    ? '1'
                    : '0.12'
                  : isolatedKeys.size > 0
                    ? isActive
                      ? '1'
                      : '0.14'
                    : s.featured
                      ? '1'
                      : '0.45';
                return (
                  <g
                    key={s.key}
                    onMouseEnter={() => setHoveredSeriesKey(s.key)}
                    onMouseLeave={() => setHoveredSeriesKey((cur) => (cur === s.key ? null : cur))}
                  >
                    <polyline
                      key={`${boardTab}-${chartScope}-${chartMetric}-${s.key}`}
                      className={`title-race-series${titleChartInView ? ' apex-line-draw' : ''}`}
                      pathLength={1}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={strokeWidth}
                      opacity={opacity}
                      strokeDasharray={s.dashed ? '5 3' : undefined}
                      points={pts}
                    />
                    {titleHoverIdx != null && isActive && vals[titleHoverIdx] != null && (
                      <circle
                        cx={xFor(titleHoverIdx)}
                        cy={isPosMode ? yForRank(vals[titleHoverIdx]) : yForPts(vals[titleHoverIdx])}
                        r="3.5"
                        fill={s.color}
                        stroke="var(--bg)"
                        strokeWidth="1.2"
                        pointerEvents="none"
                      />
                    )}
                  </g>
                );
              })}
              {chartSeries.rounds.map((r, i) => {
                if (i % 2 !== 0 && i !== n - 1) return null;
                const rd = r.round_num !== null ? String(r.round_num).padStart(2, '0') : String(i + 1).padStart(2, '0');
                return (
                  <text
                    key={r.track_key}
                    x={xFor(i)}
                    y={H - 6}
                    textAnchor="middle"
                    className={i !== 0 && i !== n - 1 && i !== Math.floor(n / 2) && i % 4 !== 0 && titleHoverIdx !== i ? 'svg-tick-minor' : undefined}
                    fill={titleHoverIdx === i ? 'var(--ice)' : 'var(--svg-axis)'}
                    fontFamily="var(--font-mono)"
                    fontSize="11"
                    fontWeight={titleHoverIdx === i ? '700' : '400'}
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    R{rd}
                  </text>
                );
              })}
            </svg>
          </div>
        </div>

        {chasers.length > 0 && (
          <div className="standings-gap-strip mono">
            <span style={{ color: 'var(--text-muted)' }}>Gap to P1:</span>
            {chasers.map((c, idx) => {
              const label = 'abbr' in c ? c.abbr : c.team;
              const gap = leaderPts - c.points;
              return (
                <span key={label} style={{ color: 'var(--text-secondary)' }}>
                  P{idx + 2} <strong style={{ color: 'var(--text)' }}>{label}</strong>{' '}
                  <span style={{ color: gap === 0 ? 'var(--ice)' : 'var(--amber)' }}>-{gap.toFixed(0)}</span>
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
