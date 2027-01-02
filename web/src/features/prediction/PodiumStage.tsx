import { getTeamColor } from '../../shared/utils/teams';
import { getPodiumColorVar } from '../../shared/utils/format';
import { DriverName } from '../../shared/components/DriverName';
import { pct } from './predictionHelpers';
import type { DriverPredictionRow } from '../../shared/api/types';
import type { WhatIfDelta } from './whatIfSim';

interface PodiumStageProps {
  top3Podium: DriverPredictionRow[];
  animPodWins: Array<number | null>;
  animPodTop3s: Array<number | null>;
  selectedDriver: string | null;
  winnerEdge?: number | null;
  leaderAbbr?: string | null;
  whatIfDeltas?: Record<string, WhatIfDelta> | null;
  onSelectDriver: (abbr: string) => void;
}

export function PodiumStage({
  top3Podium,
  animPodWins,
  animPodTop3s,
  selectedDriver,
  winnerEdge,
  leaderAbbr,
  whatIfDeltas,
  onSelectDriver,
}: PodiumStageProps) {
  return (
    <div className="panel">
      <div className="panel-header" style={{ padding: '8px 12px' }}>
        <span className="panel-title">Projected Podium</span>
        {winnerEdge != null && (
          <span className="mono" style={{ fontSize: 11, color: 'var(--ice)', fontWeight: 700 }}>
            Edge +{winnerEdge.toFixed(1)} pp {leaderAbbr}
          </span>
        )}
      </div>
      <div className="pred-podium-stage" aria-label="Projected top 3 podium">
        {top3Podium.map((p, idx) => {
          const pos = p.predicted_position;
          const slotCls = idx === 0 ? 'slot-p1' : idx === 1 ? 'slot-p2' : 'slot-p3';
          const posColor = pos != null ? getPodiumColorVar(pos) : 'var(--text-muted)';
          const teamColor = getTeamColor(p.team_name);
          const isSel = selectedDriver === p.abbreviation;
          const winVal = animPodWins[idx] ?? pct(p.win_probability);
          const podVal = animPodTop3s[idx] ?? pct(p.top3_probability);
          return (
            <button
              key={p.abbreviation}
              type="button"
              className={`pred-podium-btn ${slotCls}${isSel ? ' is-selected' : ''}`}
              aria-pressed={isSel}
              onClick={() => onSelectDriver(p.abbreviation)}
            >
              <div className="pred-podium-head">
                <span className="pred-podium-pos" style={{ color: posColor }}>
                  {pos != null ? `P${pos}` : '-'}
                </span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--ice)', fontWeight: 700 }}>
                  W {winVal.toFixed(1)}%
                  {whatIfDeltas?.[p.abbreviation] && Math.abs(whatIfDeltas[p.abbreviation].winDelta) >= 0.5 && (
                    <span className={`whatif-delta-pill ${whatIfDeltas[p.abbreviation].winDelta > 0 ? 'up' : 'down'}`}>
                      {whatIfDeltas[p.abbreviation].winDelta > 0
                        ? `+${whatIfDeltas[p.abbreviation].winDelta.toFixed(1)}`
                        : whatIfDeltas[p.abbreviation].winDelta.toFixed(1)}
                    </span>
                  )}
                </span>
              </div>
              <div className="pred-podium-driver">
                <span className="team-stripe" style={{ background: teamColor, height: 22 }} />
                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <span className="driver-abbr mono" style={{ fontSize: pos === 1 ? 15 : 13 }}>
                    <DriverName code={p.abbreviation} />
                  </span>
                  <span className="driver-team" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {p.team_name}
                  </span>
                </div>
              </div>
              <div className="pred-podium-metrics">
                <span>Pod {podVal.toFixed(1)}%</span>
                <span>Exp {p.expected_finish != null ? `P${p.expected_finish.toFixed(1)}` : '-'}</span>
              </div>
              <span className="pred-podium-winbar" aria-hidden="true">
                <span
                  style={{
                    width: `${Math.min(100, winVal)}%`,
                    background:
                      idx === 0
                        ? 'var(--medal-gold)'
                        : idx === 1
                          ? 'var(--medal-silver)'
                          : 'var(--medal-bronze)',
                  }}
                />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
