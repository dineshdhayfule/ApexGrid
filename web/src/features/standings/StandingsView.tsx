import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, TrendingUp, Trophy } from 'lucide-react';
import { api } from '../../shared/api/api';
import { getTeamColor } from '../../shared/utils/teams';
import {
  copyStandingsCardPng,
  copyTextToClipboard,
  downloadCsvFile,
  downloadStandingsCardPng,
  rowsToCsv,
  type StandingsExportOptions,
  type StandingsExportPreset,
} from '../../shared/utils/export';
import { ReliabilityAndMoversRow } from './ReliabilityAndMoversRow';
import { StandingsKpiStrip } from './StandingsKpiStrip';
import { TitleRaceChart, type ChartScope } from './TitleRaceChart';
import { StandingsTable } from './StandingsTable';
import { ConstructorH2H } from './ConstructorH2H';
import { PointsHeatmap } from './PointsHeatmap';
import {
  computeStandingsAnalytics,
  type SprintSortKey,
  type WccSortKey,
  type WdcSortKey,
} from './standingsAnalytics';
import { ariaSortFor, getPodiumColorVar } from '../../shared/utils/format';
import { useAnimatedNumber } from '../../shared/hooks/useAnimatedNumber';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { prefersReducedMotionNow } from '../../shared/hooks/useReducedMotion';
import { ErrorBanner } from '../../shared/components/ErrorBanner';
import { ExportPopoverPanel } from '../../shared/components/ExportPopoverPanel';
import { RoundStepper } from '../../shared/components/RoundStepper';
import { SeasonSelector } from '../../shared/components/SeasonSelector';
import type { RoundSummary, SeasonOverviewResponse } from '../../shared/api/types';

export type StandingsMode = 'full' | 'through';

interface StandingsViewProps {
  year: number;
  seasons?: number[];
  onYearChange: (year: number) => void;
  rounds?: RoundSummary[];
  selectedRound?: RoundSummary | null;
  onSelectRound?: (round: RoundSummary) => void;
  standingsMode?: StandingsMode;
  onStandingsModeChange?: (mode: StandingsMode) => void;
  boardTab?: 'wdc' | 'wcc' | 'sprint';
  onBoardTabChange?: (tab: 'wdc' | 'wcc' | 'sprint') => void;
  roundsError?: string | null;
  onRefreshArchive?: () => void;
}

