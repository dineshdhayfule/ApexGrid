import { forwardRef, memo, useEffect, useMemo, useState } from 'react';
import { Pin, TrendingUp } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { DriverName } from '../../shared/components/DriverName';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
import { useSpring } from '../../shared/hooks/useSpring';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { useInView } from '../../shared/hooks/useInView';
import { isClassifiedStatus, isDnsStatus } from '../../shared/utils/format';
import { formatRaceStatusLabel, getTooltipFlipPosition } from './evalHelpers';
import { CustomSelect } from '../../shared/components/CustomSelect';
import type { SeasonOverviewRound } from '../../shared/api/types';

interface DriverSeasonTrackerProps {
  year: number;
  driverCodes: string[];
  trackedDriver: string;
  onTrackedDriverChange: (abbr: string) => void;
  overviewRounds: SeasonOverviewRound[];
  selectedTrackKey: string;
  onSelectTrack: (trackKey: string) => void;
}

export const DriverSeasonTracker = memo(
  forwardRef<HTMLDivElement, DriverSeasonTrackerProps>(function DriverSeasonTracker(
    {
      year,
      driverCodes,
      trackedDriver,
      onTrackedDriverChange,
      overviewRounds,
      selectedTrackKey,
      onSelectTrack,
    },
    ref,
  ) {
    const [showRoundLog, setShowRoundLog] = useState(false);
    const [traceHoverIdx, setTraceHoverIdx] = useState<number | null>(null);
    useEffect(() => {
      setTraceHoverIdx(null);
    }, [trackedDriver, year]);
    const { isDriverPinned, isTeamPinned, togglePinDriver, evictionNotice } = usePinnedFavorites();
    const trackerSummary = useMemo(() => {
      if (!trackedDriver || overviewRounds.length === 0) return null;
      const rows: Array<{
        round: SeasonOverviewRound;
        grid: number | null;
        isPitLane: boolean;
        predicted: number | null;
        expected: number | null;
        actual: number | null;
        classified: boolean;
        delta: number | null;
        points: number | null;
        sprintPoints: number | null;
        totalRoundPts: number | null;
        status: string | null;
      }> = [];
      const grids: number[] = [];
      const preds: number[] = [];
      const acts: number[] = [];
      let wins = 0;
      let pods = 0;
      let dnfs = 0;
      let dnsCount = 0;
      let totalPts = 0;
      let latestTeam = '';

      for (const r of overviewRounds) {
        const p = r.drivers.find((d) => d.abbreviation === trackedDriver);
        if (!p) continue;
        if (p.team_name) latestTeam = p.team_name;
        const classified = isClassifiedStatus(p.status);
        const dns = isDnsStatus(p.status);
        if (p.grid !== null && Number.isFinite(p.grid)) grids.push(p.grid);
        if (p.predicted_position !== null && Number.isFinite(p.predicted_position)) preds.push(p.predicted_position);
        if (classified && p.actual_position !== null && Number.isFinite(p.actual_position)) {
          acts.push(p.actual_position);
          if (p.actual_position === 1) wins += 1;
          if (p.actual_position <= 3) pods += 1;
        }
        if (dns) dnsCount += 1;
        else if (!classified) dnfs += 1;
        const gpPts = p.points != null && Number.isFinite(p.points) ? p.points : null;
        const sprPts = p.sprint_points != null && Number.isFinite(p.sprint_points) ? p.sprint_points : null;
        if (gpPts !== null) totalPts += gpPts;
        if (sprPts !== null) totalPts += sprPts;
        const totalRoundPts = gpPts !== null || sprPts !== null ? (gpPts ?? 0) + (sprPts ?? 0) : null;
        rows.push({
          round: r,
          grid: p.grid,
          isPitLane: p.is_pit_lane_start,
          predicted: p.predicted_position,
          expected: p.expected_finish,
          actual: p.actual_position,
          classified,
          delta: classified ? p.delta : null,
          points: gpPts,
          sprintPoints: sprPts,
          totalRoundPts,
          status: p.status,
        });
      }

      const avgVal = (arr: number[]) =>
        arr.length > 0 ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2) : '-';

      return {
        abbr: trackedDriver,
        team: latestTeam || 'Unknown',
        rows,
        avgGrid: avgVal(grids),
        avgPred: avgVal(preds),
        avgAct: avgVal(acts),
        wins,
        pods,
        dnfs,
        dnsCount,
        totalPts,
      };
    }, [trackedDriver, overviewRounds]);

    const { ref: traceRef, inView: traceInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
    const traceMotionEnabled = useMotionEnabled(traceInView);
    const traceTargetX = useMemo(() => {
      if (traceHoverIdx === null || !trackerSummary) return null;
      const n = trackerSummary.rows.length;
      const padL = 30;
      const padR = 12;
      const plotW = 1080 - padL - padR;
      return padL + (n > 1 ? (traceHoverIdx / (n - 1)) * plotW : plotW / 2);
    }, [traceHoverIdx, trackerSummary]);
    const springTraceX = useSpring(traceTargetX, { stiffness: 420, damping: 34, precision: 0.25, enabled: traceMotionEnabled });

    if (driverCodes.length === 0 || !trackerSummary) return null;

    if (trackerSummary.rows.length === 0) {
      return (
        <div ref={ref} className="panel tracker-panel">
          <div className="panel-header">
            <span className="panel-title">
              <TrendingUp size={13} aria-hidden="true" />
              Driver Season Tracker ({year})
            </span>
          </div>
          <div className="panel-body" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 24 }}>
            No evaluated race entries found for {trackedDriver} in {year}. Select another driver above.
          </div>
        </div>
      );
    }

    return (
      <div ref={ref} className="panel tracker-panel">
        <div className="panel-header">
          <span className="panel-title">
            <TrendingUp size={13} aria-hidden="true" />
            Driver Season Tracker ({year})
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn-markings ${showRoundLog ? 'active' : ''}`}
              aria-expanded={showRoundLog}
              aria-controls="driver-round-log"
              onClick={() => setShowRoundLog((v) => !v)}
            >
              {showRoundLog ? 'Hide round log' : `Show round log (${trackerSummary.rows.length})`}
            </button>
            {evictionNotice && (
              <span className="badge badge-amber mono" role="status" aria-live="polite">
                {evictionNotice}
              </span>
            )}
            <label htmlFor="eval-driver-tracker-select" className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Driver
            </label>
            <CustomSelect
              id="eval-driver-tracker-select"
              value={trackedDriver}
              ariaLabel={`Select driver to track in ${year}`}
              options={driverCodes.map((code) => ({ value: code, label: code }))}
              onChange={onTrackedDriverChange}
              style={{ width: 120 }}
            />
            {trackedDriver && (
              <button
                type="button"
                className={`btn-markings ${isDriverPinned(trackedDriver) ? 'active' : ''}`}
                aria-pressed={isDriverPinned(trackedDriver)}
                title={isDriverPinned(trackedDriver) ? `Unpin ${trackedDriver}` : `Pin ${trackedDriver} across tabs`}
                onClick={() => togglePinDriver(trackedDriver)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  ...(isDriverPinned(trackedDriver)
                    ? { borderColor: 'color-mix(in srgb, var(--amber) 55%, transparent)', background: 'var(--amber-dim)', color: 'var(--amber)' }
                    : {}),
                }}
              >
                <Pin size={11} aria-hidden="true" />
                {isDriverPinned(trackedDriver) ? 'Pinned' : 'Pin'}
              </button>
            )}
          </div>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="tracker-stats-strip" data-scroll-container aria-live="polite">
            <span
              className={`badge ${isDriverPinned(trackerSummary.abbr) || isTeamPinned(trackerSummary.team) ? 'badge-amber' : ''}`}
            >
              <span className="team-stripe" style={{ background: getTeamColor(trackerSummary.team), height: 12 }} />
              <DriverName code={trackerSummary.abbr} /> · {trackerSummary.team}
            </span>
            <span className="badge mono">AVG GRID {trackerSummary.avgGrid}</span>
            <span className="badge mono">AVG PRED {trackerSummary.avgPred}</span>
            <span className="badge mono">AVG ACT {trackerSummary.avgAct}</span>
            <span className="badge badge-green mono">
              WINS {trackerSummary.wins} · POD {trackerSummary.pods}
            </span>
            <span className={`badge mono ${trackerSummary.dnfs > 0 ? 'badge-red' : ''}`}>
              DNF {trackerSummary.dnfs}{trackerSummary.dnsCount > 0 ? ` · DNS ${trackerSummary.dnsCount}` : ''}
            </span>
            <span className="badge mono" title="Includes GP and Sprint championship points">
              PTS {trackerSummary.totalPts % 1 === 0 ? trackerSummary.totalPts.toFixed(0) : trackerSummary.totalPts.toFixed(1)}
            </span>
          </div>

          {trackerSummary.rows.length > 1 && (() => {
            const W = 1080;
            const H = 168;
            const padL = 34;
            const padR = 12;
            const padT = 12;
            const padB = 34;
            const plotW = W - padL - padR;
            const plotH = H - padT - padB;
            const n = trackerSummary.rows.length;
            const xFor = (i: number) => padL + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
            const yFor = (pos: number) => padT + ((Math.min(22, Math.max(1, pos)) - 1) / 21) * plotH;
            const predPts = trackerSummary.rows
              .map((r, i) => (r.predicted !== null ? `${xFor(i).toFixed(1)},${yFor(r.predicted).toFixed(1)}` : null))
              .filter((p): p is string => p !== null);
            const actSegments: string[][] = [];
            let currentSeg: string[] = [];
            trackerSummary.rows.forEach((r, i) => {
              if (r.classified && r.actual !== null) {
                currentSeg.push(`${xFor(i).toFixed(1)},${yFor(r.actual).toFixed(1)}`);
              } else if (currentSeg.length > 0) {
                actSegments.push(currentSeg);
                currentSeg = [];
              }
            });
            if (currentSeg.length > 0) actSegments.push(currentSeg);

            const hoveredRow =
              traceHoverIdx != null && traceHoverIdx >= 0 && traceHoverIdx < n
                ? trackerSummary.rows[traceHoverIdx]
                : null;
            const hoverPctX = traceHoverIdx != null ? (xFor(traceHoverIdx) / W) * 100 : 50;
            const handleTraceMove = (e: React.MouseEvent<SVGSVGElement>) => {
              if (n === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const svgX = ((e.clientX - rect.left) / rect.width) * W;
              const frac = n > 1 ? (svgX - padL) / plotW : 0;
              const idx = Math.max(0, Math.min(n - 1, Math.round(frac * Math.max(1, n - 1))));
              setTraceHoverIdx(idx);
            };

            return (
              <div ref={traceRef} className="panel-elevated chart-tooltip-host" style={{ padding: '8px 10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    R01–R{String(n).padStart(2, '0')} position trace (P1 top · P22 bottom)
                  </span>
                  <span className="mono" style={{ fontSize: 11, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--amber)' }}>◇ Grid</span>
                    <span style={{ color: 'var(--ice)' }}>--- Pred</span>
                    <span style={{ color: 'var(--green)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <i aria-hidden="true" style={{ display: 'inline-block', width: 12, height: 2, background: 'var(--green)' }} />
                      Act
                    </span>
                    <span style={{ color: 'var(--red-text)' }}>× DNF/DNS</span>
                  </span>
                </div>
                {hoveredRow && traceHoverIdx != null && (
                  <div
                    className="chart-tooltip mono"
                    role="tooltip"
                    style={getTooltipFlipPosition(hoverPctX)}
                  >
                    <span>
                      R{String(hoveredRow.round.round_num ?? traceHoverIdx + 1).padStart(2, '0')} · {hoveredRow.round.display_name}
                    </span>
                    <span className="chart-tooltip-sub">
                      Grid {hoveredRow.isPitLane ? 'pl' : hoveredRow.grid != null ? `P${hoveredRow.grid}` : '-'} · Pred {hoveredRow.predicted != null ? `P${hoveredRow.predicted}` : '-'} · Act{' '}
                      {formatRaceStatusLabel(hoveredRow.status, hoveredRow.actual)}
                    </span>
                  </div>
                )}
                <div className="eval-chart-scroll">
                  <svg
                    className="eval-chart-svg"
                    viewBox={`0 0 ${W} ${H}`}
                    role="img"
                    aria-label={`${formatDriverName(trackerSummary.abbr, 'full')} predicted vs actual finish trace`}
                    onMouseMove={handleTraceMove}
                    onMouseLeave={() => setTraceHoverIdx(null)}
                  >
                    {[1, 10, 22].map((p) => (
                      <g key={p}>
                        <line x1={padL} y1={yFor(p)} x2={W - padR} y2={yFor(p)} stroke="var(--svg-grid)" strokeWidth="1" />
                        <text x={padL - 5} y={yFor(p) + 4} textAnchor="end" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="13" style={{ fontVariantNumeric: 'tabular-nums' }}>
                          P{p}
                        </text>
                      </g>
                    ))}
                    {traceHoverIdx != null && (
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
                          transform: `translateX(${springTraceX ?? xFor(traceHoverIdx)}px)`,
                        }}
                      />
                    )}
                    {predPts.length > 1 && (
                      <polyline
                        key={`pred-${trackedDriver}`}
                        className={traceInView ? 'apex-line-draw' : undefined}
                        pathLength={1}
                        fill="none"
                        stroke="var(--ice)"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                        points={predPts.join(' ')}
                        opacity="0.85"
                      />
                    )}
                    {actSegments.map((seg, sIdx) =>
                      seg.length > 1 ? (
                        <polyline
                          key={`act-${trackedDriver}-${sIdx}`}
                          className={traceInView ? 'apex-line-draw' : undefined}
                          pathLength={1}
                          fill="none"
                          stroke="var(--green)"
                          strokeWidth="2"
                          points={seg.join(' ')}
                        />
                      ) : null,
                    )}
                    {trackerSummary.rows.map((r, i) => {
                      const cx = xFor(i);
                      const isSel = r.round.track_key === selectedTrackKey;
                      const isHov = traceHoverIdx === i;
                      const rd = r.round.round_num !== null ? String(r.round.round_num).padStart(2, '0') : String(i + 1).padStart(2, '0');
                      const statusTag = !r.classified
                        ? String(r.status || '').toUpperCase().includes('DNS')
                          ? 'DNS'
                          : 'DNF'
                        : r.actual !== null
                          ? `P${r.actual}`
                          : '-';
                      return (
                        <g
                          key={r.round.track_key}
                          className="mae-bar-group svg-focus-target"
                          tabIndex={0}
                          role="button"
                          aria-label={`R${rd} ${r.round.display_name}: Pred P${r.predicted ?? '-'}, Act ${statusTag}`}
                          onClick={() => onSelectTrack(r.round.track_key)}
                          onMouseEnter={() => setTraceHoverIdx(i)}
                          onFocus={() => setTraceHoverIdx(i)}
                          onBlur={() => setTraceHoverIdx(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectTrack(r.round.track_key);
                            }
                          }}
                        >
                          {r.grid != null && Number.isFinite(r.grid) && (
                            <polygon
                              points={`${cx},${yFor(r.grid) - 3.6} ${cx + 3.6},${yFor(r.grid)} ${cx},${yFor(r.grid) + 3.6} ${cx - 3.6},${yFor(r.grid)}`}
                              fill="var(--bg)"
                              stroke="var(--amber)"
                              strokeWidth="1.2"
                              opacity={isHov || isSel ? '1' : '0.78'}
                              pointerEvents="none"
                            />
                          )}
                          {r.classified && r.actual !== null ? (
                            <>
                              {isSel && (
                                <circle
                                  cx={cx}
                                  cy={yFor(r.actual)}
                                  r="5"
                                  fill="none"
                                  stroke="var(--ice)"
                                  strokeWidth="1.2"
                                  className="sf-pulse-ring"
                                />
                              )}
                              <circle cx={cx} cy={yFor(r.actual)} r="8" fill="transparent" />
                              <circle
                                cx={cx}
                                cy={yFor(r.actual)}
                                r={isHov ? 4.5 : isSel ? 4 : 2.5}
                                fill={isSel || isHov ? 'var(--text)' : 'var(--green)'}
                                stroke="var(--bg)"
                                strokeWidth="1"
                              />
                            </>
                          ) : !r.classified ? (
                            <g transform={`translate(${cx}, ${yFor(22) + 11})`}>
                              <circle cx={0} cy={0} r="8" fill="transparent" />
                              <line x1="-3.5" y1="-3.5" x2="3.5" y2="3.5" stroke="var(--red-text)" strokeWidth="1.8" />
                              <line x1="3.5" y1="-3.5" x2="-3.5" y2="3.5" stroke="var(--red-text)" strokeWidth="1.8" />
                            </g>
                          ) : null}
                          {isHov && r.predicted !== null && (
                            <circle
                              cx={cx}
                              cy={yFor(r.predicted)}
                              r="3.2"
                              fill="var(--ice)"
                              stroke="var(--bg)"
                              strokeWidth="1"
                              pointerEvents="none"
                            />
                          )}
                          {(n <= 14 || i % 2 === 0 || i === n - 1 || isSel || isHov) && (
                            <text
                              x={cx}
                              y={H - 5}
                              textAnchor="middle"
                              className={i !== 0 && i !== n - 1 && i !== Math.floor(n / 2) && i % 4 !== 0 && !isSel && !isHov ? 'svg-tick-minor' : undefined}
                              fill={isHov || isSel ? 'var(--ice)' : 'var(--svg-axis)'}
                              fontFamily="var(--font-mono)"
                              fontSize="13"
                              fontWeight={isHov || isSel ? '700' : '400'}
                              style={{ fontVariantNumeric: 'tabular-nums' }}
                            >
                              {rd}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>
            );
          })()}

          <div className="tracker-round-strip" role="group" aria-label={`${formatDriverName(trackerSummary.abbr, 'full')} round-by-round summary`}>
            {trackerSummary.rows.map((row) => {
              const rdLabel = row.round.round_num !== null ? String(row.round.round_num).padStart(2, '0') : '--';
              const isSel = row.round.track_key === selectedTrackKey;
              const actLabel = formatRaceStatusLabel(row.status, row.actual);
              const tone = !row.classified
                ? 'neg'
                : row.delta != null && row.delta > 0
                  ? 'pos'
                  : row.delta != null && row.delta < 0
                    ? 'neg'
                    : 'zero';
              return (
                <button
                  key={row.round.track_key}
                  type="button"
                  className={`tracker-round-chip ${tone}${isSel ? ' active' : ''}`}
                  aria-pressed={isSel}
                  title={`R${rdLabel} ${row.round.display_name}: Pred P${row.predicted ?? '-'} · Act ${actLabel}`}
                  onClick={() => onSelectTrack(row.round.track_key)}
                >
                  <span className="tracker-chip-rd">R{rdLabel}</span>
                  <span className="tracker-chip-act">{actLabel}</span>
                </button>
              );
            })}
          </div>

          {showRoundLog && (
          <div id="driver-round-log" className="pred-detail-collapse">
            <div>
              <div className="table-wrap">
            <table className="timing-table">
              <thead>
                <tr>
                  <th scope="col" className="num">Rd</th>
                  <th scope="col">Grand Prix</th>
                  <th scope="col" className="num">Grid</th>
                  <th scope="col" className="num">Pred</th>
                  <th scope="col" className="num">Exp</th>
                  <th scope="col" className="num">Act</th>
                  <th scope="col" className="num">Δ</th>
                  <th scope="col" className="num">Pts</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {trackerSummary.rows.map((row) => {
                  const deltaColor =
                    row.delta === null
                      ? 'var(--text-muted)'
                      : row.delta === 0
                        ? 'var(--text-secondary)'
                        : row.delta > 0
                          ? 'var(--green)'
                          : 'var(--red-text)';
                  const rdLabel = row.round.round_num !== null ? String(row.round.round_num).padStart(2, '0') : '--';
                  const actLabel = formatRaceStatusLabel(row.status, row.actual);
                  return (
                    <tr
                      key={row.round.track_key}
                      className="tracker-row"
                      onClick={() => onSelectTrack(row.round.track_key)}
                    >
                      <td className="num mono">R{rdLabel}</td>
                      <td style={{ fontWeight: 600 }}>
                        <button
                          type="button"
                          className="driver-link-btn"
                          aria-label={`Jump to Round ${rdLabel} ${row.round.display_name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTrack(row.round.track_key);
                          }}
                        >
                          {row.round.display_name}
                        </button>
                      </td>
                      <td className="num mono">{row.isPitLane ? 'pl' : row.grid != null ? `P${row.grid}` : '-'}</td>
                      <td className="num mono">{row.predicted != null ? `P${row.predicted}` : '-'}</td>
                      <td className="num mono">{row.expected?.toFixed(2) ?? '-'}</td>
                      <td
                        className="num mono"
                        style={{ fontWeight: 700, color: !row.classified ? 'var(--red-text)' : undefined }}
                      >
                        {actLabel}
                      </td>
                      <td className="num mono" style={{ color: deltaColor, fontWeight: 700 }}>
                        {row.delta !== null ? (row.delta > 0 ? `+${row.delta}` : row.delta) : '-'}
                      </td>
                      <td
                        className="num mono"
                        title={
                          row.sprintPoints && row.sprintPoints > 0
                            ? `GP ${row.points ?? 0} + Sprint ${row.sprintPoints}`
                            : undefined
                        }
                      >
                        {row.totalRoundPts != null ? (
                          <>
                            {row.totalRoundPts % 1 === 0 ? row.totalRoundPts.toFixed(0) : row.totalRoundPts.toFixed(1)}
                            {row.sprintPoints && row.sprintPoints > 0 ? (
                              <span style={{ color: 'var(--amber)', fontSize: 9.5, marginLeft: 2 }}>*</span>
                            ) : null}
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>{row.status || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
              </div>
            </div>
          </div>
          )}
        </div>
      </div>
    );
  }),
);
