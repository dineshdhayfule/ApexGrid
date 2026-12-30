import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download, Flag, Pin, TrendingUp, Trophy, Users, X } from 'lucide-react';
import { api } from '../../shared/api/api';
import { getTeamColor } from '../../shared/utils/teams';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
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
import {
  computeStandingsAnalytics,
  type SprintSortKey,
  type WccSortKey,
  type WdcSortKey,
} from './standingsAnalytics';
import { ariaSortFor, getPodiumColorVar } from '../../shared/utils/format';
import { useAnimatedNumber } from '../../shared/hooks/useAnimatedNumber';
import { useSpring } from '../../shared/hooks/useSpring';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { useInView } from '../../shared/hooks/useInView';
import { prefersReducedMotionNow } from '../../shared/hooks/useReducedMotion';
import { ErrorBanner } from '../../shared/components/ErrorBanner';
import { ExportPopover } from '../../shared/components/ExportPopover';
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
  const setBoardTab = (tab: 'wdc' | 'wcc' | 'sprint') => {
    setLocalBoardTab(tab);
    onBoardTabChange?.(tab);
  };
  const [copiedCsv, setCopiedCsv] = useState(false);
  const [downloadedCsv, setDownloadedCsv] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPreset, setExportPreset] = useState<StandingsExportPreset>(
    boardTab === 'wcc' ? 'wcc' : 'wdc',
  );
  const [pngFeedback, setPngFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pngTimerRef = useRef<number | null>(null);
  const downloadTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const boardTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const titleChartPanelRef = useRef<HTMLDivElement | null>(null);
  const { isDriverPinned, isTeamPinned, isPinnedRow, togglePinDriver, togglePinTeam } = usePinnedFavorites();
  const [chartScope, setChartScope] = useState<'top6' | 'top10' | 'midfield' | 'all'>('top6');
  const [chartMetric, setChartMetric] = useState<'points' | 'positions'>('points');
  const [isolatedKeys, setIsolatedKeys] = useState<Set<string>>(() => new Set());
  const [hoveredSeriesKey, setHoveredSeriesKey] = useState<string | null>(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [teamBreakdownTab, setTeamBreakdownTab] = useState<'composition' | 'h2h'>('h2h');
  const [titleHoverIdx, setTitleHoverIdx] = useState<number | null>(null);
  const [heatmapHover, setHeatmapHover] = useState<{ row: string; col: number; tip: string } | null>(null);
  const [wdcSort, setWdcSort] = useState<{ key: WdcSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });
  const [wccSort, setWccSort] = useState<{ key: WccSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });
  const [sprintDrvSort, setSprintDrvSort] = useState<{ key: SprintSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });
  const [sprintTmSort, setSprintTmSort] = useState<{ key: SprintSortKey; dir: 'asc' | 'desc' }>({ key: 'points', dir: 'desc' });
  const hasMountedCompRef = useRef(false);
  const preserveIsolatedOnSwitchRef = useRef(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (downloadTimerRef.current !== null) window.clearTimeout(downloadTimerRef.current);
      if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (boardTab === 'wdc' || boardTab === 'wcc') {
      setExportPreset(boardTab);
    }
  }, [boardTab]);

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
    if (preserveIsolatedOnSwitchRef.current) {
      preserveIsolatedOnSwitchRef.current = false;
      return;
    }
    setIsolatedKeys(new Set());
  }, [boardTab, chartScope, year, standingsMode, selectedRound?.track_key]);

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

  const chartSeries = useMemo(() => {
    if (!analytics) return null;
    const rounds = analytics.rounds;
    const fullList = boardTab === 'wcc' ? analytics.wcc : analytics.wdc;
    const totalCount = fullList.length;

    // Compute per-round championship rank (1..N) across the full standings list
    const rankMap = new Map<string, number[]>();
    fullList.forEach((item) => {
      const key = 'abbr' in item ? item.abbr : item.team;
      rankMap.set(key, new Array(rounds.length).fill(totalCount));
    });
    for (let rIdx = 0; rIdx < rounds.length; rIdx++) {
      const sorted = [...fullList]
        .map((item, finalIdx) => ({
          key: 'abbr' in item ? item.abbr : item.team,
          pts: item.cumPoints[rIdx] ?? 0,
          finalIdx,
        }))
        .sort((a, b) => b.pts - a.pts || a.finalIdx - b.finalIdx);
      sorted.forEach((entry, posIdx) => {
        const arr = rankMap.get(entry.key);
        if (arr) arr[rIdx] = posIdx + 1;
      });
    }

    const wdcSlice =
      chartScope === 'top6'
        ? analytics.wdc.slice(0, 6)
        : chartScope === 'top10'
          ? analytics.wdc.slice(0, 10)
          : chartScope === 'midfield'
            ? analytics.wdc.slice(6)
            : analytics.wdc;

    const entries =
      boardTab === 'wcc'
        ? analytics.wcc.map((c, idx) => ({
            key: c.team,
            team: c.team,
            label: `${c.team} (${c.points})`,
            points: c.cumPoints,
            ranks: rankMap.get(c.team) ?? [],
            featured: idx < 5,
          }))
        : wdcSlice.map((d, idx) => ({
            key: d.abbr,
            team: d.team,
            label: `${d.abbr} (${d.points})`,
            points: d.cumPoints,
            ranks: rankMap.get(d.abbr) ?? [],
            featured: idx < 6,
          }));

    const seenTeam = new Set<string>();
    const styled = entries.map((e) => {
      const dashed = boardTab !== 'wcc' && seenTeam.has(e.team);
      seenTeam.add(e.team);
      return {
        ...e,
        color: getTeamColor(e.team),
        dashed,
      };
    });

    const activeForScale =
      isolatedKeys.size > 0 ? styled.filter((s) => isolatedKeys.has(s.key)) : styled;
    const scalePool = activeForScale.length > 0 ? activeForScale : styled;
    const maxPts = Math.max(10, ...scalePool.flatMap((s) => s.points));
    return { rounds, series: styled, maxPts, totalCount };
  }, [analytics, boardTab, chartScope, isolatedKeys]);

  const motionEnabled = useMotionEnabled();
  const { ref: titleChartViewRef, inView: titleChartInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
  const { ref: compViewRef, inView: compInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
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

  const titleCrosshairTargetX = useMemo(() => {
    if (titleHoverIdx === null || !chartSeries) return null;
    const n = chartSeries.rounds.length;
    const padL = 38;
    const padR = 14;
    const plotW = 680 - padL - padR;
    return padL + (n > 1 ? (titleHoverIdx / (n - 1)) * plotW : plotW / 2);
  }, [titleHoverIdx, chartSeries]);
  const springTitleX = useSpring(titleCrosshairTargetX, { stiffness: 420, damping: 34, precision: 0.25, enabled: motionEnabled && titleChartInView });

  useEffect(() => {
    if (analytics && !hasMountedCompRef.current) {
      hasMountedCompRef.current = true;
    }
  }, [analytics]);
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
    setExportOpen(false);
  };

  const handleCopyPng = async () => {
    const opts = buildStandingsExportOpts();
    if (!opts) return;
    const ok = await copyStandingsCardPng(opts);
    setPngFeedback(ok ? 'copied' : 'error');
    if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    pngTimerRef.current = window.setTimeout(() => {
      setPngFeedback('idle');
      pngTimerRef.current = null;
    }, 2200);
    if (ok) setExportOpen(false);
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
        <div className="grid-4" aria-live="polite" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton skeleton-card" />
          ))}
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
            {chartSeries && (
              <div ref={titleChartPanelRef} className="panel standings-chart-panel">
                <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <span className="panel-title">
                    <TrendingUp size={13} color="var(--ice)" aria-hidden="true" />
                    {boardTab === 'wdc' ? 'WDC Title Race' : 'WCC Title Race'}
                  </span>
                  {calendarRounds.length > 0 && onSelectRound && (
                    <div className="standings-chart-mobile-stepper" aria-label="Step title race round cutoff">
                      <RoundStepper
                        canPrev={canPrevRound}
                        canNext={canNextRound}
                        onPrev={() => stepRound(-1)}
                        onNext={() => stepRound(1)}
                      />
                      <span className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)', minWidth: 34, textAlign: 'center' }}>
                        {standingsMode === 'through' && selectedRound
                          ? `R${String(selectedRound.round_number).padStart(2, '0')}`
                          : 'ALL'}
                      </span>
                    </div>
                  )}
                  <div className="standings-chart-controls" data-scroll-container>
                    <div className="seg-control" role="group" aria-label="Chart metric mode">
                      {(['points', 'positions'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`seg-btn ${chartMetric === m ? 'active' : ''}`}
                          style={{ padding: '3px 8px', fontSize: 10 }}
                          aria-pressed={chartMetric === m}
                          onClick={() => setChartMetric(m)}
                        >
                          {m === 'points' ? 'POINTS' : 'POSITIONS'}
                        </button>
                      ))}
                    </div>
                    {boardTab === 'wdc' && (
                      <div className="seg-control" role="group" aria-label="Title race chart driver scope">
                        {(
                          [
                            'top6',
                            'top10',
                            ...(analytics.wdc.length > 6 ? (['midfield'] as const) : []),
                            'all',
                          ] as const
                        ).map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            className={`seg-btn ${chartScope === sc ? 'active' : ''}`}
                            style={{ padding: '3px 8px', fontSize: 10 }}
                            aria-pressed={chartScope === sc}
                            onClick={() => setChartScope(sc)}
                          >
                            {sc === 'top6'
                              ? 'TOP 6'
                              : sc === 'top10'
                                ? 'TOP 10'
                                : sc === 'midfield'
                                  ? 'P7+'
                                  : `ALL (${analytics.wdc.length})`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="standings-chart-legend mono" role="group" aria-label="Toggle series visibility">
                  {chartSeries.rounds.length > 0 && (() => {
                    const idx =
                      titleHoverIdx != null && titleHoverIdx >= 0 && titleHoverIdx < chartSeries.rounds.length
                        ? titleHoverIdx
                        : chartSeries.rounds.length - 1;
                    const r = chartSeries.rounds[idx];
                    return (
                      <span
                        className={`standings-legend-round-pill${titleHoverIdx != null ? ' is-scrubbing' : ''}`}
                        aria-live="polite"
                      >
                        R{String(r.round_num ?? idx + 1).padStart(2, '0')} · {r.display_name}
                      </span>
                    );
                  })()}
                  {(() => {
                    const nRounds = chartSeries.rounds.length;
                    const idx =
                      titleHoverIdx != null && titleHoverIdx >= 0 && titleHoverIdx < nRounds
                        ? titleHoverIdx
                        : nRounds > 0
                          ? nRounds - 1
                          : -1;
                    const isPos = chartMetric === 'positions';
                    const ordered = idx >= 0
                      ? [...chartSeries.series].sort((a, b) =>
                          isPos ? a.ranks[idx] - b.ranks[idx] : b.points[idx] - a.points[idx],
                        )
                      : chartSeries.series;
                    return ordered.map((s) => {
                      const isActive = isolatedKeys.size === 0 || isolatedKeys.has(s.key);
                      const isIsolated = isolatedKeys.has(s.key);
                      const isScrub = titleHoverIdx != null && idx >= 0;
                      const val = idx >= 0 ? (isPos ? s.ranks[idx] : s.points[idx]) : null;
                      const prev = !isPos && idx > 0 ? s.points[idx - 1] : 0;
                      const delta = !isPos && idx >= 0 && val != null ? Math.max(0, val - prev) : 0;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          className={`standings-legend-btn mono ${!isActive ? 'dimmed' : ''} ${isIsolated ? 'isolated' : ''} ${isScrub ? 'is-scrubbing' : ''}`}
                          aria-pressed={isIsolated}
                          title={isIsolated ? `Show all or remove ${s.key}` : `Isolate ${s.key}`}
                          onMouseEnter={() => setHoveredSeriesKey(s.key)}
                          onMouseLeave={() => setHoveredSeriesKey(null)}
                          onFocus={() => setHoveredSeriesKey(s.key)}
                          onBlur={() => setHoveredSeriesKey(null)}
                          onClick={() => {
                            setIsolatedKeys((prevSet) => {
                              const next = new Set(prevSet);
                              if (next.has(s.key)) {
                                next.delete(s.key);
                              } else {
                                next.add(s.key);
                              }
                              return next;
                            });
                          }}
                        >
                          <i
                            style={{
                              width: 10,
                              height: s.dashed ? 0 : 2.5,
                              borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                              background: s.dashed ? undefined : s.color,
                              display: 'inline-block',
                            }}
                          />
                          <span>
                            {s.key}{' '}
                            {val != null ? (isPos ? `P${val}` : `(${val.toFixed(0)})`) : ''}
                          </span>
                          {!isPos && delta > 0 && isScrub && (
                            <span className="standings-legend-delta">+{delta.toFixed(0)}</span>
                          )}
                        </button>
                      );
                    });
                  })()}
                  {isolatedKeys.size > 0 && (
                    <button
                      type="button"
                      className="standings-legend-reset mono"
                      onClick={() => setIsolatedKeys(new Set())}
                    >
                      RESET
                    </button>
                  )}
                </div>
                <div className="panel-body standings-chart-body">
                  {(() => {
                    const W = 680;
                    const H = 250;
                    const padL = 38;
                    const padR = 14;
                    const padT = 12;
                    const padB = 24;
                    const plotW = W - padL - padR;
                    const plotH = H - padT - padB;
                    const n = chartSeries.rounds.length;
                    const xFor = (i: number) => padL + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
                    const isPosMode = chartMetric === 'positions';
                    const totalRank = Math.max(2, chartSeries.totalCount);
                    const yForPts = (pts: number) => padT + plotH - (pts / chartSeries.maxPts) * plotH;
                    const yForRank = (rank: number) =>
                      padT + ((rank - 1) / (totalRank - 1)) * plotH;
                    const ticks = isPosMode
                      ? [1, Math.round((1 + totalRank) / 2), totalRank]
                      : [0, Math.round(chartSeries.maxPts * 0.5), Math.round(chartSeries.maxPts)];

                    const handleTitleMove = (e: React.MouseEvent<SVGSVGElement>) => {
                      if (n === 0) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0) return;
                      const svgX = ((e.clientX - rect.left) / rect.width) * W;
                      const frac = n > 1 ? (svgX - padL) / plotW : 0;
                      const idx = Math.max(0, Math.min(n - 1, Math.round(frac * Math.max(1, n - 1))));
                      setTitleHoverIdx(idx);
                    };

                    const handleTitleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
                      if (n === 0) return;
                      if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        setTitleHoverIdx((cur) => (cur == null ? 0 : Math.min(n - 1, cur + 1)));
                      } else if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        setTitleHoverIdx((cur) => (cur == null ? n - 1 : Math.max(0, cur - 1)));
                      } else if (e.key === 'Escape') {
                        setTitleHoverIdx(null);
                      }
                    };

                    return (
                      <div ref={titleChartViewRef} className="standings-title-chart-wrap">
                        <div className="eval-chart-scroll">
                          <svg
                            className="eval-chart-svg svg-focus-target"
                            viewBox={`0 0 ${W} ${H}`}
                            tabIndex={0}
                            role="img"
                            aria-label={`${year} ${boardTab.toUpperCase()} ${isPosMode ? 'championship position progression' : 'cumulative points progression'}. Use left and right arrow keys to scrub rounds.`}
                            onMouseMove={handleTitleMove}
                            onMouseLeave={() => setTitleHoverIdx(null)}
                            onKeyDown={handleTitleKeyDown}
                            onBlur={() => setTitleHoverIdx(null)}
                          >
                            {ticks.map((t) => {
                              const y = isPosMode ? yForRank(t) : yForPts(t);
                              return (
                                <g key={t}>
                                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--svg-grid)" strokeWidth="1" />
                                  <text
                                    x={padL - 6}
                                    y={y + 3}
                                    textAnchor="end"
                                    fill="var(--svg-axis)"
                                    fontFamily="var(--font-mono)"
                                    fontSize="9.5"
                                    style={{ fontVariantNumeric: 'tabular-nums' }}
                                  >
                                    {isPosMode ? `P${t}` : t}
                                  </text>
                                </g>
                              );
                            })}
                            {titleHoverIdx != null && (
                              <line
                                x1={0}
                                y1={padT}
                                x2={0}
                                y2={H - padB}
                                stroke="var(--ice)"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                                opacity="0.55"
                                pointerEvents="none"
                                style={{
                                  transform: `translateX(${springTitleX ?? xFor(titleHoverIdx)}px)`,
                                }}
                              />
                            )}
                            {chartSeries.series.map((s) => {
                              const isActive = isolatedKeys.size === 0 || isolatedKeys.has(s.key);
                              const isFocusedHover = hoveredSeriesKey === s.key;
                              const vals = isPosMode ? s.ranks : s.points;
                              const pts = vals
                                .map((val, i) => `${xFor(i).toFixed(1)},${(isPosMode ? yForRank(val) : yForPts(val)).toFixed(1)}`)
                                .join(' ');
                              const strokeWidth = isFocusedHover
                                ? '2.8'
                                : isolatedKeys.size > 0
                                  ? isActive
                                    ? '2.4'
                                    : '1'
                                  : s.featured
                                    ? '2'
                                    : '1.3';
                              const opacity = hoveredSeriesKey
                                ? isFocusedHover
                                  ? '1'
                                  : '0.12'
                                : isolatedKeys.size > 0
                                  ? isActive
                                    ? '1'
                                    : '0.14'
                                  : s.featured
                                    ? '1'
                                    : '0.45';
                              return (
                                <g
                                  key={s.key}
                                  onMouseEnter={() => setHoveredSeriesKey(s.key)}
                                  onMouseLeave={() => setHoveredSeriesKey((cur) => (cur === s.key ? null : cur))}
                                >
                                  <polyline
                                    key={`${boardTab}-${chartScope}-${chartMetric}-${s.key}`}
                                    className={`title-race-series${titleChartInView ? ' apex-line-draw' : ''}`}
                                    pathLength={1}
                                    fill="none"
                                    stroke={s.color}
                                    strokeWidth={strokeWidth}
                                    opacity={opacity}
                                    strokeDasharray={s.dashed ? '5 3' : undefined}
                                    points={pts}
                                  />
                                  {titleHoverIdx != null && isActive && vals[titleHoverIdx] != null && (
                                    <circle
                                      cx={xFor(titleHoverIdx)}
                                      cy={isPosMode ? yForRank(vals[titleHoverIdx]) : yForPts(vals[titleHoverIdx])}
                                      r="3.5"
                                      fill={s.color}
                                      stroke="var(--bg)"
                                      strokeWidth="1.2"
                                      pointerEvents="none"
                                    />
                                  )}
                                </g>
                              );
                            })}
                            {chartSeries.rounds.map((r, i) => {
                              if (i % 2 !== 0 && i !== n - 1) return null;
                              const rd = r.round_num !== null ? String(r.round_num).padStart(2, '0') : String(i + 1).padStart(2, '0');
                              return (
                                <text
                                  key={r.track_key}
                                  x={xFor(i)}
                                  y={H - 6}
                                  textAnchor="middle"
                                  fill={titleHoverIdx === i ? 'var(--ice)' : 'var(--svg-axis)'}
                                  fontFamily="var(--font-mono)"
                                  fontSize="9.5"
                                  fontWeight={titleHoverIdx === i ? '700' : '400'}
                                  style={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  R{rd}
                                </text>
                              );
                            })}
                          </svg>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Docked Gap-to-Leader Strip */}
                  {(() => {
                    const list = boardTab === 'wdc' ? analytics.wdc : analytics.wcc;
                    const leaderPts = list[0]?.points ?? 0;
                    const chasers = list.slice(1, 5);
                    if (chasers.length === 0) return null;
                    return (
                      <div className="standings-gap-strip mono">
                        <span style={{ color: 'var(--text-muted)' }}>GAP TO P1:</span>
                        {chasers.map((c, idx) => {
                          const label = 'abbr' in c ? c.abbr : c.team;
                          const gap = leaderPts - c.points;
                          return (
                            <span key={label} style={{ color: 'var(--text-secondary)' }}>
                              P{idx + 2} <strong style={{ color: 'var(--text)' }}>{label}</strong>{' '}
                              <span style={{ color: gap === 0 ? 'var(--ice)' : 'var(--amber)' }}>-{gap.toFixed(0)}</span>
                            </span>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Standings Table */}
            <div className="panel standings-table-panel">
              <div className="panel-header">
                <span className="panel-title">
                  <Trophy size={13} color="var(--amber)" aria-hidden="true" />
                  {boardTab === 'wdc' ? `Drivers' Championship (${year})` : `Constructors' Championship (${year})`}
                </span>
                <div className="standings-table-actions">
                  <div className="pred-export-wrap">
                    <button
                      ref={exportTriggerRef}
                      type="button"
                      className={`export-btn ${pngFeedback === 'copied' || copiedCsv || downloadedCsv ? 'copied' : ''}`}
                      disabled={!analytics}
                      aria-expanded={exportOpen}
                      aria-haspopup="dialog"
                      onClick={() => setExportOpen((v) => !v)}
                      title="Open Standings PNG & CSV export options"
                    >
                      {pngFeedback === 'copied' || copiedCsv ? <Check size={11} aria-hidden="true" /> : <Download size={11} aria-hidden="true" />}
                      {pngFeedback === 'copied'
                        ? 'COPIED PNG'
                        : copiedCsv
                          ? 'COPIED CSV'
                          : downloadedCsv
                            ? 'SAVED CSV'
                            : 'EXPORT'}
                      <ChevronDown size={11} aria-hidden="true" />
                    </button>

                    <ExportPopover
                      open={exportOpen}
                      onClose={() => setExportOpen(false)}
                      triggerRef={exportTriggerRef}
                      ariaLabel="Standings PNG and CSV export options"
                    >
                        <div className="pred-export-pop-head">
                          <span>Export &amp; Share</span>
                          <button
                            type="button"
                            className="pred-export-close"
                            aria-label="Close export menu"
                            onClick={() => {
                              setExportOpen(false);
                              exportTriggerRef.current?.focus();
                            }}
                          >
                            <X size={13} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="pred-export-presets" role="radiogroup" aria-label="Standings export preset">
                          {(
                            [
                              { key: 'wdc', label: 'WDC Championship', meta: '1200×630 · Drivers Top 3 & Top 10' },
                              { key: 'wcc', label: 'WCC Championship', meta: '1200×630 · Constructors Top 3 & Top 10' },
                              { key: 'h2h', label: 'Teammate H2H', meta: '1200×1040 · Quali, Race & Points split' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              role="radio"
                              aria-checked={exportPreset === opt.key}
                              className={`pred-export-preset${exportPreset === opt.key ? ' active' : ''}`}
                              onClick={() => setExportPreset(opt.key)}
                            >
                              <span className="pred-export-radio" aria-hidden="true" />
                              <span className="pred-export-preset-copy">
                                <strong>{opt.label}</strong>
                                <small>{opt.meta}</small>
                              </span>
                            </button>
                          ))}
                        </div>

                        {pngFeedback === 'error' && (
                          <div className="pred-export-err" role="status">
                            Image clipboard blocked — use Download PNG.
                          </div>
                        )}

                        <div className="pred-export-actions">
                          <button
                            type="button"
                            className="pred-export-btn-primary"
                            onClick={handleDownloadPng}
                          >
                            <Download size={12} aria-hidden="true" />
                            Download PNG
                          </button>
                          <button
                            type="button"
                            className="pred-export-btn-secondary"
                            onClick={handleCopyPng}
                          >
                            <Copy size={12} aria-hidden="true" />
                            Copy Image
                          </button>
                        </div>

                        <div className="pred-export-actions">
                          <button
                            type="button"
                            className="pred-export-btn-secondary"
                            onClick={() => {
                              handleDownloadCsv();
                              setExportOpen(false);
                            }}
                          >
                            <Download size={12} aria-hidden="true" />
                            {downloadedCsv ? 'Saved CSV' : 'Download CSV'}
                          </button>
                          <button
                            type="button"
                            className="pred-export-btn-secondary"
                            onClick={async () => {
                              await handleCopyCsv();
                              setExportOpen(false);
                            }}
                          >
                            {copiedCsv ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                            {copiedCsv ? 'Copied CSV' : 'Copy CSV'}
                          </button>
                        </div>
                    </ExportPopover>
                  </div>
                  <span className="badge mono">
                    {boardTab === 'wdc' ? `${analytics.wdc.length} Drivers` : `${analytics.wcc.length} Teams`}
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
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'rank', true)}>Pos</button>
                        </th>
                        <th scope="col" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'abbr')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'abbr', true)}>Driver</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'points')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'points', false)}>Pts</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'wins')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'wins', false)}>W</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'podiums')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'podiums', false)}>Pod</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'poles')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'poles', false)}>Pole</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'top10')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'top10', false)}>T10</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'bestFinish')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'bestFinish', true)}>Best</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wdcSort.key, wdcSort.dir, 'dnfs')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWdcSort, 'dnfs', true)}>DNF</button>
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
                                  aria-label={isDriverPinned(d.abbr) ? `Unpin ${d.abbr}` : `Pin ${d.abbr}`}
                                  title={isDriverPinned(d.abbr) ? `Unpin ${d.abbr}` : `Pin ${d.abbr}`}
                                  onClick={() => togglePinDriver(d.abbr)}
                                >
                                  <Pin size={11} aria-hidden="true" />
                                </button>
                                <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 15 }} />
                                <span className="driver-inline-cell">
                                  <span className="driver-abbr">{d.abbr}</span>
                                  <span className="driver-team-inline">{d.team}</span>
                                </span>
                              </div>
                            </td>
                            <td className="num mono" style={{ fontWeight: 700, color: 'var(--ice)' }}>
                              {d.points.toFixed(0)}
                            </td>
                            <td className="num mono">{d.wins}</td>
                            <td className="num mono">{d.podiums}</td>
                            <td className="num mono">{d.poles}</td>
                            <td className="num mono">{d.top10}</td>
                            <td className="num mono">{d.bestFinish != null ? `P${d.bestFinish}` : '—'}</td>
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
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'rank', true)}>Pos</button>
                        </th>
                        <th scope="col" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'team')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'team', true)}>Constructor</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'points')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'points', false)}>Pts</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'wins')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'wins', false)}>W</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'podiums')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'podiums', false)}>Pod</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'poles')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'poles', false)}>Pole</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'doublePoints')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'doublePoints', false)}>2×Pts</button>
                        </th>
                        <th scope="col" className="num" aria-sort={ariaSortFor(wccSort.key, wccSort.dir, 'dnfs')}>
                          <button type="button" className="sort-btn" onClick={() => toggleSortState(setWccSort, 'dnfs', true)}>DNF</button>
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
                            <td className="num mono" style={{ fontWeight: 700, color: 'var(--ice)' }}>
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
                    {(() => {
                      const maxTeamPts = Math.max(1, ...analytics.teamCompositions.map((c) => c.total));
                      return analytics.teamCompositions.map((c, cIdx) => {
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
                            onClick={() => {
                              if (boardTab !== 'wcc') {
                                preserveIsolatedOnSwitchRef.current = true;
                                setBoardTab('wcc');
                                setIsolatedKeys(new Set([c.team]));
                                scrollToTitleChart();
                                return;
                              }
                              setIsolatedKeys((prev) => {
                                const next = new Set(prev);
                                if (next.has(c.team)) next.delete(c.team);
                                else next.add(c.team);
                                return next;
                              });
                              scrollToTitleChart();
                            }}
                          >
                            <div className="standings-comp-team">
                              <span className="team-stripe" style={{ background: getTeamColor(c.team), height: 12 }} />
                              <span style={{ fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {c.team}
                              </span>
                            </div>
                            <div className="standings-comp-track" aria-label={tipText}>
                              <div
                                className={`standings-comp-bar${compInView && !hasMountedCompRef.current ? ' eval-bar-grow-x' : ''}`}
                                style={{
                                  width: `${wTotal}%`,
                                  animationDelay: !hasMountedCompRef.current ? `${Math.min(cIdx, 10) * 30}ms` : undefined,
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
                      });
                    })()}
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

          {/* Season Points Heatmap Matrix (Drivers × R01–R23, collapsible) */}
          <div className="panel">
            <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span className="panel-title">
                <Flag size={13} color="var(--amber)" aria-hidden="true" />
                Season Points Heatmap ({analytics.heatmapRows.length} Drivers × {analytics.rounds.length} Rounds)
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="badge mono">S = Sprint · Red = DNF/DNS</span>
                <button
                  type="button"
                  className={`btn-markings ${showHeatmap ? 'active' : ''}`}
                  aria-expanded={showHeatmap}
                  aria-controls="standings-heatmap-collapse"
                  onClick={() => setShowHeatmap((v) => !v)}
                >
                  {showHeatmap ? 'HIDE MATRIX' : 'SHOW MATRIX'}
                </button>
              </div>
            </div>
            {showHeatmap && (
              <div id="standings-heatmap-collapse" className="pred-detail-collapse">
                <div className="chart-tooltip-host">
                  {heatmapHover && (
                    <div className="chart-tooltip mono" role="tooltip" style={{ right: 12, top: 6, zIndex: 20 }}>
                      <span>{heatmapHover.row} · R{String(analytics.rounds[heatmapHover.col]?.round_num ?? heatmapHover.col + 1).padStart(2, '0')}</span>
                      <span className="chart-tooltip-sub">{heatmapHover.tip}</span>
                    </div>
                  )}
                  <div className="table-wrap standings-heatmap-wrap">
                <table
                  className="standings-heatmap-table mono"
                  onMouseLeave={() => setHeatmapHover(null)}
                >
                  <thead>
                    <tr>
                      <th scope="col" className="sticky-col">Driver</th>
                      {analytics.rounds.map((r, i) => {
                        const rd = r.round_num ?? i + 1;
                        const isSprint = analytics.sprintRoundSet.has(rd);
                        return (
                          <th
                            key={r.track_key}
                            scope="col"
                            className={heatmapHover?.col === i ? 'heatmap-col-hover' : undefined}
                            title={`${r.display_name}${isSprint ? ' (Sprint)' : ''}`}
                          >
                            R{String(rd).padStart(2, '0')}
                            {isSprint && <span className="heatmap-sprint-tag">S</span>}
                          </th>
                        );
                      })}
                      <th scope="col" className="num">PTS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.heatmapRows.map((row) => {
                      const hasSwap = row.teams.length > 1;
                      const isRowIsolated = boardTab === 'wdc' && isolatedKeys.has(row.abbr);
                      const isRowPinned = isPinnedRow(row.abbr, row.team);
                      const isRowHovered = heatmapHover?.row === row.abbr;
                      const rowCls = [
                        isRowIsolated ? 'heatmap-row-active' : '',
                        isRowPinned ? 'heatmap-row-pinned' : '',
                        isRowHovered ? 'heatmap-row-hover' : '',
                      ]
                        .filter(Boolean)
                        .join(' ');
                      return (
                        <tr key={row.abbr} className={rowCls || undefined}>
                          <td className="sticky-col">
                            <button
                              type="button"
                              className={`heatmap-driver-btn mono ${isRowIsolated ? 'active' : ''}`}
                              aria-pressed={isRowIsolated}
                              title={`Isolate ${row.abbr} in Title Race chart`}
                              onClick={() => {
                                const rankIdx = analytics.wdc.findIndex((d) => d.abbr === row.abbr);
                                const outsideScope =
                                  (chartScope === 'top6' && rankIdx >= 6) ||
                                  (chartScope === 'top10' && rankIdx >= 10) ||
                                  (chartScope === 'midfield' && rankIdx < 6);
                                if (boardTab !== 'wdc' || outsideScope) {
                                  preserveIsolatedOnSwitchRef.current = true;
                                  if (boardTab !== 'wdc') setBoardTab('wdc');
                                  if (outsideScope) setChartScope('all');
                                  setIsolatedKeys(new Set([row.abbr]));
                                  scrollToTitleChart();
                                  return;
                                }
                                setIsolatedKeys((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(row.abbr)) next.delete(row.abbr);
                                  else next.add(row.abbr);
                                  return next;
                                });
                                scrollToTitleChart();
                              }}
                            >
                              <span className="team-stripe" style={{ background: getTeamColor(row.team), height: 11 }} />
                              <strong>{row.abbr}</strong>
                              {hasSwap && (
                                <span
                                  className="heatmap-swap-badge"
                                  title={`Team swap: ${row.teams.join(' → ')}`}
                                >
                                  SWAP
                                </span>
                              )}
                            </button>
                          </td>
                          {analytics.rounds.map((r, rIdx) => {
                            const cell = row.cells[rIdx];
                            if (!cell) {
                              const emptyTip = `${row.abbr} did not enter R${r.round_num ?? rIdx + 1}`;
                              return (
                                <td
                                  key={r.track_key}
                                  role="button"
                                  tabIndex={0}
                                  className={`heatmap-cell heatmap-empty${heatmapHover?.row === row.abbr && heatmapHover?.col === rIdx ? ' heatmap-cell-hover' : ''}`}
                                  aria-label={emptyTip}
                                  onMouseEnter={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip })}
                                  onFocus={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip })}
                                  onClick={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip })}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip });
                                    }
                                  }}
                                >
                                  —
                                </td>
                              );
                            }
                            let cls = 'heatmap-zero';
                            let label = '0';
                            if (cell.isDns) {
                              cls = 'heatmap-dnf';
                              label = 'DNS';
                            } else if (!cell.classified) {
                              cls = 'heatmap-dnf';
                              label = cell.sprintPts > 0 ? `${cell.sprintPts.toFixed(0)}*` : 'DNF';
                            } else if (cell.totalPts >= 25) {
                              cls = 'heatmap-win';
                              label = cell.totalPts.toFixed(0);
                            } else if (cell.totalPts >= 10) {
                              cls = 'heatmap-high';
                              label = cell.totalPts.toFixed(0);
                            } else if (cell.totalPts >= 1) {
                              cls = 'heatmap-mid';
                              label = cell.totalPts.toFixed(0);
                            }
                            const tip = `${cell.team} · GP ${cell.gpPts.toFixed(0)}${cell.sprintPts > 0 ? ` + Spr ${cell.sprintPts.toFixed(0)}` : ''} · ${cell.status ?? '—'}`;
                            return (
                              <td
                                key={r.track_key}
                                role="button"
                                tabIndex={0}
                                className={`heatmap-cell ${cls}${heatmapHover?.row === row.abbr && heatmapHover?.col === rIdx ? ' heatmap-cell-hover' : ''}`}
                                aria-label={`${row.abbr} R${r.round_num ?? rIdx + 1} ${tip}`}
                                onMouseEnter={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip })}
                                onFocus={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip })}
                                onClick={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setHeatmapHover({ row: row.abbr, col: rIdx, tip });
                                  }
                                }}
                              >
                                {label}
                              </td>
                            );
                          })}
                          <td className="num" style={{ fontWeight: 700, color: 'var(--ice)', paddingLeft: 8 }}>
                            {row.points.toFixed(0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sunday Movers + Constructor Reliability */}
          <ReliabilityAndMoversRow year={year} analytics={analytics} />
        </>
      )}
    </div>
  );
}
