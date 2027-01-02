import { useState } from 'react';
import { Flag } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
import type { SeasonStandingsAnalytics } from './standingsAnalytics';

interface PointsHeatmapProps {
  analytics: SeasonStandingsAnalytics;
  boardTab: 'wdc' | 'wcc' | 'sprint';
  isolatedKeys: Set<string>;
  onIsolateDriver: (abbr: string) => void;
}

export function PointsHeatmap({
  analytics,
  boardTab,
  isolatedKeys,
  onIsolateDriver,
}: PointsHeatmapProps) {
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmapHover, setHeatmapHover] = useState<{ row: string; col: number; tip: string } | null>(null);
  const { isPinnedRow } = usePinnedFavorites();

  return (
    <div className="panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="panel-title">
          <Flag size={13} color="var(--amber)" aria-hidden="true" />
          Season Points Heatmap ({analytics.heatmapRows.length} Drivers × {analytics.rounds.length} Rounds)
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="badge mono">S = Sprint · Red = DNF/DNS</span>
          <button
            type="button"
            className={`btn-markings ${showHeatmap ? 'active' : ''}`}
            aria-expanded={showHeatmap}
            aria-controls="standings-heatmap-collapse"
            onClick={() => setShowHeatmap((v) => !v)}
          >
            {showHeatmap ? 'Hide matrix' : 'Show matrix'}
          </button>
        </div>
      </div>
      {showHeatmap && (
        <div id="standings-heatmap-collapse" className="pred-detail-collapse">
          <div className="chart-tooltip-host">
            {heatmapHover && (
              <div className="chart-tooltip mono" role="tooltip" style={{ right: 12, top: 6, zIndex: 20 }}>
                <span>{heatmapHover.row} · R{String(analytics.rounds[heatmapHover.col]?.round_num ?? heatmapHover.col + 1).padStart(2, '0')}</span>
                <span className="chart-tooltip-sub">{heatmapHover.tip}</span>
              </div>
            )}
            <div className="table-wrap standings-heatmap-wrap">
              <table
                className="standings-heatmap-table mono"
                onMouseLeave={() => setHeatmapHover(null)}
              >
                <thead>
                  <tr>
                    <th scope="col" className="sticky-col">Driver</th>
                    {analytics.rounds.map((r, i) => {
                      const rd = r.round_num ?? i + 1;
                      const isSprint = analytics.sprintRoundSet.has(rd);
                      return (
                        <th
                          key={r.track_key}
                          scope="col"
                          className={heatmapHover?.col === i ? 'heatmap-col-hover' : undefined}
                          title={`${r.display_name}${isSprint ? ' (Sprint)' : ''}`}
                        >
                          R{String(rd).padStart(2, '0')}
                          {isSprint && <span className="heatmap-sprint-tag">S</span>}
                        </th>
                      );
                    })}
                    <th scope="col" className="num">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.heatmapRows.map((row) => {
                    const hasSwap = row.teams.length > 1;
                    const isRowIsolated = boardTab === 'wdc' && isolatedKeys.has(row.abbr);
                    const isRowPinned = isPinnedRow(row.abbr, row.team);
                    const isRowHovered = heatmapHover?.row === row.abbr;
                    const rowCls = [
                      isRowIsolated ? 'heatmap-row-active' : '',
                      isRowPinned ? 'heatmap-row-pinned' : '',
                      isRowHovered ? 'heatmap-row-hover' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <tr key={row.abbr} className={rowCls || undefined}>
                        <td className="sticky-col">
                          <button
                            type="button"
                            className={`heatmap-driver-btn mono ${isRowIsolated ? 'active' : ''}`}
                            aria-pressed={isRowIsolated}
                            title={`Isolate ${formatDriverName(row.abbr, 'full')} in Title Race chart`}
                            onClick={() => onIsolateDriver(row.abbr)}
                          >
                            <span className="team-stripe" style={{ background: getTeamColor(row.team), height: 11 }} />
                            <strong>{row.abbr}</strong>
                            {hasSwap && (
                              <>
                                <span
                                  className="heatmap-swap-badge"
                                  title={`Team swap: ${row.teams.join(' → ')}`}
                                >
                                  SWAP
                                </span>
                                <span
                                  className="heatmap-swap-dot"
                                  title={`Team swap: ${row.teams.join(' → ')}`}
                                  aria-label={`Team swap: ${row.teams.join(' → ')}`}
                                />
                              </>
                            )}
                          </button>
                        </td>
                        {analytics.rounds.map((r, rIdx) => {
                          const cell = row.cells[rIdx];
                          if (!cell) {
                            const emptyTip = `${formatDriverName(row.abbr, 'full')} did not enter R${r.round_num ?? rIdx + 1}`;
                            return (
                              <td
                                key={r.track_key}
                                role="button"
                                tabIndex={0}
                                className={`heatmap-cell heatmap-empty${heatmapHover?.row === row.abbr && heatmapHover?.col === rIdx ? ' heatmap-cell-hover' : ''}`}
                                aria-label={emptyTip}
                                onMouseEnter={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip })}
                                onFocus={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip })}
                                onClick={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip });
                                  }
                                }}
                              >
                                -
                              </td>
                            );
                          }
                          let cls = 'heatmap-zero';
                          let label = '0';
                          if (cell.isDns) {
                            cls = 'heatmap-dnf';
                            label = 'DNS';
                          } else if (!cell.classified) {
                            cls = 'heatmap-dnf';
                            label = cell.sprintPts > 0 ? `${cell.sprintPts.toFixed(0)}*` : 'DNF';
                          } else if (cell.totalPts >= 25) {
                            cls = 'heatmap-win';
                            label = cell.totalPts.toFixed(0);
                          } else if (cell.totalPts >= 10) {
                            cls = 'heatmap-high';
                            label = cell.totalPts.toFixed(0);
                          } else if (cell.totalPts >= 1) {
                            cls = 'heatmap-mid';
                            label = cell.totalPts.toFixed(0);
                          }
                          const tip = `${cell.team} · GP ${cell.gpPts.toFixed(0)}${cell.sprintPts > 0 ? ` + Spr ${cell.sprintPts.toFixed(0)}` : ''} · ${cell.status ?? '-'}`;
                          return (
                            <td
                              key={r.track_key}
                              role="button"
                              tabIndex={0}
                              className={`heatmap-cell ${cls}${heatmapHover?.row === row.abbr && heatmapHover?.col === rIdx ? ' heatmap-cell-hover' : ''}`}
                              aria-label={`${row.abbr} R${r.round_num ?? rIdx + 1} ${tip}`}
                              onMouseEnter={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip })}
                              onFocus={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip })}
                              onClick={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setHeatmapHover({ row: row.abbr, col: rIdx, tip });
                                }
                              }}
                            >
                              {label}
                            </td>
                          );
                        })}
                        <td className="num" style={{ fontWeight: 700, color: 'var(--ice)', paddingLeft: 8 }}>
                          {row.points.toFixed(0)}
                        </td>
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
  );
}
