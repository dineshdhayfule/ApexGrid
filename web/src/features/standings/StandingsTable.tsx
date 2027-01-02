import type { ReactNode } from 'react';
import { Pin, Trophy } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { DriverName } from '../../shared/components/DriverName';
import { getPodiumColorVar } from '../../shared/utils/format';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
import type { SeasonStandingsAnalytics, WccSortKey, WdcSortKey } from './standingsAnalytics';
import type { StandingsMode } from './StandingsView';

type WdcRankedRow = SeasonStandingsAnalytics['wdc'][number] & { rank: number };
type WccRankedRow = SeasonStandingsAnalytics['wcc'][number] & { rank: number };

interface StandingsTableProps {
  year: number;
  boardTab: 'wdc' | 'wcc';
  standingsMode: StandingsMode;
  sortedWdc: WdcRankedRow[];
  sortedWcc: WccRankedRow[];
  wdcSort: { key: WdcSortKey; dir: 'asc' | 'desc' };
  wccSort: { key: WccSortKey; dir: 'asc' | 'desc' };
  onToggleWdcSort: (key: WdcSortKey, defaultAsc: boolean) => void;
  onToggleWccSort: (key: WccSortKey, defaultAsc: boolean) => void;
  ariaSortFor: <K extends string>(activeKey: K, dir: 'asc' | 'desc', colKey: K) => 'ascending' | 'descending' | 'none';
  headerActions?: ReactNode;
}

