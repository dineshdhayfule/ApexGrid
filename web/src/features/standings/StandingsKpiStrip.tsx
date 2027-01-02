import type { computeStandingsAnalytics } from './standingsAnalytics';
import { DriverName } from '../../shared/components/DriverName';

type StandingsAnalytics = NonNullable<ReturnType<typeof computeStandingsAnalytics>>;

interface StandingsKpiStripProps {
  boardTab: 'wdc' | 'wcc' | 'sprint';
  analytics: StandingsAnalytics;
  animWdcPts: number | null;
  animWccPts: number | null;
  animTopPoles: number | null;
  animTopGain: number | null;
}

export function StandingsKpiStrip({
  boardTab,
  analytics,
  animWdcPts,
  animWccPts,
  animTopPoles,
  animTopGain,
}: StandingsKpiStripProps) {
  if (boardTab === 'sprint') {
    return (
      <div className="grid-4">
        <div className="kpi">
          <span className="kpi-label">Sprint Driver Leader</span>
          <span className="kpi-value kpi-value-md" style={{ color: 'var(--medal-gold)' }}>
            {analytics.sprintWdc[0] ? <DriverName code={analytics.sprintWdc[0].abbr} /> : '-'}
          </span>
          <span className="kpi-sub">
            {analytics.sprintWdc[0] ? `${analytics.sprintWdc[0].points.toFixed(0)} pts · ${analytics.sprintWdc[0].wins} wins` : '-'}
          </span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Sprint Team Leader</span>
          <span className="kpi-value kpi-value-md">
            {analytics.sprintWcc[0]?.team ?? '-'}
          </span>
          <span className="kpi-sub">
            {analytics.sprintWcc[0] ? `${analytics.sprintWcc[0].points.toFixed(0)} pts · ${analytics.sprintWcc[0].wins} wins` : '-'}
          </span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Sprint Weekends</span>
          <span className="kpi-value mono">{analytics.sprintRoundSet.size}</span>
          <span className="kpi-sub">In {analytics.rounds.length}-round scope</span>
        </div>
        <div className="kpi">
          <span className="kpi-label">Sprint Podiums</span>
          <span className="kpi-value mono">
            {analytics.sprintWdc[0]?.podiums ?? 0}
          </span>
          <span className="kpi-sub">
            {analytics.sprintWdc[0] ? (
              <>
                <DriverName code={analytics.sprintWdc[0].abbr} /> · {analytics.sprintWdc[0].entries} entries
              </>
            ) : '-'}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="grid-4">
      <div className="kpi">
        <span className="kpi-label">WDC Leader</span>
        <span className="kpi-value kpi-value-md" style={{ color: 'var(--medal-gold)' }}>
          {analytics.wdc[0] ? <DriverName code={analytics.wdc[0].abbr} /> : '-'}
        </span>
        <span className="kpi-sub">
          {analytics.wdc[0] ? `${(animWdcPts ?? analytics.wdc[0].points).toFixed(0)} pts · ${analytics.wdc[0].wins} wins` : '-'}
        </span>
      </div>
      <div className="kpi">
        <span className="kpi-label">WCC Leader</span>
        <span className="kpi-value kpi-value-md ice">
          {analytics.wcc[0]?.team ?? '-'}
        </span>
        <span className="kpi-sub">
          {analytics.wcc[0] ? `${(animWccPts ?? analytics.wcc[0].points).toFixed(0)} pts · ${analytics.wcc[0].wins} wins` : '-'}
        </span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Most Poles</span>
        <span className="kpi-value kpi-value-md">
          {analytics.poleLeader ? <DriverName code={analytics.poleLeader.abbr} /> : '-'}
        </span>
        <span className="kpi-sub">
          {analytics.poleLeader ? `${Math.round(animTopPoles ?? analytics.poleLeader.poles)} poles` : '-'}
        </span>
      </div>
      <div className="kpi">
        <span className="kpi-label">Top Sunday Mover</span>
        <span className="kpi-value kpi-value-md green">
          {analytics.topGainers[0] ? <DriverName code={analytics.topGainers[0].abbr} /> : '-'}
        </span>
        <span className="kpi-sub">
          {analytics.topGainers[0]
            ? `+${Math.round(animTopGain ?? analytics.topGainers[0].netGain)} net pos (${analytics.topGainers[0].races}R)`
            : '-'}
        </span>
      </div>
    </div>
  );
}
