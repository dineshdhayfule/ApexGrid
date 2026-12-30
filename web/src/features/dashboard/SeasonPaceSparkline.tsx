import { Activity } from 'lucide-react';
import { useInView } from '../../shared/hooks/useInView';
import type { RoundSummary } from '../../shared/api/types';

interface SeasonPaceSparklineProps {
  year: number;
  rounds: RoundSummary[];
  selectedRound: RoundSummary;
  onSelectRound: (round: RoundSummary) => void;
}

export function SeasonPaceSparkline({
  year,
  rounds,
  selectedRound,
  onSelectRound,
}: SeasonPaceSparklineProps) {
  const { ref: sparkRef, inView: sparkInView } = useInView<HTMLDivElement>({ threshold: 0.15 });

  return (
    <div className="panel">
      <div className="panel-header">
        <div className="panel-title">
          <Activity size={13} color="var(--amber)" aria-hidden="true" />
          Season Pace &amp; Overtaking Map ({rounds.length} Rounds)
        </div>
        <span className="badge mono">Bar = Throttle% · Dot = Overtake</span>
      </div>
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
        <div ref={sparkRef} className="dash-spark-strip" role="group" aria-label="Season calendar full throttle and overtaking profile">
          {rounds.map((r, rIdx) => {
            const hasThr = r.topology.full_throttle_pct != null;
            const hasOvt = r.topology.overtaking_ease != null;
            const thr = r.topology.full_throttle_pct ?? 60;
            const ovt = r.topology.overtaking_ease ?? 0.5;
            const isActive = r.track_key === selectedRound.track_key;
            return (
              <button
                key={r.track_key}
                type="button"
                className={`dash-spark-col ${isActive ? 'active' : ''}`}
                aria-pressed={isActive}
                title={`R${String(r.round_number).padStart(2, '0')} ${r.display_name}: ${hasThr ? `${thr}%` : `~${thr}% (est.)`} Full Throttle · Overtake ${hasOvt ? ovt.toFixed(2) : `~${ovt.toFixed(2)} (est.)`}`}
                onClick={() => onSelectRound(r)}
              >
                <span
                  className="dash-spark-dot"
                  style={{
                    background: ovt >= 0.65 ? 'var(--ice)' : ovt <= 0.35 ? 'var(--red)' : 'var(--amber)',
                    opacity: isActive ? 1 : 0.75,
                  }}
                />
                <div className="dash-spark-track">
                  <div
                    key={`${year}-${r.track_key}`}
                    className={`dash-spark-bar${sparkInView ? ' spark-bar-rise' : ''}`}
                    style={{
                      height: `${Math.max(18, Math.min(100, thr))}%`,
                      background: isActive ? 'var(--ice)' : 'var(--surface-3)',
                      animationDelay: `${Math.min(rIdx, 12) * 45}ms`,
                    }}
                  />
                </div>
                <span className="dash-spark-lbl mono">
                  {String(r.round_number).padStart(2, '0')}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 10, color: 'var(--text-muted)' }}>
          <span>Active: <strong style={{ color: 'var(--ice)' }}>R{String(selectedRound.round_number).padStart(2, '0')} {selectedRound.track_key.toUpperCase()}</strong></span>
          <span>Click any round bar to switch circuit</span>
        </div>
      </div>
    </div>
  );
}
