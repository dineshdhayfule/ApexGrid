import { useState } from 'react';
import { Users } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { useInView } from '../../shared/hooks/useInView';
import type { SeasonStandingsAnalytics } from './standingsAnalytics';

interface ConstructorH2HProps {
  year: number;
  analytics: SeasonStandingsAnalytics;
  boardTab: 'wdc' | 'wcc' | 'sprint';
  isolatedKeys: Set<string>;
  onToggleTeamIsolate: (team: string) => void;
}

export function ConstructorH2H({
  year,
  analytics,
  boardTab,
  isolatedKeys,
  onToggleTeamIsolate,
}: ConstructorH2HProps) {
  const [teamBreakdownTab, setTeamBreakdownTab] = useState<'composition' | 'h2h'>('h2h');
  const { ref: compViewRef, inView: compInView } = useInView<HTMLDivElement>({ threshold: 0.12 });
  const maxTeamPts = Math.max(1, ...analytics.teamCompositions.map((c) => c.total));

  return (
    <div className="panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="panel-title">
          <Users size={13} color="var(--ice)" aria-hidden="true" />
          {teamBreakdownTab === 'composition'
            ? `Constructor Points Composition (${year})`
            : `Teammate Head-to-Head (${year})`}
        </span>
        <div className="seg-control" role="group" aria-label="Constructor breakdown mode">
          <button
            type="button"
            className={`seg-btn ${teamBreakdownTab === 'h2h' ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 10 }}
            aria-pressed={teamBreakdownTab === 'h2h'}
            onClick={() => setTeamBreakdownTab('h2h')}
          >
            TEAMMATE H2H
          </button>
          <button
            type="button"
            className={`seg-btn ${teamBreakdownTab === 'composition' ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 10 }}
            aria-pressed={teamBreakdownTab === 'composition'}
            onClick={() => setTeamBreakdownTab('composition')}
          >
            COMPOSITION
          </button>
        </div>
      </div>
      <div className="panel-body">
        {teamBreakdownTab === 'composition' ? (
          <div ref={compViewRef} key="comp" className="standings-comp-wrap apex-enter">
            <div className="pred-bands-legend mono" style={{ marginBottom: 10 }}>
              <span><i style={{ width: 10, height: 6, background: 'var(--ice)', display: 'inline-block', borderRadius: 1 }} /> Driver A GP</span>
              <span><i style={{ width: 10, height: 6, background: 'var(--teammate-b)', display: 'inline-block', borderRadius: 1 }} /> Driver B GP</span>
              <span><i style={{ width: 10, height: 6, background: 'var(--amber)', display: 'inline-block', borderRadius: 1 }} /> Reserve/Swap GP</span>
              <span><i style={{ width: 10, height: 6, background: 'var(--red)', display: 'inline-block', borderRadius: 1 }} /> Sprint Pts</span>
            </div>
            <div className="standings-comp-list">
              {analytics.teamCompositions.map((c, cIdx) => {
                const wTotal = (c.total / maxTeamPts) * 100;
                const pA = c.total > 0 ? (c.driverAGp / c.total) * 100 : 0;
                const pB = c.total > 0 ? (c.driverBGp / c.total) * 100 : 0;
                const pRes = c.total > 0 ? (c.reserveGp / c.total) * 100 : 0;
                const pSpr = c.total > 0 ? (c.sprintPts / c.total) * 100 : 0;
                const tipText = `${c.team}: ${c.driverA} ${c.driverAGp.toFixed(0)} + ${c.driverB} ${c.driverBGp.toFixed(0)}${c.reserveGp > 0 ? ` + Res ${c.reserveGp.toFixed(0)}` : ''}${c.sprintPts > 0 ? ` + Sprint ${c.sprintPts.toFixed(0)}` : ''} = ${c.total.toFixed(0)} pts`;
                const isTeamIsolated = boardTab === 'wcc' && isolatedKeys.has(c.team);
                return (
                  <button
                    key={c.team}
                    type="button"
                    className={`standings-comp-row${isTeamIsolated ? ' isolated' : ''}`}
                    aria-pressed={isTeamIsolated}
                    title={`${tipText} (Click to isolate in WCC Title Race)`}
                    onClick={() => onToggleTeamIsolate(c.team)}
                  >
                    <div className="standings-comp-team">
                      <span className="team-stripe" style={{ background: getTeamColor(c.team), height: 12 }} />
                      <span style={{ fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.team}
                      </span>
                    </div>
                    <div className="standings-comp-track" aria-label={tipText}>
                      <div
                        className={`standings-comp-bar${compInView ? ' eval-bar-grow-x' : ''}`}
                        style={{
                          width: `${wTotal}%`,
                          animationDelay: `${Math.min(cIdx, 10) * 30}ms`,
                        }}
                      >
                        {pA > 0 && <div style={{ width: `${pA}%`, background: 'var(--ice)' }} />}
                        {pB > 0 && <div style={{ width: `${pB}%`, background: 'var(--teammate-b)' }} />}
                        {pRes > 0 && <div style={{ width: `${pRes}%`, background: 'var(--amber)' }} />}
                        {pSpr > 0 && <div style={{ width: `${pSpr}%`, background: 'var(--red)' }} />}
                      </div>
                    </div>
                    <div className="standings-comp-vals mono">
                      <span style={{ color: 'var(--text)', fontWeight: 700 }}>{c.total.toFixed(0)}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                        ({c.driverA} {c.driverAGp.toFixed(0)} · {c.driverB} {c.driverBGp.toFixed(0)}
                        {c.reserveGp > 0 ? ` · R ${c.reserveGp.toFixed(0)}` : ''}
                        {c.sprintPts > 0 ? ` · S ${c.sprintPts.toFixed(0)}` : ''})
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : analytics.h2h.length === 0 ? (
          <div className="panel-body" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 24 }}>
            No teammate head-to-head comparisons available in this scope.
          </div>
        ) : (
          <div key="h2h" className="standings-h2h-grid apex-enter">
            {analytics.h2h.map((h) => {
              const total = h.ptsA + h.ptsB;
              const pctA = total > 0 ? (h.ptsA / total) * 100 : 50;
              const teamColor = getTeamColor(h.team);
              return (
                <div key={h.team} className="panel-elevated" style={{ padding: '9px 11px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span className="team-stripe" style={{ background: teamColor, height: 12 }} />
                      <span style={{ fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {h.team}
                      </span>
                    </span>
                    <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      {h.teamTotal.toFixed(0)} pts
                    </span>
                  </div>
                  <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span>
                      <strong>{h.driverA}</strong> <span style={{ color: 'var(--ice)' }}>{h.ptsA.toFixed(0)}</span>
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                      Q {h.qualiA}–{h.qualiB} · R {h.raceA}–{h.raceB}
                    </span>
                    <span>
                      <span style={{ color: 'var(--text-secondary)' }}>{h.ptsB.toFixed(0)}</span> <strong>{h.driverB}</strong>
                    </span>
                  </div>
                  <div className="bar-track" style={{ height: 4 }} aria-hidden="true">
                    <div className="bar-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, pctA / 100))})`, background: teamColor, opacity: 0.9 }} />
                  </div>
                  {(h.ptsASpr > 0 || h.ptsBSpr > 0 || h.reserveLabel) && (
                    <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '2px 8px', fontSize: 9.5, color: 'var(--text-muted)' }}>
                      {(h.ptsASpr > 0 || h.ptsBSpr > 0) && (
                        <span>
                          GP {h.ptsAGp.toFixed(0)}–{h.ptsBGp.toFixed(0)} · Spr {h.ptsASpr.toFixed(0)}–{h.ptsBSpr.toFixed(0)}
                        </span>
                      )}
                      {h.reserveLabel && (
                        <span style={{ color: 'var(--amber)' }}>Res: {h.reserveLabel}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
