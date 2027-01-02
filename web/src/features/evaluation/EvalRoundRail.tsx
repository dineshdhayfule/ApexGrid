import { memo, useEffect, useMemo, useRef } from 'react';
import type { SeasonOverviewRound } from '../../shared/api/types';
import { formatDriverName } from '../../shared/utils/driverNames';

export type OutcomeFilter = 'all' | 'hit' | 'pod' | 'miss';

interface EvalRoundRailProps {
  year: number;
  rounds: SeasonOverviewRound[];
  filter: OutcomeFilter;
  onFilterChange: (filter: OutcomeFilter) => void;
  selectedTrackKey: string;
  hoveredTrackKey: string | null;
  onHoverRound: (trackKey: string | null) => void;
  onSelectRound: (trackKey: string) => void;
}

function isRoundEvaluated(r: Pick<SeasonOverviewRound, 'evaluated' | 'actual_winner' | 'mae_expected'>): boolean {
  if (r.evaluated === false) return false;
  if (r.evaluated === true) return true;
  return r.actual_winner != null || r.mae_expected != null;
}

function outcomeTag(r: Pick<SeasonOverviewRound, 'evaluated' | 'actual_winner' | 'mae_expected' | 'winner_hit' | 'winner_in_podium'>): {
  cls: 'badge-green' | 'badge-amber' | 'badge-red' | '';
  label: 'Hit' | 'Podium' | 'Miss' | 'Pending';
} {
  if (!isRoundEvaluated(r)) return { cls: '', label: 'Pending' };
  if (r.winner_hit) return { cls: 'badge-green', label: 'Hit' };
  if (r.winner_in_podium) return { cls: 'badge-amber', label: 'Podium' };
  return { cls: 'badge-red', label: 'Miss' };
}

function shortGpName(name: string): string {
  return name.replace(/\s*Grand Prix$/i, '');
}

export const EvalRoundRail = memo(function EvalRoundRail({
  year,
  rounds,
  filter,
  onFilterChange,
  selectedTrackKey,
  hoveredTrackKey,
  onHoverRound,
  onSelectRound,
}: EvalRoundRailProps) {
  const filteredRounds = useMemo(() => {
    if (filter === 'all') return rounds;
    return rounds.filter((r) => {
      if (!isRoundEvaluated(r)) return false;
      if (filter === 'hit') return r.winner_hit;
      if (filter === 'pod') return !r.winner_hit && r.winner_in_podium;
      return !r.winner_hit && !r.winner_in_podium;
    });
  }, [rounds, filter]);

  useEffect(() => {
    if (filter === 'all' || filteredRounds.length === 0) return;
    if (!filteredRounds.some((r) => r.track_key === selectedTrackKey)) {
      onSelectRound(filteredRounds[0].track_key);
    }
  }, [filter, filteredRounds, selectedTrackKey, onSelectRound]);

  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleRowKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const len = filteredRounds.length;
    if (len === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowDown') nextIdx = (idx + 1) % len;
    else if (e.key === 'ArrowUp') nextIdx = (idx - 1 + len) % len;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = len - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    onSelectRound(filteredRounds[nextIdx].track_key);
    rowRefs.current[nextIdx]?.focus();
  };

  return (
    <aside className="panel eval-rail-panel" aria-label={`${year} round timing rail`}>
      <div className="panel-header">
        <span className="panel-title">Rounds ({year})</span>
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {filteredRounds.length} / {rounds.length}
        </span>
      </div>
      <div className="panel-body" style={{ paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
        <div className="seg-control" role="group" aria-label="Filter rounds by winner outcome" style={{ width: '100%' }}>
          {(['all', 'hit', 'pod', 'miss'] as OutcomeFilter[]).map((key) => (
            <button
              key={key}
              type="button"
              className={`seg-btn ${filter === key ? 'active' : ''}`}
              style={{ flex: 1, fontSize: 11 }}
              aria-pressed={filter === key}
              onClick={() => onFilterChange(key)}
            >
              {key === 'pod' ? 'Pod' : key.charAt(0).toUpperCase() + key.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="eval-rail-list" role="listbox" aria-label="Evaluated rounds">
        {filteredRounds.length === 0 ? (
          <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 12 }}>
            No rounds match this filter.
          </div>
        ) : (
          filteredRounds.map((r, idx) => {
            const tag = outcomeTag(r);
            const isSelected = r.track_key === selectedTrackKey;
            const isChartHovered = r.track_key === hoveredTrackKey;
            return (
              <button
                key={r.track_key}
                ref={(el) => {
                  rowRefs.current[idx] = el;
                }}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={isSelected || (idx === 0 && !filteredRounds.some((x) => x.track_key === selectedTrackKey)) ? 0 : -1}
                className={`eval-rail-row ${isSelected ? 'selected' : ''}${isChartHovered ? ' chart-hover' : ''}`}
                onMouseEnter={() => onHoverRound(r.track_key)}
                onMouseLeave={() => onHoverRound(null)}
                onClick={() => onSelectRound(r.track_key)}
                onKeyDown={(e) => handleRowKeyDown(e, idx)}
              >
                <span className="eval-rail-rd">
                  R{r.round_num !== null ? String(r.round_num).padStart(2, '0') : '--'}
                </span>
                <span style={{ minWidth: 0 }}>
                  <div className="eval-rail-gp">{shortGpName(r.display_name)}</div>
                  <div
                    className="eval-rail-sub"
                    title={`${r.pred_winner ? formatDriverName(r.pred_winner, 'full') : '-'} → ${r.actual_winner ? formatDriverName(r.actual_winner, 'full') : '-'}`}
                  >
                    {r.pred_winner ?? '-'} &rarr; {r.actual_winner ?? '-'} · MAE{' '}
                    {r.mae_expected !== null ? r.mae_expected.toFixed(2) : '-'}
                  </div>
                </span>
                <span className={`badge ${tag.cls}`}>{tag.label}</span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
});