export function StandingsView({
  year,
  seasons,
  onYearChange,
  rounds: calendarRounds = [],
  selectedRound = null,
  onSelectRound,
  standingsMode = 'full',
  onStandingsModeChange,
  boardTab: controlledBoardTab,
  onBoardTabChange,
  roundsError = null,
  onRefreshArchive,
}: StandingsViewProps) {
  const [overview, setOverview] = useState<SeasonOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [localBoardTab, setLocalBoardTab] = useState<'wdc' | 'wcc' | 'sprint'>(controlledBoardTab ?? 'wdc');
  const boardTab = controlledBoardTab ?? localBoardTab;
  const setBoardTab = (tab: 'wdc' | 'wcc' | 'sprint', keepIsolated = false) => {
    setLocalBoardTab(tab);
    onBoardTabChange?.(tab);
    if (tab === 'wdc' || tab === 'wcc') {
      setExportPreset(tab);
    }
    if (!keepIsolated) {
      setIsolatedKeys(new Set());
    }
  };
  const [copiedCsv, setCopiedCsv] = useState(false);
  const [downloadedCsv, setDownloadedCsv] = useState(false);
  const [exportPreset, setExportPreset] = useState<StandingsExportPreset>(
    boardTab === 'wcc' ? 'wcc' : 'wdc',
  );
  const [pngFeedback, setPngFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const pngTimerRef = useRef<number | null>(null);
  const downloadTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const boardTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const titleChartPanelRef = useRef<HTMLDivElement>(null);
  const [chartScope, setChartScope] = useState<ChartScope>('top6');
  const [isolatedKeys, setIsolatedKeys] = useState<Set<string>>(() => new Set());
  const [wdcSort, setWdcSort] = useState<{ key: WdcSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });
  const [wccSort, setWccSort] = useState<{ key: WccSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });
  const [sprintDrvSort, setSprintDrvSort] = useState<{ key: SprintSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });
  const [sprintTmSort, setSprintTmSort] = useState<{ key: SprintSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (downloadTimerRef.current !== null) window.clearTimeout(downloadTimerRef.current);
      if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    };
  }, []);

  const handleBoardTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const tabs: Array<'wdc' | 'wcc' | 'sprint'> = ['wdc', 'wcc', 'sprint'];
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    setBoardTab(tabs[nextIdx]);
    boardTabRefs.current[nextIdx]?.focus();
  };

  useEffect(() => {
    setIsolatedKeys(new Set());
  }, [year, standingsMode, selectedRound?.track_key]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api
      .evaluationSeasonOverview(year, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setOverview(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setOverview(null);
          setError(err instanceof Error ? err.message : 'Failed to load season standings');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [year, retryNonce]);

  const completedRounds = useMemo(
    () =>
      (overview?.rounds ?? []).filter((r) =>
        r.drivers.some((d) => d.actual_position != null),
      ),
    [overview],
  );

  const analytics = useMemo(() => {
    const rounds =
      standingsMode === 'through' && selectedRound
        ? completedRounds.filter((r) => (r.round_num ?? 0) <= selectedRound.round_number)
        : completedRounds;
    return computeStandingsAnalytics(rounds);
  }, [completedRounds, standingsMode, selectedRound]);

  const motionEnabled = useMotionEnabled();
  const roundIdx = selectedRound
    ? calendarRounds.findIndex((r) => r.track_key === selectedRound.track_key)
    : -1;
  const animWdcPts = useAnimatedNumber(analytics?.wdc[0]?.points ?? null, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });
  const animWccPts = useAnimatedNumber(analytics?.wcc[0]?.points ?? null, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });
  const animTopPoles = useAnimatedNumber(analytics?.poleLeader?.poles ?? null, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });
  const animTopGain = useAnimatedNumber(analytics?.topGainers[0]?.netGain ?? null, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });

  const sortRankedRows = <T, K extends keyof (T & { rank: number })>(
    items: T[],
    sort: { key: K; dir: 'asc' | 'desc' },
    stringKey: K,
  ): Array<T & { rank: number }> => {
    const ranked = items.map((item, i) => ({ ...item, rank: i + 1 }));
    ranked.sort((a, b) => {
      const av = a[sort.key] ?? (sort.key === stringKey ? '' : 999);
      const bv = b[sort.key] ?? (sort.key === stringKey ? '' : 999);
      const cmp =
        typeof av === 'string' && typeof bv === 'string'
          ? av.localeCompare(bv)
          : Number(av) - Number(bv);
      return sort.dir === 'asc' ? cmp : -cmp;
    });
    return ranked;
  };

  const sortedWdc = useMemo(
    () => (analytics ? sortRankedRows(analytics.wdc, wdcSort, 'abbr') : []),
    [analytics, wdcSort],
  );

  const sortedWcc = useMemo(
    () => (analytics ? sortRankedRows(analytics.wcc, wccSort, 'team') : []),
    [analytics, wccSort],
  );

  const sortedSprintWdc = useMemo(
    () =>
      analytics
        ? sortRankedRows(
            analytics.sprintWdc.map((d) => ({ ...d, name: d.abbr })),
            sprintDrvSort,
            'name',
          )
        : [],
    [analytics, sprintDrvSort],
  );

  const sortedSprintWcc = useMemo(
    () =>
      analytics
        ? sortRankedRows(
            analytics.sprintWcc.map((c) => ({ ...c, name: c.team })),
            sprintTmSort,
            'name',
          )
        : [],
    [analytics, sprintTmSort],
  );

  const toggleSortState = <K extends string>(
    setter: React.Dispatch<React.SetStateAction<{ key: K; dir: 'asc' | 'desc' }>>,
    key: NoInfer<K>,
    defaultAsc: boolean,
  ) => {
    setter((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: defaultAsc ? 'asc' : 'desc' },
    );
  };

  const canPrevRound = roundIdx > 0;
  const canNextRound = roundIdx >= 0 && roundIdx < calendarRounds.length - 1;
  const throughLabel = selectedRound
    ? `THROUGH R${String(selectedRound.round_number).padStart(2, '0')}`
    : 'THROUGH ROUND';

  const stepRound = (delta: -1 | 1) => {
    if (!onSelectRound || roundIdx < 0) return;
    const next = calendarRounds[roundIdx + delta];
    if (!next) return;
    onSelectRound(next);
    if (standingsMode !== 'through') onStandingsModeChange?.('through');
  };

  const scrollToTitleChart = () => {
    const reduced = prefersReducedMotionNow();
    window.requestAnimationFrame(() => {
      titleChartPanelRef.current?.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  };

  const buildCsvString = (sprintTarget: 'wdc' | 'wcc' = 'wdc'): string => {
    if (!analytics) return '';
    if (boardTab === 'wdc') {
      return rowsToCsv(
        ['Pos', 'Driver', 'Team', 'Points', 'Wins', 'Podiums', 'Poles', 'Top10', 'Best', 'DNF'],
        sortedWdc.map((d) => [
          d.rank,
          d.abbr,
          d.team,
          d.points,
          d.wins,
          d.podiums,
          d.poles,
          d.top10,
          d.bestFinish != null ? `P${d.bestFinish}` : '',
          d.dnfs,
        ]),
      );
    }
    if (boardTab === 'wcc') {
      return rowsToCsv(
        ['Pos', 'Constructor', 'Points', 'Wins', 'Podiums', 'Poles', 'DoublePoints', 'DNF'],
        sortedWcc.map((c) => [
          c.rank,
          c.team,
          c.points,
          c.wins,
          c.podiums,
          c.poles,
          c.doublePoints,
          c.dnfs,
        ]),
      );
    }
    if (sprintTarget === 'wcc') {
      return rowsToCsv(
        ['Pos', 'Constructor', 'SprintPoints', 'Wins', 'Podiums', 'Entries'],
        sortedSprintWcc.map((c) => [c.rank, c.team, c.points, c.wins, c.podiums, c.entries]),
      );
    }
    return rowsToCsv(
      ['Pos', 'Driver', 'Team', 'SprintPoints', 'Wins', 'Podiums', 'Entries'],
      sortedSprintWdc.map((d) => [d.rank, d.abbr, d.team, d.points, d.wins, d.podiums, d.entries]),
    );
  };

  const downloadCsvTarget = (sprintTarget: 'wdc' | 'wcc' = 'wdc') => {
    const csv = buildCsvString(sprintTarget);
    if (!csv) return;
    const suffix = boardTab === 'sprint' ? `sprint-${sprintTarget}` : boardTab;
    downloadCsvFile(`apexgrid-${year}-standings-${suffix}.csv`, csv);
    setDownloadedCsv(true);
    if (downloadTimerRef.current !== null) window.clearTimeout(downloadTimerRef.current);
    downloadTimerRef.current = window.setTimeout(() => {
      setDownloadedCsv(false);
      downloadTimerRef.current = null;
    }, 1800);
  };

  const handleDownloadCsv = () => downloadCsvTarget('wdc');
  const handleDownloadSprintWccCsv = () => downloadCsvTarget('wcc');

  const handleCopyCsv = async () => {
    const csv = buildCsvString();
    if (!csv) return;
    const ok = await copyTextToClipboard(csv);
    if (ok) {
      setCopiedCsv(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedCsv(false);
        copyTimerRef.current = null;
      }, 1800);
    }
  };

  const buildStandingsExportOpts = (): StandingsExportOptions | null => {
    if (!analytics) return null;
    const scopeLabel =
      standingsMode === 'through' && selectedRound
        ? throughLabel
        : `FULL SEASON`;
    if (exportPreset === 'wdc') {
      return {
        preset: 'wdc',
        year,
        scopeLabel,
        roundsCount: analytics.rounds.length,
        rows: analytics.wdc.slice(0, 10).map((d, i) => ({
          rank: i + 1,
          label: d.abbr,
          subLabel: d.team,
          teamColor: getTeamColor(d.team),
          points: d.points,
          wins: d.wins,
          podiums: d.podiums,
        })),
      };
    }
    if (exportPreset === 'wcc') {
      return {
        preset: 'wcc',
        year,
        scopeLabel,
        roundsCount: analytics.rounds.length,
        rows: analytics.wcc.slice(0, 10).map((c, i) => ({
          rank: i + 1,
          label: c.team,
          teamColor: getTeamColor(c.team),
          points: c.points,
          wins: c.wins,
          podiums: c.podiums,
        })),
      };
    }
    return {
      preset: 'h2h',
      year,
      scopeLabel,
      roundsCount: analytics.rounds.length,
      h2hRows: analytics.h2h.map((h) => ({
        team: h.team,
        teamColor: getTeamColor(h.team),
        driverA: h.driverA,
        driverB: h.driverB,
        ptsA: h.ptsA,
        ptsB: h.ptsB,
        qualiA: h.qualiA,
        qualiB: h.qualiB,
        raceA: h.raceA,
        raceB: h.raceB,
      })),
    };
  };

  const handleDownloadPng = () => {
    const opts = buildStandingsExportOpts();
    if (!opts) return;
    downloadStandingsCardPng(opts);
  };

  const handleCopyPng = async (): Promise<boolean> => {
    const opts = buildStandingsExportOpts();
    if (!opts) return false;
    const ok = await copyStandingsCardPng(opts);
    setPngFeedback(ok ? 'copied' : 'error');
    if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    pngTimerRef.current = window.setTimeout(() => {
      setPngFeedback('idle');
      pngTimerRef.current = null;
    }, 2200);
    return ok;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="view-heading-bar">
        <h1 className="view-h1">
          {year}{' '}
          {boardTab === 'wcc'
            ? "Constructors'"
            : boardTab === 'sprint'
              ? 'Sprint'
              : "Drivers'"}{' '}
          Championship Standings
        </h1>
    
      </div>

      {/* Top Bar */}
      <div className="panel">
        <div className="panel-body selector-bar-body">
          <div className="selector-controls-group">
            <SeasonSelector year={year} seasons={seasons} onChange={onYearChange} idPrefix="standings" />
            <div className="field">
              <div className="seg-control" role="tablist" aria-label="Championship standings type">
                <button
                  ref={(el) => { boardTabRefs.current[0] = el; }}
                  id="standings-tab-wdc"
                  type="button"
                  role="tab"
                  tabIndex={boardTab === 'wdc' ? 0 : -1}
                  aria-selected={boardTab === 'wdc'}
                  aria-controls="standings-panel"
                  className={`seg-btn ${boardTab === 'wdc' ? 'active' : ''}`}
                  onClick={() => setBoardTab('wdc')}
                  onKeyDown={(e) => handleBoardTabKeyDown(e, 0)}
                >
                  <span className="standings-tab-long">WDC (Drivers)</span>
                  <span className="standings-tab-short">WDC</span>
                </button>
                <button
                  ref={(el) => { boardTabRefs.current[1] = el; }}
                  id="standings-tab-wcc"
                  type="button"
                  role="tab"
                  tabIndex={boardTab === 'wcc' ? 0 : -1}
                  aria-selected={boardTab === 'wcc'}
                  aria-controls="standings-panel"
                  className={`seg-btn ${boardTab === 'wcc' ? 'active' : ''}`}
                  onClick={() => setBoardTab('wcc')}
                  onKeyDown={(e) => handleBoardTabKeyDown(e, 1)}
                >
                  <span className="standings-tab-long">WCC (Constructors)</span>
                  <span className="standings-tab-short">WCC</span>
                </button>
                <button
                  ref={(el) => { boardTabRefs.current[2] = el; }}
                  id="standings-tab-sprint"
                  type="button"
                  role="tab"
                  tabIndex={boardTab === 'sprint' ? 0 : -1}
                  aria-selected={boardTab === 'sprint'}
                  aria-controls="standings-panel"
                  className={`seg-btn ${boardTab === 'sprint' ? 'active' : ''}`}
                  onClick={() => setBoardTab('sprint')}
                  onKeyDown={(e) => handleBoardTabKeyDown(e, 2)}
                >
                  SPRINT
                </button>
              </div>
            </div>

            {calendarRounds.length > 0 && onStandingsModeChange && (
              <div className="field">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <div className="seg-control" role="group" aria-label="Standings round scope">
                    <button
                      type="button"
                      className={`seg-btn ${standingsMode === 'full' ? 'active' : ''}`}
                      aria-pressed={standingsMode === 'full'}
                      onClick={() => onStandingsModeChange('full')}
                    >
                      FULL SEASON
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${standingsMode === 'through' ? 'active' : ''}`}
                      aria-pressed={standingsMode === 'through'}
                      disabled={!selectedRound}
                      onClick={() => onStandingsModeChange('through')}
                    >
                      {throughLabel}
                    </button>
                  </div>
                  <RoundStepper
                    canPrev={canPrevRound}
                    canNext={canNextRound}
                    prevLabel="Previous round cutoff"
                    nextLabel="Next round cutoff"
                    onPrev={() => stepRound(-1)}
                    onNext={() => stepRound(1)}
                  />
                </div>
              </div>
            )}
          </div>

          {analytics && (
            <div className="selector-meta-group">
              <span className="badge mono selector-pill">
                {standingsMode === 'through' && selectedRound
                  ? `${analytics.rounds.length} ROUNDS · ${throughLabel}`
                  : `${analytics.rounds.length} ROUNDS COMPLETED`}
              </span>
            </div>
          )}
        </div>
      </div>

      {(error || roundsError) && (
        <ErrorBanner
          message={error || `Archive Error: ${roundsError}`}
          onRetry={() => {
            if (roundsError && onRefreshArchive) onRefreshArchive();
            setRetryNonce((n) => n + 1);
          }}
        />
      )}

      {loading && (
        <div className="view-skeleton" aria-live="polite" aria-busy="true">
          <div className="grid-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-card" />
            ))}
          </div>
          <div className="skeleton skeleton-card" style={{ height: 220 }} />
          <div className="panel">
            <div className="panel-body">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="skeleton skeleton-row" />
              ))}
            </div>
          </div>
        </div>
      )}

      {!loading && !error && !analytics && (
        <div className="panel">
          <div className="panel-body" style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: 32 }}>
            {standingsMode === 'through' && selectedRound
              ? `No completed post-race classifications through R${String(selectedRound.round_number).padStart(2, '0')} (${year}) yet.`
              : `No completed post-race classifications are available for season ${year} yet.`}
          </div>
        </div>
      )}

      {analytics && (
        <>
          {/* 4-Card Championship KPI Strip */}
          <StandingsKpiStrip
            boardTab={boardTab}
            analytics={analytics}
            animWdcPts={animWdcPts}
            animWccPts={animWccPts}
            animTopPoles={animTopPoles}
            animTopGain={animTopGain}
          />

          {/* Title Race Chart + Standings Table */}
          <div id="standings-panel" role="tabpanel" aria-labelledby={`standings-tab-${boardTab}`}>
          {boardTab === 'sprint' ? (
            <div className="grid-2">
              <div className="panel standings-table-panel">
                <div className="panel-header">
                  <span className="panel-title">
                    <Trophy size={13} color="var(--amber)" aria-hidden="true" />
                    Sprint Drivers' Standings ({year})
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`export-btn ${downloadedCsv ? 'copied' : ''}`}
                      disabled={analytics.sprintWdc.length === 0}
                      onClick={handleDownloadCsv}
                      title="Download Sprint drivers leaderboard as .csv file"
                    >
                      <Download size={11} aria-hidden="true" />
                      {downloadedCsv ? 'SAVED' : 'EXPORT CSV'}
                    </button>
                    <button
                      type="button"
                      className={`export-btn ${copiedCsv ? 'copied' : ''}`}
                      disabled={analytics.sprintWdc.length === 0}
                      onClick={handleCopyCsv}
                      title="Copy Sprint drivers leaderboard as CSV"
                    >
                      {copiedCsv ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                      {copiedCsv ? 'COPIED' : 'COPY CSV'}
                    </button>
                    <span className="badge mono">{analytics.sprintWdc.length} Drivers</span>
                  </div>
                </div>
                {analytics.sprintWdc.length === 0 ? (
                  <div className="panel-body" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 28 }}>
                    No Sprint race results in this scope.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="timing-table">
                      <thead>
                        <tr>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintDrvSort.key, sprintDrvSort.dir, 'rank')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintDrvSort, 'rank', true)}>Pos</button>
                          </th>
                          <th scope="col" aria-sort={ariaSortFor(sprintDrvSort.key, sprintDrvSort.dir, 'name')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintDrvSort, 'name', true)}>Driver</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintDrvSort.key, sprintDrvSort.dir, 'points')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintDrvSort, 'points', false)}>Pts</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintDrvSort.key, sprintDrvSort.dir, 'wins')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintDrvSort, 'wins', false)}>W</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintDrvSort.key, sprintDrvSort.dir, 'podiums')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintDrvSort, 'podiums', false)}>Pod</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintDrvSort.key, sprintDrvSort.dir, 'entries')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintDrvSort, 'entries', false)}>Entries</button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedSprintWdc.map((d) => {
                          const pos = d.rank;
                          const podiumCls = pos === 1 ? 'podium-p1' : pos === 2 ? 'podium-p2' : pos === 3 ? 'podium-p3' : '';
                          return (
                            <tr key={d.abbr} className={podiumCls}>
                              <td className="num mono" style={{ fontWeight: 700, color: pos <= 3 ? getPodiumColorVar(pos) : 'var(--text)' }}>
                                {pos}
                              </td>
                              <td>
                                <div className="driver-cell">
                                  <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 15 }} />
                                  <span className="driver-inline-cell">
                                    <span className="driver-abbr">{d.abbr}</span>
                                    <span className="driver-team-inline">{d.team}</span>
                                  </span>
                                </div>
                              </td>
                              <td className="num mono" style={{ fontWeight: 700, color: 'var(--ice)' }}>{d.points.toFixed(0)}</td>
                              <td className="num mono">{d.wins}</td>
                              <td className="num mono">{d.podiums}</td>
                              <td className="num mono">{d.entries}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="panel standings-table-panel">
                <div className="panel-header">
                  <span className="panel-title">
                    <Trophy size={13} color="var(--ice)" aria-hidden="true" />
                    Sprint Constructors' Standings ({year})
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button type="button" className="export-btn" onClick={handleDownloadSprintWccCsv} disabled={sortedSprintWcc.length === 0}>
                      CSV
                    </button>
                    <span className="badge mono">{analytics.sprintWcc.length} Teams</span>
                  </div>
                </div>
                {analytics.sprintWcc.length === 0 ? (
                  <div className="panel-body" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 28 }}>
                    No Sprint constructor results in this scope.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table className="timing-table">
                      <thead>
                        <tr>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintTmSort.key, sprintTmSort.dir, 'rank')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintTmSort, 'rank', true)}>Pos</button>
                          </th>
                          <th scope="col" aria-sort={ariaSortFor(sprintTmSort.key, sprintTmSort.dir, 'name')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintTmSort, 'name', true)}>Constructor</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintTmSort.key, sprintTmSort.dir, 'points')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintTmSort, 'points', false)}>Pts</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintTmSort.key, sprintTmSort.dir, 'wins')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintTmSort, 'wins', false)}>W</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintTmSort.key, sprintTmSort.dir, 'podiums')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintTmSort, 'podiums', false)}>Pod</button>
                          </th>
                          <th scope="col" className="num" aria-sort={ariaSortFor(sprintTmSort.key, sprintTmSort.dir, 'entries')}>
                            <button type="button" className="sort-btn" onClick={() => toggleSortState(setSprintTmSort, 'entries', false)}>Entries</button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedSprintWcc.map((c) => {
                          const pos = c.rank;
                          const podiumCls = pos === 1 ? 'podium-p1' : pos === 2 ? 'podium-p2' : pos === 3 ? 'podium-p3' : '';
                          return (
                            <tr key={c.team} className={podiumCls}>
                              <td className="num mono" style={{ fontWeight: 700, color: pos <= 3 ? getPodiumColorVar(pos) : 'var(--text)' }}>
                                {pos}
                              </td>
                              <td>
                                <div className="driver-cell">
                                  <span className="team-stripe" style={{ background: getTeamColor(c.team), height: 15 }} />
                                  <span style={{ fontWeight: 600 }}>{c.team}</span>
                                </div>
                              </td>
                              <td className="num mono" style={{ fontWeight: 700, color: 'var(--ice)' }}>{c.points.toFixed(0)}</td>
                              <td className="num mono">{c.wins}</td>
                              <td className="num mono">{c.podiums}</td>
                              <td className="num mono">{c.entries}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : (
          <div className="grid-2">
            {/* Title Race Chart */}
            <TitleRaceChart
              year={year}
              analytics={analytics}
              boardTab={boardTab}
              standingsMode={standingsMode}
              calendarRounds={calendarRounds}
              selectedRound={selectedRound}
              canPrevRound={canPrevRound}
              canNextRound={canNextRound}
              onStepRound={onSelectRound ? stepRound : undefined}
              chartScope={chartScope}
              onChartScopeChange={(sc) => {
                setChartScope(sc);
                setIsolatedKeys(new Set());
              }}
              isolatedKeys={isolatedKeys}
              onIsolatedKeysChange={setIsolatedKeys}
              panelRef={titleChartPanelRef}
            />

            {/* Standings Table */}
            <StandingsTable
              year={year}
              boardTab={boardTab === 'wcc' ? 'wcc' : 'wdc'}
              standingsMode={standingsMode}
              sortedWdc={sortedWdc}
              sortedWcc={sortedWcc}
              wdcSort={wdcSort}
              wccSort={wccSort}
              onToggleWdcSort={(key, defaultAsc) => toggleSortState(setWdcSort, key, defaultAsc)}
              onToggleWccSort={(key, defaultAsc) => toggleSortState(setWccSort, key, defaultAsc)}
              ariaSortFor={ariaSortFor}
              headerActions={
                <ExportPopoverPanel
                  triggerDisabled={!analytics}
                  triggerTitle="Open Standings PNG & CSV export options"
                  ariaLabel="Standings PNG and CSV export options"
                  presetGroupLabel="Standings export preset"
                  presets={[
                    { key: 'wdc', label: 'WDC Championship', meta: '1200×630 · Drivers Top 3 & Top 10' },
                    { key: 'wcc', label: 'WCC Championship', meta: '1200×630 · Constructors Top 3 & Top 10' },
                    { key: 'h2h', label: 'Teammate H2H', meta: '1200×1040 · Quali, Race & Points split' },
                  ]}
                  preset={exportPreset}
                  onPresetChange={setExportPreset}
                  pngFeedback={pngFeedback}
                  csvFeedback={copiedCsv ? 'copied' : downloadedCsv ? 'downloaded' : 'idle'}
                  onDownloadPng={handleDownloadPng}
                  onCopyPng={handleCopyPng}
                  onDownloadCsv={handleDownloadCsv}
                  onCopyCsv={() => {
                    void handleCopyCsv();
                  }}
                />
              }
            />
          </div>
          )}

          {/* Title Probability & Projected Final Standings (full-width below 2-col row) */}
          {(() => {
            if (boardTab === 'sprint') return null;
            const refRound =
              standingsMode === 'through' && selectedRound
                ? (completedRounds.find((r) => r.track_key === selectedRound.track_key) ??
                    completedRounds[completedRounds.length - 1] ??
                    null)
                : (completedRounds[completedRounds.length - 1] ?? null);
            const proj = refRound?.championship_projection;
            if (!proj || proj.remaining_rounds <= 0) return null;
            const isWcc = boardTab === 'wcc';
            const rows = isWcc ? proj.constructors.slice(0, 6) : proj.drivers.slice(0, 8);
            if (rows.length === 0) return null;
            return (
              <div className="panel standings-table-panel" style={{ marginTop: 14 }} aria-label="Championship trajectory projection">
                <div className="panel-header">
                  <span className="panel-title">
                    <TrendingUp size={13} color="var(--ice)" aria-hidden="true" />
                    Title Probability &amp; Projected Final Standings
                  </span>
                  <span className="badge mono">
                    {proj.remaining_rounds} ROUND{proj.remaining_rounds === 1 ? '' : 'S'} REMAINING · 10,000 MONTE CARLO DRAWS
                  </span>
                </div>
                <div className="table-wrap">
                  <table className="timing-table">
                    <thead>
                      <tr>
                        <th scope="col" className="num">Pos</th>
                        <th scope="col">{isWcc ? 'Constructor' : 'Driver'}</th>
                        <th scope="col" className="num">Current</th>
                        <th scope="col" className="num">Proj Mean</th>
                        <th scope="col" className="num">P10–P90 Band</th>
                        <th scope="col" style={{ minWidth: 160 }}>P(Champion)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((item, idx) => {
                        const key = 'abbr' in item ? String(item.abbr) : item.team;
                        const color = getTeamColor(item.team);
                        return (
                          <tr key={key}>
                            <td className="num mono" style={{ fontWeight: 700, color: idx < 3 ? getPodiumColorVar(idx + 1) : 'var(--text)' }}>
                              {idx + 1}
                            </td>
                            <td>
                              <div className="driver-cell">
                                <span className="team-stripe" style={{ background: color, height: 14 }} />
                                <strong className="driver-abbr">{key}</strong>
                                {'abbr' in item && (
                                  <span className="driver-team-inline">{item.team}</span>
                                )}
                              </div>
                            </td>
                            <td className="num mono">
                              {item.current_points.toFixed(0)}
                            </td>
                            <td className="num mono" style={{ color: 'var(--ice)', fontWeight: 700 }}>
                              {item.proj_points_mean.toFixed(1)}
                            </td>
                            <td className="num mono" style={{ color: 'var(--text-secondary)' }}>
                              {item.proj_p10.toFixed(0)}–{item.proj_p90.toFixed(0)}
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <div
                                  style={{
                                    flex: 1,
                                    height: 6,
                                    background: 'var(--surface-2)',
                                    borderRadius: 3,
                                    overflow: 'hidden',
                                  }}
                                >
                                  <div
                                    style={{
                                      width: `${Math.min(100, Math.max(0, item.title_prob))}%`,
                                      height: '100%',
                                      background: color,
                                    }}
                                  />
                                </div>
                                <span className="mono" style={{ fontSize: 11, fontWeight: 700, minWidth: 44, textAlign: 'right' }}>
                                  {item.title_prob.toFixed(1)}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
          </div>

          {/* Constructor Breakdown: Points Composition Stacked Bar & Teammate Head-to-Head */}
          <ConstructorH2H
            year={year}
            analytics={analytics}
            boardTab={boardTab}
            isolatedKeys={isolatedKeys}
            onToggleTeamIsolate={(team) => {
              if (boardTab !== 'wcc') {
                setBoardTab('wcc', true);
                setIsolatedKeys(new Set([team]));
                scrollToTitleChart();
                return;
              }
              setIsolatedKeys((prev) => {
                const next = new Set(prev);
                if (next.has(team)) next.delete(team);
                else next.add(team);
                return next;
              });
              scrollToTitleChart();
            }}
          />

          {/* Season Points Heatmap Matrix (Drivers × R01–R23, collapsible) */}
          <PointsHeatmap
            analytics={analytics}
            boardTab={boardTab}
            isolatedKeys={isolatedKeys}
            onIsolateDriver={(abbr) => {
              const rankIdx = analytics.wdc.findIndex((d) => d.abbr === abbr);
              const outsideScope =
                (chartScope === 'top6' && rankIdx >= 6) ||
                (chartScope === 'top10' && rankIdx >= 10) ||
                (chartScope === 'midfield' && rankIdx < 6);
              if (boardTab !== 'wdc' || outsideScope) {
                if (boardTab !== 'wdc') setBoardTab('wdc', true);
                if (outsideScope) setChartScope('all');
                setIsolatedKeys(new Set([abbr]));
                scrollToTitleChart();
                return;
              }
              setIsolatedKeys((prev) => {
                const next = new Set(prev);
                if (next.has(abbr)) next.delete(abbr);
                else next.add(abbr);
                return next;
              });
              scrollToTitleChart();
            }}
          />

          {/* Sunday Movers + Constructor Reliability */}
          <ReliabilityAndMoversRow year={year} analytics={analytics} />
        </>
      )}
    </div>
  );
}
