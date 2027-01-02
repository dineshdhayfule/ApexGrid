import { Award, ShieldCheck } from 'lucide-react';
import { useInView } from '../../shared/hooks/useInView';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import type { computeStandingsAnalytics } from './standingsAnalytics';

type StandingsAnalytics = NonNullable<ReturnType<typeof computeStandingsAnalytics>>;

interface ReliabilityAndMoversRowProps {
  year: number;
  analytics: StandingsAnalytics;
}

export function ReliabilityAndMoversRow({ year, analytics }: ReliabilityAndMoversRowProps) {
  const { ref: moversRef, inView: moversInView } = useInView<HTMLDivElement>({ threshold: 0.2 });
  return (
    <div className="grid-2">
      <div ref={moversRef} className="panel">
        <div className="panel-header">
          <span className="panel-title">
            <Award size={13} color="var(--text-secondary)" aria-hidden="true" />
            Sunday Movers (Net Grid-to-Flag)
          </span>
          <span className="badge mono">Classified · Excl. Pit Lane</span>
        </div>
        <div className="panel-body">
          {(() => {
            const moverRows = [...analytics.topGainers, ...analytics.topLosers].sort(
              (a, b) => b.netGain - a.netGain,
            );
            if (moverRows.length === 0) {
              return (
                <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', padding: '24px 0', textAlign: 'center' }}>
                  No net position swings recorded yet
                </div>
              );
            }
            const maxAbs = Math.max(10, ...moverRows.map((m) => Math.abs(m.netGain)));
            return (
              <div className="movers-butterfly" role="img" aria-label="Diverging bar chart of net grid-to-flag positions gained and lost">
                <div className="movers-bf-axis mono">
                  <span>−{maxAbs}</span>
                  <span>0</span>
                  <span>+{maxAbs}</span>
                </div>
                <div className="movers-bf-rows">
                  {moverRows.map((m, idx) => {
                    const isPos = m.netGain >= 0;
                    const halfPct = (Math.abs(m.netGain) / maxAbs) * 50;
                    const ratio = moversInView ? Math.max(0, Math.min(1, halfPct / 50)) : 0;
                    const delay = `${Math.min(idx, 12) * 25}ms`;
                    const perRace = m.races > 0 ? m.netGain / m.races : 0;
                    return (
                      <div
                        key={m.abbr}
                        className="movers-bf-row"
                        title={`${formatDriverName(m.abbr, 'full')} (${m.team}): ${isPos ? '+' : ''}${m.netGain} net across ${m.races} classified starts (${perRace >= 0 ? '+' : ''}${perRace.toFixed(1)}/race)`}
                      >
                        <span className="movers-bf-driver">
                          <span className="team-stripe" style={{ background: getTeamColor(m.team), height: 12 }} />
                          <span className="driver-abbr">{formatDriverName(m.abbr, 'short')}</span>
                        </span>
                        <span className="movers-bf-track" aria-hidden="true">
                          <span className="movers-bf-zero" />
                          <span
                            className={`movers-bf-bar ${isPos ? 'is-pos' : 'is-neg'}`}
                            style={
                              isPos
                                ? { left: '50%', transform: `scaleX(${ratio})`, transitionDelay: delay }
                                : { right: '50%', transform: `scaleX(${ratio})`, transitionDelay: delay }
                            }
                          />
                        </span>
                        <span className={`movers-bf-val mono ${isPos ? 'is-pos' : 'is-neg'}`}>
                          <strong>{isPos ? `+${m.netGain}` : m.netGain}</strong>
                          <span className="movers-bf-races">({m.races}R)</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">
            <ShieldCheck size={13} color="var(--text-secondary)" aria-hidden="true" />
            Constructor Reliability ({year})
          </span>
          <span className="badge mono">Finish% · Cls / Starts</span>
        </div>
          <div className="table-wrap standings-reliability-wrap">
            <table className="timing-table">
              <thead>
                <tr>
                  <th scope="col">Constructor</th>
                  <th scope="col" className="num">Finish%</th>
                  <th scope="col" className="num" title="Classified finishes out of race starts (DNS excluded)">Cls / Starts</th>
                  <th scope="col" className="num" title="Did Not Finish count (DNS excluded)">DNFs</th>
                  <th scope="col" className="num">Pred DNF%</th>
                </tr>
              </thead>
              <tbody>
                {[...analytics.wcc]
                  .sort((a, b) => b.classified / Math.max(1, b.starts) - a.classified / Math.max(1, a.starts))
                  .map((c) => {
                    const finishPct = c.starts > 0 ? (c.classified / c.starts) * 100 : 0;
                    const predDnf = c.predDnfCount > 0 ? c.predDnfSum / c.predDnfCount : null;
                    return (
                      <tr key={c.team}>
                        <td>
                          <div className="driver-cell">
                            <span className="team-stripe" style={{ background: getTeamColor(c.team), height: 14 }} />
                            <span style={{ fontWeight: 600 }}>{c.team}</span>
                          </div>
                        </td>
                        <td className="num mono" style={{ color: finishPct >= 85 ? 'var(--green)' : finishPct < 75 ? 'var(--red-text)' : 'var(--text)', fontWeight: 700 }}>
                          {finishPct.toFixed(1)}%
                        </td>
                        <td className="num mono">{c.classified} / {c.starts}</td>
                        <td className="num mono" style={{ color: c.dnfs >= 6 ? 'var(--red-text)' : 'var(--text-secondary)' }}>{c.dnfs}</td>
                        <td className="num mono" style={{ color: 'var(--text-secondary)' }}>
                          {predDnf != null ? `${predDnf.toFixed(1)}%` : '-'}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
      </div>
    </div>
  );
}
