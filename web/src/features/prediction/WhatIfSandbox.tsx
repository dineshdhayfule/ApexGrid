import { memo, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, RotateCw, SlidersHorizontal, Zap } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { DriverName } from '../../shared/components/DriverName';
import { normalizePct } from '../../shared/utils/format';
import {
  buildWhatIfPreset,
  resolveNormalizedGrid,
  type WhatIfDriverOverride,
  type WhatIfPreset,
  type WhatIfScenario,
  type WhatIfScChaos,
  type WhatIfWeather,
} from './whatIfSim';
import type { DriverPredictionRow } from '../../shared/api/types';

interface WhatIfSandboxProps {
  rows: DriverPredictionRow[];
  scenario: WhatIfScenario;
  hasOverrides: boolean;
  nSimulations: number;
  onChangeScenario: (next: WhatIfScenario) => void;
  onReset: () => void;
}

export const WhatIfSandbox = memo(function WhatIfSandbox({
  rows,
  scenario,
  hasOverrides,
  nSimulations,
  onChangeScenario,
  onReset,
}: WhatIfSandboxProps) {
  const [gridDrafts, setGridDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setGridDrafts({});
  }, [rows, scenario.driverOverrides]);

  const commitGridDraft = (abbr: string) => {
    const raw = gridDrafts[abbr];
    if (raw === undefined) return;
    setGridDrafts((prev) => {
      const next = { ...prev };
      delete next[abbr];
      return next;
    });
    const val = Number(raw);
    if (Number.isFinite(val) && val >= 1 && val <= rows.length) {
      updateDriver(abbr, { gridPos: Math.round(val), pitLane: false });
    }
  };

  const gridMap = useMemo(
    () => resolveNormalizedGrid(rows, scenario.driverOverrides),
    [rows, scenario.driverOverrides],
  );

  const orderedDrivers = useMemo(
    () =>
      [...rows].sort(
        (a, b) => (gridMap[a.abbreviation] ?? 99) - (gridMap[b.abbreviation] ?? 99),
      ),
    [rows, gridMap],
  );

  const updateDriver = (abbr: string, patch: Partial<WhatIfDriverOverride>) => {
    const prev = scenario.driverOverrides[abbr] ?? {};
    const merged: WhatIfDriverOverride = { ...prev, ...patch };
    if (
      merged.gridPos == null &&
      !merged.pitLane &&
      !merged.dns &&
      merged.dnfPct == null
    ) {
      const nextOverrides = { ...scenario.driverOverrides };
      delete nextOverrides[abbr];
      onChangeScenario({ ...scenario, driverOverrides: nextOverrides });
      return;
    }
    onChangeScenario({
      ...scenario,
      driverOverrides: {
        ...scenario.driverOverrides,
        [abbr]: merged,
      },
    });
  };

  const moveDriverGrid = (abbr: string, delta: -1 | 1) => {
    const idx = orderedDrivers.findIndex((r) => r.abbreviation === abbr);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= orderedDrivers.length) return;
    const neighbor = orderedDrivers[swapIdx];
    const currGrid = gridMap[abbr] ?? idx + 1;
    const nextGrid = gridMap[neighbor.abbreviation] ?? swapIdx + 1;
    onChangeScenario({
      ...scenario,
      driverOverrides: {
        ...scenario.driverOverrides,
        [abbr]: { ...(scenario.driverOverrides[abbr] ?? {}), gridPos: nextGrid, pitLane: false },
        [neighbor.abbreviation]: {
          ...(scenario.driverOverrides[neighbor.abbreviation] ?? {}),
          gridPos: currGrid,
          pitLane: false,
        },
      },
    });
  };

  const applyPreset = (preset: WhatIfPreset) => {
    onChangeScenario(buildWhatIfPreset(preset, rows));
  };

  return (
    <section className="whatif-sandbox" aria-label="What-If Race Simulator Sandbox">
      {hasOverrides && (
        <div className="whatif-active-banner" role="status">
          <span className="whatif-banner-copy">
            <Zap size={12} aria-hidden="true" />
            What-if sandbox active · Client-side estimate ({nSimulations.toLocaleString()} draws)
          </span>
          <button type="button" className="btn-markings active" onClick={onReset}>
            <RotateCw size={10} aria-hidden="true" />
            Reset
          </button>
        </div>
      )}

      <div className="whatif-controls-row">
        <div className="whatif-control-group">
          <span className="whatif-label">Track Conditions</span>
          <div className="seg-control" role="group" aria-label="Track weather condition">
            {(['dry', 'mixed', 'wet'] as WhatIfWeather[]).map((w) => (
              <button
                key={w}
                type="button"
                className={`seg-btn${scenario.weather === w ? ' active' : ''}`}
                aria-pressed={scenario.weather === w}
                onClick={() => onChangeScenario({ ...scenario, weather: w })}
              >
                {w.charAt(0).toUpperCase() + w.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="whatif-control-group">
          <span className="whatif-label">SC Chaos</span>
          <div className="seg-control" role="group" aria-label="Safety car chaos level">
            {(['low', 'normal', 'high'] as WhatIfScChaos[]).map((sc) => (
              <button
                key={sc}
                type="button"
                className={`seg-btn${scenario.scChaos === sc ? ' active' : ''}`}
                aria-pressed={scenario.scChaos === sc}
                onClick={() => onChangeScenario({ ...scenario, scChaos: sc })}
              >
                {sc.charAt(0).toUpperCase() + sc.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="whatif-control-group">
          <span className="whatif-label">Scenarios</span>
          <div className="whatif-preset-chips">
            <button type="button" className="pred-chip-btn" onClick={() => applyPreset('rain_chaos')}>
              Rain Chaos
            </button>
            <button type="button" className="pred-chip-btn" onClick={() => applyPreset('pole_dnf')}>
              Pole DNF
            </button>
            <button type="button" className="pred-chip-btn" onClick={() => applyPreset('reverse_top6')}>
              Reverse Top-6
            </button>
            {hasOverrides && (
              <button type="button" className="pred-chip-btn is-team" onClick={onReset}>
                Reset All
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="whatif-grid-section">
        <div className="whatif-grid-head">
          <span className="whatif-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <SlidersHorizontal size={11} aria-hidden="true" />
            Grid Order, Pit-Lane, DNS &amp; DNF% Overrides
          </span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Use ↑ / ↓ or enter grid slot · Updates live
          </span>
        </div>

        <div className="whatif-driver-list">
          {orderedDrivers.map((drv, idx) => {
            const ov = scenario.driverOverrides[drv.abbreviation];
            const gPos = gridMap[drv.abbreviation] ?? idx + 1;
            const baseDnf = Math.round(normalizePct(drv.dnf_probability) ?? 0);
            const effDnf = ov?.dnfPct ?? baseDnf;
            const isModified = Boolean(
              ov && (ov.gridPos != null || ov.pitLane || ov.dns || ov.dnfPct != null),
            );
            return (
              <div
                key={drv.abbreviation}
                className={`whatif-driver-row${isModified ? ' is-modified' : ''}${ov?.dns ? ' is-dns' : ''}`}
              >
                <div className="whatif-drv-id">
                  <span className="team-stripe" style={{ background: getTeamColor(drv.team_name), height: 14 }} />
                  <span className="driver-abbr"><DriverName code={drv.abbreviation} /></span>
                </div>

                <div className="whatif-grid-ctrl">
                  <button
                    type="button"
                    className="whatif-step-btn"
                    disabled={idx === 0 || Boolean(ov?.pitLane) || Boolean(ov?.dns)}
                    aria-label={`Move ${formatDriverName(drv.abbreviation, 'full')} up on starting grid`}
                    onClick={() => moveDriverGrid(drv.abbreviation, -1)}
                  >
                    <ArrowUp size={11} aria-hidden="true" />
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={rows.length}
                    value={gridDrafts[drv.abbreviation] ?? String(gPos)}
                    disabled={Boolean(ov?.pitLane) || Boolean(ov?.dns)}
                    aria-label={`Starting grid position for ${formatDriverName(drv.abbreviation, 'full')}`}
                    className="whatif-grid-input mono"
                    onChange={(e) => {
                      const raw = e.target.value;
                      setGridDrafts((prev) => ({ ...prev, [drv.abbreviation]: raw }));
                    }}
                    onBlur={() => commitGridDraft(drv.abbreviation)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitGridDraft(drv.abbreviation);
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        setGridDrafts((prev) => {
                          const next = { ...prev };
                          delete next[drv.abbreviation];
                          return next;
                        });
                        e.currentTarget.blur();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="whatif-step-btn"
                    disabled={idx === orderedDrivers.length - 1 || Boolean(ov?.pitLane) || Boolean(ov?.dns)}
                    aria-label={`Move ${formatDriverName(drv.abbreviation, 'full')} down on starting grid`}
                    onClick={() => moveDriverGrid(drv.abbreviation, 1)}
                  >
                    <ArrowDown size={11} aria-hidden="true" />
                  </button>
                </div>

                <div className="whatif-toggles">
                  <button
                    type="button"
                    className={`whatif-pill-btn${ov?.pitLane ? ' active' : ''}`}
                    disabled={Boolean(ov?.dns)}
                    aria-pressed={Boolean(ov?.pitLane)}
                    onClick={() => updateDriver(drv.abbreviation, { pitLane: !ov?.pitLane })}
                  >
                    PIT
                  </button>
                  <button
                    type="button"
                    className={`whatif-pill-btn is-danger${ov?.dns ? ' active' : ''}`}
                    aria-pressed={Boolean(ov?.dns)}
                    onClick={() =>
                      updateDriver(
                        drv.abbreviation,
                        !ov?.dns ? { dns: true, pitLane: false } : { dns: false },
                      )
                    }
                  >
                    DNS
                  </button>
                </div>

                <label className="whatif-dnf-ctrl">
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 52 }}>
                    DNF {effDnf}%
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={95}
                    step={5}
                    value={effDnf}
                    disabled={Boolean(ov?.dns)}
                    aria-label={`DNF probability for ${formatDriverName(drv.abbreviation, 'full')}`}
                    className="whatif-dnf-slider"
                    onChange={(e) => updateDriver(drv.abbreviation, { dnfPct: Number(e.target.value) })}
                  />
                </label>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
});
