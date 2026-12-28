import { memo, useMemo } from 'react';
import { getTeamColor } from '../../shared/utils/teams';
import { isClassifiedStatus, isDnsStatus } from '../../shared/utils/format';
import type { SeasonOverviewRound } from '../../shared/api/types';

interface UpsetLedgerProps {
  rounds: SeasonOverviewRound[];
  onSelectRound: (trackKey: string) => void;
}

interface SurpriseWinnerItem {
  roundNum: number | null;
  trackKey: string;
  raceName: string;
  abbr: string;
  team: string;
  winProbPct: number;
  predPos: number | null;
  surpriseBits: number;
}

interface FavoriteDnfItem {
  roundNum: number | null;
  trackKey: string;
  raceName: string;
  abbr: string;
  team: string;
  podiumProbPct: number;
  dnfProbPct: number;
  predPos: number | null;
  surpriseBits: number;
}

export const UpsetLedger = memo(function UpsetLedger({
  rounds,
  onSelectRound,
}: UpsetLedgerProps) {
  const { surpriseWinners, favoriteDnfs } = useMemo(() => {
    const winners: SurpriseWinnerItem[] = [];
    const dnfs: FavoriteDnfItem[] = [];

    for (const r of rounds) {
      if (!r.evaluated) continue;
      for (const d of r.drivers) {
        if (isDnsStatus(d.status)) continue;
        const classified = isClassifiedStatus(d.status);
        const rawWin = d.win_probability ?? 0;
        const winPct = rawWin <= 1 && rawWin > 0 ? rawWin * 100 : rawWin;
        const rawPod = d.podium_probability ?? 0;
        const podPct = rawPod <= 1 && rawPod > 0 ? rawPod * 100 : rawPod;
        const rawDnf = d.dnf_probability ?? 0;
        const dnfPct = rawDnf <= 1 && rawDnf > 0 ? rawDnf * 100 : rawDnf;

        if (classified && d.actual_position === 1) {
          const p = Math.min(1, Math.max(1e-4, winPct / 100));
          const bits = -Math.log2(p);
          winners.push({
            roundNum: r.round_num,
            trackKey: r.track_key,
            raceName: r.display_name,
            abbr: d.abbreviation,
            team: d.team_name,
            winProbPct: winPct,
            predPos: d.predicted_position,
            surpriseBits: bits,
          });
        }

        if (!classified && ((d.predicted_position ?? 99) <= 3 || podPct >= 40)) {
          const p = Math.min(1, Math.max(1e-4, dnfPct / 100));
          const bits = -Math.log2(p);
          dnfs.push({
            roundNum: r.round_num,
            trackKey: r.track_key,
            raceName: r.display_name,
            abbr: d.abbreviation,
            team: d.team_name,
            podiumProbPct: podPct,
            dnfProbPct: dnfPct,
            predPos: d.predicted_position,
            surpriseBits: bits,
          });
        }
      }
    }

    winners.sort((a, b) => b.surpriseBits - a.surpriseBits);
    dnfs.sort((a, b) => b.surpriseBits - a.surpriseBits);
    return {
      surpriseWinners: winners.slice(0, 5),
      favoriteDnfs: dnfs.slice(0, 5),
    };
  }, [rounds]);

  if (surpriseWinners.length === 0 && favoriteDnfs.length === 0) {
    return null;
  }

  return (
    <div className="panel" aria-label="Season upset and surprise ledger">
      <div className="panel-header">
        <span className="panel-title">Upset &amp; Surprise Ledger (−log₂ P)</span>
        <span className="kpi-sub">HIGHER BITS = LARGER PROBABILITY UPSET</span>
      </div>
      <div className="panel-body">
        <div className="grid-2">
          <div className="panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="kpi-label">Biggest Winner Upsets</span>
              <span className="badge badge-ice">LOW P(WIN)</span>
            </div>
            {surpriseWinners.length === 0 ? (
              <span className="kpi-sub">No evaluated winners recorded yet.</span>
            ) : (
              surpriseWinners.map((w) => (
                <button
                  key={`${w.trackKey}-${w.abbr}`}
                  type="button"
                  className="driver-link-btn"
                  style={{
                    width: '100%',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    background: 'var(--surface-1)',
                    borderRadius: 'var(--radius-xs)',
                  }}
                  onClick={() => onSelectRound(w.trackKey)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      R{w.roundNum != null ? String(w.roundNum).padStart(2, '0') : '--'}
                    </span>
                    <span className="team-stripe" style={{ background: getTeamColor(w.team), height: 14 }} />
                    <span className="driver-abbr">{w.abbr}</span>
                    <span className="driver-team" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {w.raceName}
                    </span>
                  </span>
                  <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--ice)', flexShrink: 0 }}>
                    {w.winProbPct.toFixed(1)}% · {w.surpriseBits.toFixed(1)}b
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="kpi-label">Top-3 Favorite DNFs</span>
              <span className="badge badge-red">RETIREMENT SHOCK</span>
            </div>
            {favoriteDnfs.length === 0 ? (
              <span className="kpi-sub">No top-3 favorite retirements recorded.</span>
            ) : (
              favoriteDnfs.map((d) => (
                <button
                  key={`${d.trackKey}-${d.abbr}`}
                  type="button"
                  className="driver-link-btn"
                  style={{
                    width: '100%',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    background: 'var(--surface-1)',
                    borderRadius: 'var(--radius-xs)',
                  }}
                  onClick={() => onSelectRound(d.trackKey)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      R{d.roundNum != null ? String(d.roundNum).padStart(2, '0') : '--'}
                    </span>
                    <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 14 }} />
                    <span className="driver-abbr">{d.abbr}</span>
                    <span className="driver-team" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {d.raceName} (P{d.predPos ?? '—'})
                    </span>
                  </span>
                  <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--red-text)', flexShrink: 0 }}>
                    {d.dnfProbPct.toFixed(1)}% DNF · {d.surpriseBits.toFixed(1)}b
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