export function StandingsTable({
  year,
  boardTab,
  standingsMode,
  sortedWdc,
  sortedWcc,
  wdcSort,
  wccSort,
  onToggleWdcSort,
  onToggleWccSort,
  ariaSortFor,
  headerActions,
}: StandingsTableProps) {
  const { isDriverPinned, isTeamPinned, isPinnedRow, togglePinDriver, togglePinTeam } = usePinnedFavorites();

  return (
    <div className="panel standings-table-panel">
      <div className="panel-header">
        <span className="panel-title">
          <Trophy size={13} color="var(--medal-gold)" aria-hidden="true" />
          {boardTab === 'wdc' ? `Drivers' Championship (${year})` : `Constructors' Championship (${year})`}
        </span>
        <div className="standings-table-actions">
          {headerActions}
          <span className="badge mono">
            {boardTab === 'wdc' ? `${sortedWdc.length} Drivers` : `${sortedWcc.length} Teams`}
          </span>
        </div>
      </div>
      <div className="table-wrap">
        <div key={`${standingsMode}-${boardTab}`} className="apex-tab-enter">
          {boardTab === 'wdc' ? (
            <table className="timing-table">
              <thead>
                <tr>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'rank')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('rank', true)}>Pos</button>
                  </th>
                  <th scope="col" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'abbr')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('abbr', true)}>Driver</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'points')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('points', false)}>Pts</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'wins')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('wins', false)}>W</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'podiums')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('podiums', false)}>Pod</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'poles')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('poles', false)}>Pole</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'top10')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('top10', false)}>T10</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'bestFinish')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('bestFinish', true)}>Best</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'dnfs')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWdcSort('dnfs', true)}>DNF</button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedWdc.map((d) => {
                  const pos = d.rank;
                  const podiumCls = pos === 1 ? 'podium-p1' : pos === 2 ? 'podium-p2' : pos === 3 ? 'podium-p3' : '';
                  const pinnedCls = isPinnedRow(d.abbr, d.team) ? ' pinned-row' : '';
                  return (
                    <tr key={d.abbr} className={`${podiumCls}${pinnedCls}`}>
                      <td
                        className="num mono"
                        style={{
                          fontWeight: 700,
                          color: pos <= 3 ? getPodiumColorVar(pos) : 'var(--text)',
                        }}
                      >
                        {pos}
                      </td>
                      <td>
                        <div className="driver-cell" style={{ gap: 5 }}>
                          <button
                            type="button"
                            className={`pin-btn ${isDriverPinned(d.abbr) ? 'active' : ''}`}
                            aria-pressed={isDriverPinned(d.abbr)}
                            aria-label={isDriverPinned(d.abbr) ? `Unpin ${formatDriverName(d.abbr, 'full')}` : `Pin ${formatDriverName(d.abbr, 'full')}`}
                            title={isDriverPinned(d.abbr) ? `Unpin ${formatDriverName(d.abbr, 'full')}` : `Pin ${formatDriverName(d.abbr, 'full')}`}
                            onClick={() => togglePinDriver(d.abbr)}
                          >
                            <Pin size={11} aria-hidden="true" />
                          </button>
                          <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 15 }} />
                          <span className="driver-inline-cell">
                            <span className="driver-abbr"><DriverName code={d.abbr} /></span>
                            <span className="driver-team-inline">{d.team}</span>
                          </span>
                        </div>
                      </td>
                      <td className="num mono" style={{ fontWeight: 700, color: 'var(--text)' }}>
                        {d.points.toFixed(0)}
                      </td>
                      <td className="num mono">{d.wins}</td>
                      <td className="num mono">{d.podiums}</td>
                      <td className="num mono">{d.poles}</td>
                      <td className="num mono">{d.top10}</td>
                      <td className="num mono">{d.bestFinish != null ? `P${d.bestFinish}` : '-'}</td>
                      <td className="num mono" style={{ color: d.dnfs >= 4 ? 'var(--red-text)' : 'var(--text-secondary)' }}>
                        {d.dnfs}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="timing-table">
              <thead>
                <tr>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'rank')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('rank', true)}>Pos</button>
                  </th>
                  <th scope="col" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'team')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('team', true)}>Constructor</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'points')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('points', false)}>Pts</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'wins')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('wins', false)}>W</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'podiums')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('podiums', false)}>Pod</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'poles')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('poles', false)}>Pole</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'doublePoints')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('doublePoints', false)}>2×Pts</button>
                  </th>
                  <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'dnfs')}>
                    <button type="button" className="sort-btn" onClick={() => onToggleWccSort('dnfs', true)}>DNF</button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedWcc.map((c) => {
                  const pos = c.rank;
                  const podiumCls = pos === 1 ? 'podium-p1' : pos === 2 ? 'podium-p2' : pos === 3 ? 'podium-p3' : '';
                  const pinnedCls = isTeamPinned(c.team) ? ' pinned-row' : '';
                  return (
                    <tr key={c.team} className={`${podiumCls}${pinnedCls}`}>
                      <td
                        className="num mono"
                        style={{
                          fontWeight: 700,
                          color: pos <= 3 ? getPodiumColorVar(pos) : 'var(--text)',
                        }}
                      >
                        {pos}
                      </td>
                      <td>
                        <div className="driver-cell" style={{ gap: 5 }}>
                          <button
                            type="button"
                            className={`pin-btn ${isTeamPinned(c.team) ? 'active' : ''}`}
                            aria-pressed={isTeamPinned(c.team)}
                            aria-label={isTeamPinned(c.team) ? `Unpin ${c.team}` : `Pin ${c.team}`}
                            title={isTeamPinned(c.team) ? `Unpin ${c.team}` : `Pin ${c.team}`}
                            onClick={() => togglePinTeam(c.team)}
                          >
                            <Pin size={11} aria-hidden="true" />
                          </button>
                          <span className="team-stripe" style={{ background: getTeamColor(c.team), height: 15 }} />
                          <span style={{ fontWeight: 600 }}>{c.team}</span>
                        </div>
                      </td>
                      <td className="num mono" style={{ fontWeight: 700, color: 'var(--text)' }}>
                        {c.points.toFixed(0)}
                      </td>
                      <td className="num mono">{c.wins}</td>
                      <td className="num mono">{c.podiums}</td>
                      <td className="num mono">{c.poles}</td>
                      <td className="num mono">{c.doublePoints}</td>
                      <td className="num mono" style={{ color: c.dnfs >= 6 ? 'var(--red-text)' : 'var(--text-secondary)' }}>
                        {c.dnfs}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
