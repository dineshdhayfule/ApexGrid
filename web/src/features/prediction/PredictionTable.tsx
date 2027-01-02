import { Fragment } from 'react';
import { Pin } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { DriverName } from '../../shared/components/DriverName';
import {
  formatStatusFallback,
  getPodiumColorVar,
  isClassifiedStatus,
  isDnsStatus,
  resolveStartingGrid,
} from '../../shared/utils/format';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
import { DistributionWhisker, StrategyPill } from './PredictionWidgets';
import {
  formatPosRange,
  getActErrorInfo,
  pct,
  type SortKey,
} from './predictionHelpers';
import type { DriverPredictionRow } from '../../shared/api/types';
import type { WhatIfDelta } from './whatIfSim';

interface PredictionTableProps {
  sortedRows: DriverPredictionRow[];
  tableColCount: number;
  hasActualResults: boolean;
  maxField: number;
  dnfThreshold: number;
  selectedDriver: string | null;
  hoveredDriver: string | null;
  onSelectDriver: (abbr: string | null) => void;
  onHoverDriver: (abbr: string | null) => void;
  sortAttr: (key: SortKey) => 'ascending' | 'descending' | 'none';
  onToggleSort: (key: SortKey) => void;
  hasMountedRows: boolean;
  changedDeltas: Set<string>;
  changedStageRows: Set<string>;
  prevStageRows: Map<string, number>;
  showStageDelta: boolean;
  whatIfDeltas?: Record<string, WhatIfDelta> | null;
}

