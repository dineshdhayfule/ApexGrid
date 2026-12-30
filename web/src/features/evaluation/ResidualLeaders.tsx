import { useState } from 'react';
import { getTeamColor } from '../../shared/utils/teams';
import type { ArchetypeSplit, ResidualLeaderEntry } from './useEvaluationData';

interface ResidualLeadersProps {
  archetypeSplits: ArchetypeSplit[];
  overperformers: ResidualLeaderEntry[];
  underperformers: ResidualLeaderEntry[];
  onSelectDriver: (abbr: string) => void;
}

export function ResidualLeaders({
  archetypeSplits,
  overperformers,
  underperformers,
  onSelectDriver,
}: ResidualLeadersProps) {
  const [showSeasonBreakdown, setShowSeasonBreakdown] = useState(false);

  if (archetypeSplits.length === 0 && overperformers.length === 0 && underperformers.length === 0) {
    return null;
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <span className="panel-title">Season Splits &amp; Residual Leaders</span>
        <button
          type="button"
          className={`btn-markings ${showSeasonBreakdown ? 'active' : ''}`}
          aria-expanded={showSeasonBreakdown}
          aria-controls="eval-season-breakdown"
          onClick={() => setShowSeasonBreakdown((v) => !v)}
        >
          {showSeasonBreakdown ? 'HIDE BREAKDOWN' : 'SHOW BREAKDOWN'}
        </button>
      </div>
      {showSeasonBreakdown && (
        <div id="eval-season-breakdown" className="pred-detail-collapse">
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {archetypeSplits.length > 0 && (
              <div className="grid-2" aria-label="Track archetype performance splits">
                {archetypeSplits.map((sp) => (
                  <div
                    key={sp.label}
                    className="kpi"
                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <span className="kpi-label">{sp.label}</span>
                      <span className="kpi-sub">
                        {sp.hits} / {sp.count} P1 HITS ({sp.hitPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span className="kpi-value ice mono" style={{ fontSize: 20 }}>
                        {sp.avgMae !== null ? sp.avgMae.toFixed(2) : '—'}
                      </span>
                      <div className="kpi-sub">AVG MAE</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(overperformers.length > 0 || underperformers.length > 0) && (
              <div className="grid-2" aria-label="Cumulative expected vs actual residual leaders">
                <div className="panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="kpi-label">Top Overperformers (vs. Expected)</span>
                    <span className="badge badge-green">GAINED POS</span>
                  </div>
                  {overperformers.map((d) => (
                    <button
                      key={d.abbr}
                      type="button"
                      className="driver-link-btn"
                      style={{
                        width: '100%',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        background: 'var(--surface-1)',
                        borderRadius: 'var(--radius-xs)',
                      }}
                      onClick={() => onSelectDriver(d.abbr)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 14 }} />
                        <span className="driver-abbr">{d.abbr}</span>
                        <span className="driver-team" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {d.team}
                        </span>
                      </span>
                      <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--green)', flexShrink: 0 }}>
                        +{d.sumDelta.toFixed(1)} pos ({d.count}R)
                      </span>
                    </button>
                  ))}
                </div>

                <div className="panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="kpi-label">Top Underperformers (vs. Expected)</span>
                    <span className="badge badge-red">LOST POS</span>
                  </div>
                  {underperformers.map((d) => (
                    <button
                      key={d.abbr}
                      type="button"
                      className="driver-link-btn"
                      style={{
                        width: '100%',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        background: 'var(--surface-1)',
                        borderRadius: 'var(--radius-xs)',
                      }}
                      onClick={() => onSelectDriver(d.abbr)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 14 }} />
                        <span className="driver-abbr">{d.abbr}</span>
                        <span className="driver-team" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {d.team}
                        </span>
                      </span>
                      <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--red-text)', flexShrink: 0 }}>
                        {d.sumDelta.toFixed(1)} pos ({d.count}R)
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
