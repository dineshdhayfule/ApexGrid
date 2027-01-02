import { useMemo } from 'react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { DriverName } from '../../shared/components/DriverName';
import {
  formatStatusFallback,
  isClassifiedStatus,
  resolveStartingGrid,
} from '../../shared/utils/format';
import {
  SPLIT_PANELS,
  compoundColor,
  compoundContrastColor,
  formatPosRange,
  parseAllPitLaps,
  parseStrategy,
  pct,
  posToPct,
  type SplitPanel,
} from './predictionHelpers';
import { StrategyPill } from './PredictionWidgets';
import type { DriverPredictionRow } from '../../shared/api/types';

interface PredictionSplitPanelsProps {
  splitPanel: SplitPanel;
  onSplitPanelChange: (panel: SplitPanel) => void;
  activeRows: DriverPredictionRow[];
  sortedRows: DriverPredictionRow[];
  selectedDriver: string | null;
  onSelectDriver: (abbr: string | null) => void;
  onPodiumClick: (abbr: string) => void;
  hasActualResults: boolean;
  maxField: number;
  estTotalLaps: number;
  dnfThreshold: number;
}

export function PredictionSplitPanels({
  splitPanel,
  onSplitPanelChange,
  activeRows,
  sortedRows,
  selectedDriver,
  onSelectDriver,
  onPodiumClick,
  hasActualResults,
  maxField,
  estTotalLaps,
  dnfThreshold,
}: PredictionSplitPanelsProps) {
  const focusedRow = useMemo(() => {
    if (activeRows.length === 0) return null;
    if (selectedDriver) {
      const hit = activeRows.find((r) => r.abbreviation === selectedDriver);
      if (hit) return hit;
    }
    return sortedRows[0] ?? activeRows[0] ?? null;
  }, [activeRows, selectedDriver, sortedRows]);

  const teammateRow = useMemo(() => {
    if (!focusedRow || activeRows.length === 0) return null;
    return (
      activeRows.find(
        (r) => r.team_name === focusedRow.team_name && r.abbreviation !== focusedRow.abbreviation,
      ) ?? null
    );
  }, [activeRows, focusedRow]);

  const pulseData = useMemo(() => {
    if (activeRows.length === 0) return null;
    const rows = activeRows;
    const winThreats = [...rows]
      .sort((a, b) => pct(b.win_probability) - pct(a.win_probability))
      .slice(0, 5);
    const movers = rows
      .map((r) => {
        const g = resolveStartingGrid(r);
        const p = r.predicted_position;
        const d = g != null && p != null ? g - p : null;
        return { row: r, delta: d };
      })
      .filter((x): x is { row: DriverPredictionRow; delta: number } => x.delta !== null && x.delta !== 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 6);
    const dnfWatch = [...rows]
      .sort((a, b) => pct(b.dnf_probability) - pct(a.dnf_probability))
      .slice(0, 5);
    return { winThreats, movers, dnfWatch };
  }, [activeRows]);

  const stintGroups = useMemo(() => {
    const groups: Array<{ stops: number; label: string; rows: DriverPredictionRow[] }> = [
      { stops: 1, label: '1-stop', rows: [] },
      { stops: 2, label: '2-stop', rows: [] },
      { stops: 3, label: '3+ stop', rows: [] },
    ];
    for (const r of sortedRows) {
      const s = r.optimal_stops;
      if (s === 1) groups[0].rows.push(r);
      else if (s === 2) groups[1].rows.push(r);
      else if (s != null && s >= 3) groups[2].rows.push(r);
    }
    return groups.filter((g) => g.rows.length > 0);
  }, [sortedRows]);

  const renderFlowPanel = () => (
    <div className="pred-lens-wrap">
      <div className="pred-lens-legend">
        <span><i className="pred-dot-grid" />Grid</span>
        <span><i className="pred-dot-pred" />Pred</span>
        {hasActualResults && <span><i className="pred-dot-act" />Actual</span>}
        <span className="pred-lens-legend-right">P1 → P{maxField}</span>
      </div>
      {sortedRows.length === 0 ? (
        <div className="pred-lens-empty">No drivers match the active filters.</div>
      ) : (
        sortedRows.map((row) => {
          const stripe = getTeamColor(row.team_name);
          const gridVal = resolveStartingGrid(row);
          const predPos = row.predicted_position;
          const actClassified =
            row.actual_status != null ? isClassifiedStatus(row.actual_status) : row.actual_position != null;
          const actVal = hasActualResults && actClassified ? row.actual_position : null;
          const gPct = gridVal != null ? posToPct(gridVal, maxField) : null;
          const pPct = predPos != null ? posToPct(predPos, maxField) : null;
          const aPct = actVal != null ? posToPct(actVal, maxField) : null;
          const delta = gridVal != null && predPos != null ? gridVal - predPos : null;
          const linkColor = delta == null || delta === 0 ? 'var(--border-hover)' : delta > 0 ? 'var(--green)' : 'var(--red)';
          const isSel = selectedDriver === row.abbreviation;
          return (
            <button
              key={`flow-${row.abbreviation}`}
              type="button"
              className={`pred-lens-row${isSel ? ' is-selected' : ''}`}
              onClick={() => onSelectDriver(isSel ? null : row.abbreviation)}
            >
              <span className="pred-lens-driver mono" title={formatDriverName(row.abbreviation, 'full')}>
                <span className="team-stripe" style={{ background: stripe, height: 11 }} />
                <strong>{row.abbreviation}</strong>
              </span>
              <span className="pred-flow-track" aria-hidden="true">
                {gPct != null && pPct != null && (
                  <span
                    className="pred-flow-line"
                    style={{
                      left: `${Math.min(gPct, pPct)}%`,
                      width: `${Math.max(1.5, Math.abs(pPct - gPct))}%`,
                      background: linkColor,
                    }}
                  />
                )}
                {gPct != null && <span className="pred-flow-node is-grid" style={{ left: `${gPct}%` }} />}
                {pPct != null && <span className="pred-flow-node is-pred" style={{ left: `${pPct}%` }} />}
                {aPct != null && <span className="pred-flow-node is-act" style={{ left: `${aPct}%` }} />}
              </span>
              <span className={`pred-lens-meta mono ${delta != null && delta > 0 ? 'is-pos' : delta != null && delta < 0 ? 'is-neg' : ''}`}>
                {delta != null ? (delta > 0 ? `+${delta}` : delta === 0 ? '0' : `${delta}`) : '-'}
              </span>
            </button>
          );
        })
      )}
    </div>
  );

  const renderOddsPanel = () => (
    <div className="pred-lens-wrap">
      <div className="pred-lens-legend">
        <span><i style={{ background: 'var(--ice)' }} />Win</span>
        <span><i style={{ background: 'var(--green)' }} />P2–3</span>
        <span><i style={{ background: 'var(--teammate-b)' }} />P4–5</span>
        <span><i style={{ background: 'var(--amber)' }} />Pts</span>
        <span><i style={{ background: 'var(--red)' }} />DNF</span>
      </div>
      {sortedRows.length === 0 ? (
        <div className="pred-lens-empty">No drivers match the active filters.</div>
      ) : (
        sortedRows.map((row) => {
          const stripe = getTeamColor(row.team_name);
          const win = pct(row.win_probability);
          const p23 = Math.max(0, pct(row.top3_probability) - win);
          const p45 = Math.max(0, pct(row.top5_probability) - pct(row.top3_probability));
          const p610 = Math.max(0, pct(row.points_probability) - pct(row.top5_probability));
          const dnf = pct(row.dnf_probability);
          const out = Math.max(0, 100 - (win + p23 + p45 + p610 + dnf));
          const isSel = selectedDriver === row.abbreviation;
          return (
            <button
              key={`odds-${row.abbreviation}`}
              type="button"
              className={`pred-lens-row${isSel ? ' is-selected' : ''}`}
              onClick={() => onSelectDriver(isSel ? null : row.abbreviation)}
            >
              <span className="pred-lens-driver mono" title={formatDriverName(row.abbreviation, 'full')}>
                <span className="team-stripe" style={{ background: stripe, height: 11 }} />
                <strong>{row.abbreviation}</strong>
              </span>
              <span className="pred-odds-bar" aria-hidden="true">
                {win > 0 && <span style={{ width: `${win}%`, background: 'var(--ice)' }} />}
                {p23 > 0 && <span style={{ width: `${p23}%`, background: 'var(--green)' }} />}
                {p45 > 0 && <span style={{ width: `${p45}%`, background: 'var(--teammate-b)' }} />}
                {p610 > 0 && <span style={{ width: `${p610}%`, background: 'var(--amber)' }} />}
                {out > 0 && <span style={{ width: `${out}%`, background: 'var(--border)' }} />}
                {dnf > 0 && <span style={{ width: `${dnf}%`, background: 'var(--red)' }} />}
              </span>
              <span className="pred-lens-meta mono">
                {pct(row.points_probability).toFixed(0)}%
              </span>
            </button>
          );
        })
      )}
    </div>
  );

  const renderFocusPanel = () => {
    if (!focusedRow) return <div className="pred-lens-empty">Select a driver to inspect.</div>;
    const stripe = getTeamColor(focusedRow.team_name);
    const metrics: Array<{ label: string; a: string; b: string; highlight?: boolean }> = [
      {
        label: 'Pred / Exp',
        a: `P${focusedRow.predicted_position ?? '-'} / ${focusedRow.expected_finish?.toFixed(2) ?? '-'}`,
        b: teammateRow ? `P${teammateRow.predicted_position ?? '-'} / ${teammateRow.expected_finish?.toFixed(2) ?? '-'}` : '-',
      },
      {
        label: 'Grid',
        a: focusedRow.is_pit_lane_start ? 'pl' : `P${resolveStartingGrid(focusedRow) ?? '-'}`,
        b: teammateRow ? (teammateRow.is_pit_lane_start ? 'pl' : `P${resolveStartingGrid(teammateRow) ?? '-'}`) : '-',
      },
      {
        label: 'Win%',
        a: `${pct(focusedRow.win_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.win_probability).toFixed(1)}%` : '-',
        highlight: true,
      },
      {
        label: 'Pod%',
        a: `${pct(focusedRow.top3_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.top3_probability).toFixed(1)}%` : '-',
      },
      {
        label: 'Pts%',
        a: `${pct(focusedRow.points_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.points_probability).toFixed(1)}%` : '-',
      },
      {
        label: 'DNF%',
        a: `${pct(focusedRow.dnf_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.dnf_probability).toFixed(1)}%` : '-',
      },
      {
        label: 'P10–P90',
        a: formatPosRange(focusedRow.p10, focusedRow.p90),
        b: teammateRow ? formatPosRange(teammateRow.p10, teammateRow.p90) : '-',
      },
      ...(hasActualResults
        ? [
            {
              label: 'Actual',
              a: focusedRow.actual_position != null ? `P${focusedRow.actual_position}` : formatStatusFallback(focusedRow.actual_status),
              b: teammateRow
                ? teammateRow.actual_position != null
                  ? `P${teammateRow.actual_position}`
                  : formatStatusFallback(teammateRow.actual_status)
                : '-',
            },
          ]
        : []),
    ];
    return (
      <div className="pred-focus-wrap">
        <div className="pred-focus-head">
          <div className="pred-focus-id">
            <span className="team-stripe" style={{ background: stripe, height: 26 }} />
            <div>
              <div className="pred-focus-name mono">
                <DriverName code={focusedRow.abbreviation} />
                {teammateRow ? <span className="pred-focus-vs">vs <DriverName code={teammateRow.abbreviation} /></span> : null}
              </div>
              <div className="pred-focus-team">{focusedRow.team_name}</div>
            </div>
          </div>
          <StrategyPill strategy={focusedRow.recommended_strategy} stops={focusedRow.optimal_stops} />
        </div>

        <div className="pred-focus-table mono">
          <div className="pred-focus-tr is-head">
            <span>Metric</span>
            <span title={formatDriverName(focusedRow.abbreviation, 'full')}>{focusedRow.abbreviation}</span>
            <span title={teammateRow ? formatDriverName(teammateRow.abbreviation, 'full') : undefined}>{teammateRow ? teammateRow.abbreviation : '-'}</span>
          </div>
          {metrics.map((m) => (
            <div key={m.label} className={`pred-focus-tr${m.highlight ? ' is-accent' : ''}`}>
              <span className="pred-focus-lbl">{m.label}</span>
              <strong>{m.a}</strong>
              <span className="pred-focus-mate">{m.b}</span>
            </div>
          ))}
        </div>

        {teammateRow && (
          <div className="pred-focus-strat-pair">
            <span className="pred-focus-lbl">Teammate Strategy</span>
            <StrategyPill strategy={teammateRow.recommended_strategy} stops={teammateRow.optimal_stops} />
          </div>
        )}
      </div>
    );
  };

  const renderStintsPanel = () => (
    <div className="pred-lens-wrap">
      <div className="pred-lens-legend">
        <span><i style={{ background: 'var(--red)' }} />S</span>
        <span><i style={{ background: 'var(--amber)' }} />M</span>
        <span><i style={{ background: 'var(--medal-silver)' }} />H</span>
        <span className="pred-lens-legend-right">Lap 1 → {estTotalLaps}</span>
      </div>
      {stintGroups.length === 0 ? (
        <div className="pred-lens-empty">No strategy stints exported for this round.</div>
      ) : (
        stintGroups.map((grp) => (
          <div key={grp.label} className="pred-stint-group">
            <div className="pred-stint-group-head mono">
              <span>{grp.label}</span>
              <span>{grp.rows.length} cars</span>
            </div>
            {grp.rows.map((row) => {
              const parsed = parseStrategy(row.recommended_strategy, row.optimal_stops);
              const isEstimatedComps = !parsed?.compounds.length;
              const comps = parsed?.compounds.length ? parsed.compounds : ['M', 'H'];
              const rawLaps = parseAllPitLaps(row.recommended_strategy);
              const stops = Math.max(1, comps.length - 1);
              const isEstimatedLaps = rawLaps.length !== stops;
              const bounds: number[] = [0];
              if (rawLaps.length === stops) {
                for (const lp of rawLaps) bounds.push(Math.min(estTotalLaps, Math.max(1, lp)));
              } else {
                for (let i = 1; i <= stops; i += 1) {
                  bounds.push(Math.round((estTotalLaps * i) / (stops + 1)));
                }
              }
              bounds.push(estTotalLaps);
              const isSel = selectedDriver === row.abbreviation;
              return (
                <button
                  key={`stint-${row.abbreviation}`}
                  type="button"
                  className={`pred-lens-row${isSel ? ' is-selected' : ''}`}
                  onClick={() => onSelectDriver(isSel ? null : row.abbreviation)}
                  title={
                    isEstimatedComps || isEstimatedLaps
                      ? `${row.recommended_strategy ?? 'No strategy'} (est. stint split)`
                      : row.recommended_strategy ?? undefined
                  }
                >
                  <span className="pred-lens-driver mono" title={formatDriverName(row.abbreviation, 'full')}>
                    <span className="team-stripe" style={{ background: getTeamColor(row.team_name), height: 11 }} />
                    <strong>{row.abbreviation}</strong>
                  </span>
                  <span className="pred-stint-bar" aria-hidden="true">
                    {comps.map((c, idx) => {
                      const start = bounds[idx] ?? 0;
                      const end = bounds[idx + 1] ?? estTotalLaps;
                      const width = Math.max(8, ((end - start) / estTotalLaps) * 100);
                      return (
                        <span
                          key={`${row.abbreviation}-${c}-${idx}`}
                          className="pred-stint-seg"
                          style={{
                            width: `${width}%`,
                            background: compoundColor(c),
                            color: compoundContrastColor(c),
                          }}
                        >
                          <span>{c}</span>
                        </span>
                      );
                    })}
                  </span>
                  <span className="pred-lens-meta mono">
                    {parsed?.lapLabel ?? '-'}
                  </span>
                </button>
              );
            })}
          </div>
        ))
      )}
    </div>
  );

  const renderPulsePanel = () => {
    if (!pulseData) return <div className="pred-lens-empty">No race summary available.</div>;
    const maxWin = Math.max(1, ...pulseData.winThreats.map((r) => pct(r.win_probability)));
    const maxDnf = Math.max(1, ...pulseData.dnfWatch.map((r) => pct(r.dnf_probability)));
    return (
      <div className="pred-pulse-wrap">
        <div className="pred-pulse-card">
          <div className="pred-pulse-title">Top Win Contenders</div>
          {pulseData.winThreats.map((r) => {
            const w = pct(r.win_probability);
            return (
              <button
                key={`pw-${r.abbreviation}`}
                type="button"
                className="pred-pulse-row mono"
                onClick={() => onPodiumClick(r.abbreviation)}
              >
                <span className="pred-pulse-abbr" title={formatDriverName(r.abbreviation, 'full')}>
                  <span className="team-stripe" style={{ background: getTeamColor(r.team_name), height: 10 }} />
                  {r.abbreviation}
                </span>
                <span className="pred-pulse-bar">
                  <span style={{ width: `${Math.max(3, (w / maxWin) * 100)}%`, background: 'var(--ice)' }} />
                </span>
                <strong>{w.toFixed(1)}%</strong>
              </button>
            );
          })}
        </div>

        <div className="pred-pulse-card">
          <div className="pred-pulse-title">Biggest Movers (Grid → Pred)</div>
          {pulseData.movers.length === 0 ? (
            <div className="pred-lens-empty" style={{ padding: 6 }}>No grid/pred shifts.</div>
          ) : (
            <div className="pred-movers-grid">
              {pulseData.movers.map(({ row: r, delta }) => (
                <button
                  key={`pm-${r.abbreviation}`}
                  type="button"
                  className="pred-mover-pill mono"
                  onClick={() => onPodiumClick(r.abbreviation)}
                >
                  <span className="team-stripe" style={{ background: getTeamColor(r.team_name), height: 10 }} />
                  <span title={formatDriverName(r.abbreviation, 'full')}>{r.abbreviation}</span>
                  <strong className={delta > 0 ? 'is-pos' : 'is-neg'}>
                    {delta > 0 ? `+${delta}` : delta}
                  </strong>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="pred-pulse-card">
          <div className="pred-pulse-title">Highest DNF Risk</div>
          {pulseData.dnfWatch.map((r) => {
            const d = pct(r.dnf_probability);
            return (
              <button
                key={`pd-${r.abbreviation}`}
                type="button"
                className="pred-pulse-row mono"
                onClick={() => onPodiumClick(r.abbreviation)}
              >
                <span className="pred-pulse-abbr" title={formatDriverName(r.abbreviation, 'full')}>
                  <span className="team-stripe" style={{ background: getTeamColor(r.team_name), height: 10 }} />
                  {r.abbreviation}
                </span>
                <span className="pred-pulse-bar">
                  <span style={{ width: `${Math.max(3, (d / maxDnf) * 100)}%`, background: 'var(--red)' }} />
                </span>
                <strong style={{ color: d >= dnfThreshold ? 'var(--red-text)' : undefined }}>{d.toFixed(1)}%</strong>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="pred-split-inspector">
      <div className="pred-split-tabs" role="tablist" aria-label="Split companion panel">
        {SPLIT_PANELS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={splitPanel === p.key}
            className={`pred-split-tab${splitPanel === p.key ? ' active' : ''}`}
            title={p.title}
            onClick={() => onSplitPanelChange(p.key)}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div key={splitPanel} className="apex-tab-enter">
        {splitPanel === 'flow' && renderFlowPanel()}
        {splitPanel === 'odds' && renderOddsPanel()}
        {splitPanel === 'focus' && renderFocusPanel()}
        {splitPanel === 'stints' && renderStintsPanel()}
        {splitPanel === 'pulse' && renderPulsePanel()}
      </div>
    </div>
  );
}