export function PredictionTable({
  sortedRows,
  tableColCount,
  hasActualResults,
  maxField,
  dnfThreshold,
  selectedDriver,
  hoveredDriver,
  onSelectDriver,
  onHoverDriver,
  sortAttr,
  onToggleSort,
  hasMountedRows,
  changedDeltas,
  changedStageRows,
  prevStageRows,
  showStageDelta,
  whatIfDeltas,
}: PredictionTableProps) {
  const { isDriverPinned, isPinnedRow, togglePinDriver } = usePinnedFavorites();

  return (
    <div className="table-wrap">
      <table className="timing-table pred-timing-table">
        <thead>
          <tr>
            <th scope="col" className="num" aria-sort={sortAttr('predicted_position')}>
              <button type="button" className="sort-btn" onClick={() => onToggleSort('predicted_position')}>
                Pred
              </button>
            </th>
            <th scope="col" aria-sort={sortAttr('abbreviation')}>
              <button type="button" className="sort-btn" onClick={() => onToggleSort('abbreviation')}>
                Driver
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('actual_starting_grid')}>
              <button type="button" className="sort-btn" onClick={() => onToggleSort('actual_starting_grid')}>
                Grid
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('delta')} title="Positions gained vs starting grid (Grid − Pred)">
              <button type="button" className="sort-btn" onClick={() => onToggleSort('delta')}>
                Δ
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('expected_finish')}>
              <button type="button" className="sort-btn" onClick={() => onToggleSort('expected_finish')}>
                Exp
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('p10_p90_spread')} title="P10–P90 Monte Carlo band (sorted by width)">
              <button type="button" className="sort-btn" onClick={() => onToggleSort('p10_p90_spread')}>
                P10–P90
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('win_probability')}>
              <button type="button" className="sort-btn" onClick={() => onToggleSort('win_probability')}>
                Win%
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('top3_probability')} title="Podium finish probability (P1–P3)">
              <button type="button" className="sort-btn" onClick={() => onToggleSort('top3_probability')}>
                Pod%
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('points_probability')} title="Top-10 points finish probability">
              <button type="button" className="sort-btn" onClick={() => onToggleSort('points_probability')}>
                Pts%
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('dnf_probability')}>
              <button type="button" className="sort-btn" onClick={() => onToggleSort('dnf_probability')}>
                DNF%
              </button>
            </th>
            <th scope="col" aria-sort={sortAttr('recommended_strategy')}>
              <button type="button" className="sort-btn" onClick={() => onToggleSort('recommended_strategy')}>
                Strategy
              </button>
            </th>
            {hasActualResults && (
              <th scope="col" className="num" aria-sort={sortAttr('actual_position')} title="Official post-race classification (click to sort)">
                <button type="button" className="sort-btn" onClick={() => onToggleSort('actual_position')}>
                  Act
                </button>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sortedRows.length === 0 ? (
            <tr>
              <td colSpan={tableColCount} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                No drivers match the active filters.
              </td>
            </tr>
          ) : (
            sortedRows.map((row, idx) => {
              const stripe = getTeamColor(row.team_name);
              const gridVal = resolveStartingGrid(row);
              const predPos = row.predicted_position;
              const delta = gridVal != null && predPos != null ? gridVal - predPos : null;
              const deltaCls = delta === null || delta === 0 ? 'zero' : delta > 0 ? 'pos' : 'neg';
              const podiumCls =
                predPos === 1 ? 'podium-p1' : predPos === 2 ? 'podium-p2' : predPos === 3 ? 'podium-p3' : '';
              const actClassified =
                row.actual_status != null ? isClassifiedStatus(row.actual_status) : row.actual_position != null;
              const actLabel =
                row.actual_position == null && !row.actual_status
                  ? '-'
                  : !actClassified
                    ? isDnsStatus(row.actual_status)
                      ? 'DNS'
                      : 'DNF'
                    : row.actual_position != null
                      ? `P${row.actual_position}`
                      : '-';
              const actErr = getActErrorInfo(predPos, row.actual_position, actClassified);
              const isSelected = selectedDriver === row.abbreviation;
              const isHovered = hoveredDriver === row.abbreviation;
              const med = row.median_finish ?? row.p50 ?? row.expected_finish;
              const detailRowId = `pred-detail-${row.abbreviation}`;
              const spreadVal =
                row.p10 != null && row.p90 != null ? (Math.abs(row.p90 - row.p10) / 2).toFixed(1) : null;
              const winVal = pct(row.win_probability);
              const podVal = pct(row.top3_probability);
              const ptsVal = pct(row.points_probability);
              const dnfVal = pct(row.dnf_probability);
              const prevPos = prevStageRows.get(row.abbreviation);
              const stageShift =
                showStageDelta && prevPos != null && predPos != null ? prevPos - predPos : null;

              return (
                <Fragment key={row.abbreviation}>
                  <tr
                    id={`pred-row-${row.abbreviation}`}
                    tabIndex={0}
                    aria-expanded={isSelected}
                    aria-controls={detailRowId}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectDriver(isSelected ? null : row.abbreviation);
                      }
                    }}
                    className={`${podiumCls} pred-row-clickable${!hasMountedRows ? ' pred-row-stagger' : ''}${changedStageRows.has(row.abbreviation) ? ' apex-delta-flash' : ''}${isSelected ? ' pred-row-selected' : ''}${isHovered ? ' pred-row-hovered' : ''}${isPinnedRow(row.abbreviation, row.team_name) ? ' pinned-row' : ''}`}
                    style={!hasMountedRows ? { animationDelay: `${Math.min(idx, 10) * 28}ms` } : undefined}
                    onClick={() => onSelectDriver(isSelected ? null : row.abbreviation)}
                    onMouseEnter={() => onHoverDriver(row.abbreviation)}
                    onMouseLeave={() => {
                      if (hoveredDriver === row.abbreviation) onHoverDriver(null);
                    }}
                  >
                    <td
                      className="num mono"
                      style={{
                        fontWeight: 700,
                        color: predPos != null && predPos <= 3 ? getPodiumColorVar(predPos) : 'var(--text)',
                      }}
                    >
                      <span className="pred-pos-cell">
                        {predPos != null ? `P${predPos}` : '-'}
                        {whatIfDeltas?.[row.abbreviation] && whatIfDeltas[row.abbreviation].posDelta !== 0 && (
                          <span className={`whatif-delta-pill ${whatIfDeltas[row.abbreviation].posDelta > 0 ? 'up' : 'down'}`}>
                            {whatIfDeltas[row.abbreviation].posDelta > 0
                              ? `+${whatIfDeltas[row.abbreviation].posDelta}`
                              : whatIfDeltas[row.abbreviation].posDelta}
                          </span>
                        )}
                        {!whatIfDeltas && stageShift !== null && stageShift !== 0 && (
                          <span className={`pred-stage-shift ${stageShift > 0 ? 'up' : 'down'}`}>
                            {stageShift > 0 ? `▲${stageShift}` : `▼${Math.abs(stageShift)}`}
                          </span>
                        )}
                      </span>
                    </td>
                    <td>
                      <div className="driver-cell" style={{ gap: 4 }}>
                        <button
                          type="button"
                          className={`pin-btn ${isDriverPinned(row.abbreviation) ? 'active' : ''}`}
                          aria-pressed={isDriverPinned(row.abbreviation)}
                          aria-label={isDriverPinned(row.abbreviation) ? `Unpin ${formatDriverName(row.abbreviation, 'full')}` : `Pin ${formatDriverName(row.abbreviation, 'full')} (max 2)`}
                          title={isDriverPinned(row.abbreviation) ? `Unpin ${formatDriverName(row.abbreviation, 'full')}` : `Pin ${formatDriverName(row.abbreviation, 'full')} (up to 2)`}
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePinDriver(row.abbreviation);
                          }}
                        >
                          <Pin size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="driver-link-btn driver-expand-btn"
                          aria-expanded={isSelected}
                          aria-controls={detailRowId}
                          aria-label={`Toggle details for ${formatDriverName(row.abbreviation, 'full')}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDriver(isSelected ? null : row.abbreviation);
                          }}
                        >
                          <span className="team-stripe" style={{ background: stripe, height: 15 }} />
                          <span className="driver-inline-cell">
                            <span className="driver-abbr"><DriverName code={row.abbreviation} /></span>
                            <span className="driver-team-inline" title={row.team_name}>
                              {row.team_name}
                            </span>
                          </span>
                        </button>
                      </div>
                    </td>
                    <td className="num mono" style={{ color: 'var(--text-secondary)' }}>
                      {row.is_pit_lane_start ? 'pl' : gridVal != null ? `P${gridVal}` : '-'}
                    </td>
                    <td className="num mono">
                      <span
                        className={`delta-pill ${deltaCls}${changedDeltas.has(row.abbreviation) ? ' apex-delta-flash' : ''}`}
                        title={delta !== null ? `Grid − Pred = ${delta > 0 ? `+${delta}` : delta}` : 'Grid delta unavailable'}
                      >
                        {delta !== null ? (delta > 0 ? `+${delta}` : delta) : '-'}
                      </span>
                    </td>
                    <td className="num mono" style={{ color: 'var(--text)', fontWeight: 600 }}>
                      {row.expected_finish?.toFixed(2) ?? '-'}
                    </td>
                    <td className="num mono" style={{ color: 'var(--ice)', whiteSpace: 'nowrap' }}>
                      <div className="pred-range-cell">
                        <span className="pred-range-label">
                          {formatPosRange(row.p10, row.p90)}
                          {spreadVal != null && <span className="pred-spread-num">±{spreadVal}</span>}
                        </span>
                        <DistributionWhisker row={row} maxField={maxField} hasActualResults={hasActualResults} />
                      </div>
                    </td>
                    <td className={`num mono${winVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span style={{ color: winVal >= 10 ? 'var(--ice)' : undefined }}>
                          {winVal.toFixed(1)}%
                          {whatIfDeltas?.[row.abbreviation] && Math.abs(whatIfDeltas[row.abbreviation].winDelta) >= 0.5 && (
                            <span className={`whatif-delta-pill ${whatIfDeltas[row.abbreviation].winDelta > 0 ? 'up' : 'down'}`}>
                              {whatIfDeltas[row.abbreviation].winDelta > 0
                                ? `+${whatIfDeltas[row.abbreviation].winDelta.toFixed(1)}`
                                : whatIfDeltas[row.abbreviation].winDelta.toFixed(1)}
                            </span>
                          )}
                        </span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, winVal / 100))})`, background: 'var(--ice)' }} />
                        </div>
                      </div>
                    </td>
                    <td className={`num mono${podVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span>{podVal.toFixed(1)}%</span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, podVal / 100))})`, background: 'var(--green)' }} />
                        </div>
                      </div>
                    </td>
                    <td className={`num mono${ptsVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span style={{ color: ptsVal >= 50 ? 'var(--amber)' : undefined }}>
                          {ptsVal.toFixed(1)}%
                        </span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, ptsVal / 100))})`, background: 'var(--amber)' }} />
                        </div>
                      </div>
                    </td>
                    <td className={`num mono${dnfVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span style={{ color: dnfVal >= dnfThreshold ? 'var(--red-text)' : undefined }}>
                          {dnfVal.toFixed(1)}%
                        </span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, dnfVal / 100))})`, background: 'var(--red)' }} />
                        </div>
                      </div>
                    </td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                      <StrategyPill strategy={row.recommended_strategy} stops={row.optimal_stops} />
                    </td>
                    {hasActualResults && (
                      <td
                        className="num mono"
                        style={{
                          fontWeight: 700,
                          color:
                            !actClassified && actLabel !== '-'
                              ? 'var(--red-text)'
                              : row.actual_position != null && row.actual_position <= 3
                                ? getPodiumColorVar(row.actual_position)
                                : 'var(--text)',
                        }}
                        title={row.actual_status ? formatStatusFallback(row.actual_status) : undefined}
                      >
                        <span className="pred-act-cell">
                          <span>{actLabel}</span>
                          {actErr && (
                            <span className={`pred-act-delta ${actErr.cls}`} title={`Pred P${predPos} → Act P${row.actual_position}`}>
                              {actErr.label}
                            </span>
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                  {isSelected && (
                    <tr id={detailRowId} key={`${row.abbreviation}-detail`} className="pred-detail-row">
                      <td colSpan={tableColCount}>
                        <div className="pred-detail-collapse">
                          <div>
                            <div className="pred-telemetry-card">
                              <div className="pred-tel-col">
                                <div className="pred-tel-heading">
                                  <span className="team-stripe" style={{ background: stripe, height: 11 }} />
                                  <span><DriverName code={row.abbreviation} /> Finish Distribution</span>
                                </div>
                                <DistributionWhisker row={row} maxField={maxField} hasActualResults={hasActualResults} tall />
                                <div className="pred-tel-kv">
                                  <span>P5–P95 <strong>{formatPosRange(row.p5, row.p95)}</strong></span>
                                  <span>P10–P90 <strong style={{ color: 'var(--ice)' }}>{formatPosRange(row.p10, row.p90)}</strong></span>
                                  {row.p25 != null && row.p75 != null && (
                                    <span>IQR <strong>{formatPosRange(row.p25, row.p75)}</strong></span>
                                  )}
                                  <span>Med <strong>{med != null ? `P${med.toFixed(1)}` : '-'}</strong></span>
                                  <span>Exp <strong>{row.expected_finish != null ? `P${row.expected_finish.toFixed(2)}` : '-'}</strong></span>
                                </div>
                              </div>

                              <div className="pred-tel-col">
                                <div className="pred-tel-heading">Key Probabilities</div>
                                <div className="pred-tel-probs">
                                  {[
                                    { label: 'Win', value: winVal, color: 'var(--ice)' },
                                    { label: 'Top-3', value: podVal, color: 'var(--green)' },
                                    { label: 'Top-5', value: pct(row.top5_probability), color: 'var(--ice)' },
                                    { label: 'Points', value: ptsVal, color: 'var(--amber)' },
                                    { label: 'DNF', value: dnfVal, color: 'var(--red)' },
                                  ].map((item) => (
                                    <div key={item.label} className="pred-tel-prob-row">
                                      <span>{item.label}</span>
                                      <div className="bar-track bar-track-slim" style={{ flex: 1 }}>
                                        <div className="bar-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, item.value / 100))})`, background: item.color }} />
                                      </div>
                                      <strong>{item.value.toFixed(1)}%</strong>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div className="pred-tel-col">
                                <div className="pred-tel-heading">Strategy &amp; Status</div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  <StrategyPill strategy={row.recommended_strategy} stops={row.optimal_stops} />
                                  <div className="pred-tel-kv">
                                    <span>Stops <strong>{row.optimal_stops ?? '-'}</strong></span>
                                    {row.strategy_delta_sec != null && (
                                      <span>
                                        Strat Δ{' '}
                                        <strong>
                                          {row.strategy_delta_sec >= 0
                                            ? `+${row.strategy_delta_sec.toFixed(2)}s`
                                            : `${row.strategy_delta_sec.toFixed(2)}s`}
                                        </strong>
                                      </span>
                                    )}
                                    {row.expected_points != null && (
                                      <span>Exp Pts <strong style={{ color: 'var(--ice)' }}>{row.expected_points.toFixed(2)}</strong></span>
                                    )}
                                    {row.grid_penalty != null && row.grid_penalty !== 0 && (
                                      <span style={{ color: row.grid_penalty > 0 ? 'var(--amber)' : 'var(--green)' }}>
                                        Grid {row.grid_penalty > 0 ? `−${row.grid_penalty}` : `+${Math.abs(row.grid_penalty)}`}
                                      </span>
                                    )}
                                    {hasActualResults && (
                                      <span>
                                        Act{' '}
                                        <strong style={{ color: !actClassified && actLabel !== '-' ? 'var(--red-text)' : 'var(--green)' }}>
                                          {actLabel}
                                        </strong>{' '}
                                        ({formatStatusFallback(row.actual_status)})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
