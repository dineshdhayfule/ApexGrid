import { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Check, ChevronDown, Copy, Download, Flag, Pin, ShieldCheck, TrendingUp, Trophy, Users, X } from 'lucide-react';
import { api } from '../api';
import { getTeamColor } from '../teams';
import { usePinnedFavorites } from '../hooks/usePinnedFavorites';
import {
  copyStandingsCardPng,
  copyTextToClipboard,
  downloadCsvFile,
  downloadStandingsCardPng,
  rowsToCsv,
  type StandingsExportOptions,
  type StandingsExportPreset,
} from '../utils/export';
import { ariaSortFor, getPodiumColorVar, isClassifiedStatus, isDnsStatus } from '../utils/format';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import { useSpring } from '../hooks/useSpring';
import { ErrorBanner } from './ErrorBanner';
import { RoundStepper } from './RoundStepper';
import { SeasonSelector } from './SeasonSelector';
import type { RoundSummary, SeasonOverviewResponse } from '../types';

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

interface DriverStanding {
  abbr: string;
  team: string;
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  top10: number;
  dnfs: number;
  starts: number;
  bestFinish: number | null;
  cumPoints: number[];
}

interface ConstructorStanding {
  team: string;
  points: number;
  wins: number;
  podiums: number;
  poles: number;
  doublePoints: number;
  dnfs: number;
  starts: number;
  classified: number;
  predDnfSum: number;
  predDnfCount: number;
  cumPoints: number[];
}

interface TeammateH2H {
  team: string;
  teamTotal: number;
  driverA: string;
  driverB: string;
  ptsA: number;
  ptsB: number;
  ptsAGp: number;
  ptsASpr: number;
  ptsBGp: number;
  ptsBSpr: number;
  reserveLabel: string;
  qualiA: number;
  qualiB: number;
  raceA: number;
  raceB: number;
}

type WdcSortKey = 'rank' | 'abbr' | 'points' | 'wins' | 'podiums' | 'poles' | 'top10' | 'bestFinish' | 'dnfs';
type WccSortKey = 'rank' | 'team' | 'points' | 'wins' | 'podiums' | 'poles' | 'doublePoints' | 'dnfs';
type SprintSortKey = 'rank' | 'name' | 'points' | 'wins' | 'podiums' | 'entries';

interface SprintDriverStanding {
  abbr: string;
  team: string;
  points: number;
  wins: number;
  podiums: number;
  entries: number;
}

interface SprintConstructorStanding {
  team: string;
  points: number;
  wins: number;
  podiums: number;
  entries: number;
}

interface MoverEntry {
  abbr: string;
  team: string;
  netGain: number;
  races: number;
  penalties: number;
  pitLaneStarts: number;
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
  const exportWrapRef = useRef<HTMLDivElement | null>(null);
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
  const [teamBreakdownTab, setTeamBreakdownTab] = useState<'composition' | 'h2h'>('composition');
  const [reliabilityView, setReliabilityView] = useState<'scatter' | 'table'>('scatter');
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

  useEffect(() => {
    if (!exportOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportOpen(false);
        exportTriggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (exportWrapRef.current && !exportWrapRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [exportOpen]);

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
  const [dnfHover, setDnfHover] = useState<{
    team: string;
    actualDnfPct: number;
    predDnfPct: number;
    dnfs: number;
    starts: number;
    pctX: number;
    pctY: number;
  } | null>(null);

  useEffect(() => {
    if (preserveIsolatedOnSwitchRef.current) {
      preserveIsolatedOnSwitchRef.current = false;
      return;
    }
    setIsolatedKeys(new Set());
  }, [boardTab, chartScope]);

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
    if (rounds.length === 0) return null;

    const driverMap = new Map<string, DriverStanding>();
    const teamMap = new Map<string, ConstructorStanding>();
    const sprintDriverMap = new Map<string, SprintDriverStanding>();
    const sprintTeamMap = new Map<string, SprintConstructorStanding>();
    const moverMap = new Map<string, MoverEntry>();
    const teamDrivers = new Map<string, Map<string, number>>();
    const teamDriverPts = new Map<string, Map<string, number>>();
    const teamDriverGpPts = new Map<string, Map<string, number>>();
    const teamDriverSprPts = new Map<string, Map<string, number>>();
    const teamSprintPts = new Map<string, number>();
    const driverTeamsMap = new Map<string, Set<string>>();
    const driverRoundCells = new Map<
      string,
      Array<{
        gpPts: number;
        sprintPts: number;
        totalPts: number;
        classified: boolean;
        isDns: boolean;
        status: string | null;
        team: string;
        actualPos: number | null;
      }>
    >();

    rounds.forEach((r, rIdx) => {
      const teamPtsThisRound = new Map<string, number>();
      const teamScoredCount = new Map<string, number>();

      for (const d of r.drivers) {
        const gpPts = d.points != null && Number.isFinite(d.points) ? d.points : 0;
        const sprPts = d.sprint_points != null && Number.isFinite(d.sprint_points) ? d.sprint_points : 0;
        const pts = gpPts + sprPts;
        const classified = isClassifiedStatus(d.status);
        const isDns = isDnsStatus(d.status);
        const act = d.actual_position;
        const quali = d.quali_pos ?? d.grid;

        // Driver Standing (Combined GP + Sprint)
        const ds = driverMap.get(d.abbreviation) ?? {
          abbr: d.abbreviation,
          team: d.team_name,
          points: 0,
          wins: 0,
          podiums: 0,
          poles: 0,
          top10: 0,
          dnfs: 0,
          starts: 0,
          bestFinish: null,
          cumPoints: Array(rounds.length).fill(0),
        };
        if (d.team_name) ds.team = d.team_name;
        ds.points += pts;
        if (!isDns) ds.starts += 1;
        if (quali === 1) ds.poles += 1;
        if (classified && act != null && act > 0) {
          if (act === 1) ds.wins += 1;
          if (act <= 3) ds.podiums += 1;
          if (act <= 10) ds.top10 += 1;
          if (ds.bestFinish === null || act < ds.bestFinish) ds.bestFinish = act;
        } else if (!isDns) {
          ds.dnfs += 1;
        }
        ds.cumPoints[rIdx] = ds.points;
        driverMap.set(d.abbreviation, ds);

        // Constructor Standing (Combined GP + Sprint)
        const cs = teamMap.get(d.team_name) ?? {
          team: d.team_name,
          points: 0,
          wins: 0,
          podiums: 0,
          poles: 0,
          doublePoints: 0,
          dnfs: 0,
          starts: 0,
          classified: 0,
          predDnfSum: 0,
          predDnfCount: 0,
          cumPoints: Array(rounds.length).fill(0),
        };
        cs.points += pts;
        if (!isDns) cs.starts += 1;
        if (quali === 1) cs.poles += 1;
        if (classified && act != null && act > 0) {
          cs.classified += 1;
          if (act === 1) cs.wins += 1;
          if (act <= 3) cs.podiums += 1;
        } else if (!isDns) {
          cs.dnfs += 1;
        }
        if (!isDns && d.dnf_probability != null && Number.isFinite(d.dnf_probability)) {
          cs.predDnfSum += d.dnf_probability;
          cs.predDnfCount += 1;
        }
        teamMap.set(d.team_name, cs);

        // Sprint Standings (Drivers & Constructors)
        if (d.sprint_pos != null || d.sprint_points != null || d.sprint_status != null) {
          const sPos = d.sprint_pos;
          const sCls = isClassifiedStatus(d.sprint_status);
          const sDrv = sprintDriverMap.get(d.abbreviation) ?? {
            abbr: d.abbreviation,
            team: d.team_name,
            points: 0,
            wins: 0,
            podiums: 0,
            entries: 0,
          };
          if (d.team_name) sDrv.team = d.team_name;
          sDrv.points += sprPts;
          sDrv.entries += 1;
          if (sCls && sPos === 1) sDrv.wins += 1;
          if (sCls && sPos != null && sPos >= 1 && sPos <= 3) sDrv.podiums += 1;
          sprintDriverMap.set(d.abbreviation, sDrv);

          const sTm = sprintTeamMap.get(d.team_name) ?? {
            team: d.team_name,
            points: 0,
            wins: 0,
            podiums: 0,
            entries: 0,
          };
          sTm.points += sprPts;
          sTm.entries += 1;
          if (sCls && sPos === 1) sTm.wins += 1;
          if (sCls && sPos != null && sPos >= 1 && sPos <= 3) sTm.podiums += 1;
          sprintTeamMap.set(d.team_name, sTm);
        }

        teamPtsThisRound.set(d.team_name, (teamPtsThisRound.get(d.team_name) ?? 0) + pts);
        if (gpPts > 0) {
          teamScoredCount.set(d.team_name, (teamScoredCount.get(d.team_name) ?? 0) + 1);
        }

        // Track driver appearances & per-team points for H2H
        const td = teamDrivers.get(d.team_name) ?? new Map<string, number>();
        td.set(d.abbreviation, (td.get(d.abbreviation) ?? 0) + 1);
        teamDrivers.set(d.team_name, td);

        const tdp = teamDriverPts.get(d.team_name) ?? new Map<string, number>();
        tdp.set(d.abbreviation, (tdp.get(d.abbreviation) ?? 0) + pts);
        teamDriverPts.set(d.team_name, tdp);

        const tdg = teamDriverGpPts.get(d.team_name) ?? new Map<string, number>();
        tdg.set(d.abbreviation, (tdg.get(d.abbreviation) ?? 0) + gpPts);
        teamDriverGpPts.set(d.team_name, tdg);

        const tds = teamDriverSprPts.get(d.team_name) ?? new Map<string, number>();
        tds.set(d.abbreviation, (tds.get(d.abbreviation) ?? 0) + sprPts);
        teamDriverSprPts.set(d.team_name, tds);

        teamSprintPts.set(d.team_name, (teamSprintPts.get(d.team_name) ?? 0) + sprPts);

        const dTeams = driverTeamsMap.get(d.abbreviation) ?? new Set<string>();
        if (d.team_name) dTeams.add(d.team_name);
        driverTeamsMap.set(d.abbreviation, dTeams);

        const dCells = driverRoundCells.get(d.abbreviation) ?? new Array(rounds.length).fill(null);
        dCells[rIdx] = {
          gpPts,
          sprintPts: sprPts,
          totalPts: pts,
          classified,
          isDns,
          status: d.status,
          team: d.team_name,
          actualPos: act,
        };
        driverRoundCells.set(d.abbreviation, dCells);

        // Sunday Movers & Penalties
        const mv = moverMap.get(d.abbreviation) ?? {
          abbr: d.abbreviation,
          team: d.team_name,
          netGain: 0,
          races: 0,
          penalties: 0,
          pitLaneStarts: 0,
        };
        if (d.team_name) mv.team = d.team_name;
        if (d.is_pit_lane_start) {
          mv.pitLaneStarts += 1;
        } else if (d.quali_pos != null && d.grid != null && d.grid > d.quali_pos) {
          mv.penalties += 1;
        }
        if (classified && !d.is_pit_lane_start && d.grid != null && act != null && act > 0) {
          mv.netGain += d.grid - act;
          mv.races += 1;
        }
        moverMap.set(d.abbreviation, mv);
      }

      for (const [team, cs] of teamMap.entries()) {
        if ((teamScoredCount.get(team) ?? 0) >= 2) cs.doublePoints += 1;
        cs.cumPoints[rIdx] = cs.points;
      }
    });

    // Forward-fill cumulative points for drivers/teams that skipped a round
    for (const ds of driverMap.values()) {
      for (let i = 1; i < ds.cumPoints.length; i++) {
        if (ds.cumPoints[i] < ds.cumPoints[i - 1]) ds.cumPoints[i] = ds.cumPoints[i - 1];
      }
    }
    for (const cs of teamMap.values()) {
      for (let i = 1; i < cs.cumPoints.length; i++) {
        if (cs.cumPoints[i] < cs.cumPoints[i - 1]) cs.cumPoints[i] = cs.cumPoints[i - 1];
      }
    }

    const wdc = Array.from(driverMap.values()).sort(
      (a, b) =>
        b.points - a.points ||
        b.wins - a.wins ||
        b.podiums - a.podiums ||
        (a.bestFinish ?? 99) - (b.bestFinish ?? 99),
    );

    const wcc = Array.from(teamMap.values()).sort(
      (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
    );

    // Teammate H2H & Composition share identical Driver A / Driver B ordering (by total team points)
    const h2h: TeammateH2H[] = [];
    for (const cs of wcc) {
      const counts = teamDrivers.get(cs.team);
      const tPts = teamDriverPts.get(cs.team);
      const tGp = teamDriverGpPts.get(cs.team);
      const tSpr = teamDriverSprPts.get(cs.team);
      if (!counts || counts.size < 2) continue;
      const ordered = Array.from(counts.keys()).sort(
        (a, b) => (tPts?.get(b) ?? 0) - (tPts?.get(a) ?? 0) || (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
      );
      const [aAbbr, bAbbr] = ordered;
      const reserveList = ordered.slice(2);
      const reserveLabel = reserveList
        .map((abbr) => `${abbr} ${(tPts?.get(abbr) ?? 0).toFixed(0)}`)
        .join(', ');
      let qualiA = 0;
      let qualiB = 0;
      let raceA = 0;
      let raceB = 0;
      for (const r of rounds) {
        const da = r.drivers.find((d) => d.abbreviation === aAbbr && d.team_name === cs.team);
        const db = r.drivers.find((d) => d.abbreviation === bAbbr && d.team_name === cs.team);
        if (!da || !db) continue;
        const qa = da.quali_pos ?? da.grid;
        const qb = db.quali_pos ?? db.grid;
        if (qa != null && qb != null) {
          if (qa < qb) qualiA += 1;
          else if (qb < qa) qualiB += 1;
        }
        const ca = isClassifiedStatus(da.status);
        const cb = isClassifiedStatus(db.status);
        if (ca && !cb) raceA += 1;
        else if (cb && !ca) raceB += 1;
        else if (ca && cb && da.actual_position != null && db.actual_position != null) {
          if (da.actual_position < db.actual_position) raceA += 1;
          else if (db.actual_position < da.actual_position) raceB += 1;
        }
      }
      h2h.push({
        team: cs.team,
        teamTotal: cs.points,
        driverA: aAbbr,
        driverB: bAbbr,
        ptsA: tPts?.get(aAbbr) ?? 0,
        ptsB: tPts?.get(bAbbr) ?? 0,
        ptsAGp: tGp?.get(aAbbr) ?? 0,
        ptsASpr: tSpr?.get(aAbbr) ?? 0,
        ptsBGp: tGp?.get(bAbbr) ?? 0,
        ptsBSpr: tSpr?.get(bAbbr) ?? 0,
        reserveLabel,
        qualiA,
        qualiB,
        raceA,
        raceB,
      });
    }

    const sprintWdc = Array.from(sprintDriverMap.values()).sort(
      (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
    );
    const sprintWcc = Array.from(sprintTeamMap.values()).sort(
      (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
    );

    const minMoverRaces = Math.min(3, Math.max(1, rounds.length));
    const movers = Array.from(moverMap.values())
      .filter((m) => m.races >= minMoverRaces)
      .sort((a, b) => b.netGain - a.netGain);

    const poleLeader = [...wdc].sort((a, b) => b.poles - a.poles || b.points - a.points)[0] ?? null;

    const teamCompositions = wcc.map((c) => {
      const counts = teamDrivers.get(c.team) ?? new Map<string, number>();
      const totalPtsMap = teamDriverPts.get(c.team) ?? new Map<string, number>();
      const gpMap = teamDriverGpPts.get(c.team) ?? new Map<string, number>();
      const orderedDrivers = Array.from(counts.keys()).sort(
        (a, b) => (totalPtsMap.get(b) ?? 0) - (totalPtsMap.get(a) ?? 0) || (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
      );
      const aAbbr = orderedDrivers[0] ?? '—';
      const bAbbr = orderedDrivers[1] ?? '—';
      const driverAGp = gpMap.get(aAbbr) ?? 0;
      const driverBGp = gpMap.get(bAbbr) ?? 0;
      const reserveGp = orderedDrivers.slice(2).reduce((sum, abbr) => sum + (gpMap.get(abbr) ?? 0), 0);
      const sprintPts = teamSprintPts.get(c.team) ?? 0;
      return {
        team: c.team,
        total: c.points,
        driverA: aAbbr,
        driverAGp,
        driverB: bAbbr,
        driverBGp,
        reserveGp,
        sprintPts,
      };
    });

    const sprintRoundSet = new Set<number>(
      rounds
        .filter((r) => r.drivers.some((d) => d.sprint_pos != null || d.sprint_points != null))
        .map((r, i) => r.round_num ?? i + 1),
    );

    const heatmapRows = wdc.map((d) => ({
      abbr: d.abbr,
      team: d.team,
      points: d.points,
      teams: Array.from(driverTeamsMap.get(d.abbr) ?? []),
      cells: driverRoundCells.get(d.abbr) ?? [],
    }));

    return {
      rounds,
      wdc,
      wcc,
      sprintWdc,
      sprintWcc,
      h2h,
      teamCompositions,
      sprintRoundSet,
      heatmapRows,
      topGainers: movers.filter((m) => m.netGain > 0).slice(0, 5),
      topLosers: movers.filter((m) => m.netGain < 0).sort((a, b) => a.netGain - b.netGain).slice(0, 5),
      poleLeader,
    };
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
            featured: chartScope === 'midfield' ? idx < 6 : idx < 6,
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

  const roundIdx = selectedRound
    ? calendarRounds.findIndex((r) => r.track_key === selectedRound.track_key)
    : -1;
  const animWdcPts = useAnimatedNumber(analytics?.wdc[0]?.points ?? null, { durationMs: 520, animateFromZero: true });
  const animWccPts = useAnimatedNumber(analytics?.wcc[0]?.points ?? null, { durationMs: 520, animateFromZero: true });
  const animTopPoles = useAnimatedNumber(analytics?.poleLeader?.poles ?? null, { durationMs: 520, animateFromZero: true });
  const animTopGain = useAnimatedNumber(analytics?.topGainers[0]?.netGain ?? null, { durationMs: 520, animateFromZero: true });

  const dnfScatterPts = useMemo(() => {
    if (!analytics) return [];
    return analytics.wcc
      .map((c) => {
        const actualDnfPct = c.starts > 0 ? (c.dnfs / c.starts) * 100 : 0;
        const predDnfPct = c.predDnfCount > 0 ? c.predDnfSum / c.predDnfCount : null;
        return { team: c.team, actualDnfPct, predDnfPct, dnfs: c.dnfs, starts: c.starts };
      })
      .filter((p): p is { team: string; actualDnfPct: number; predDnfPct: number; dnfs: number; starts: number } => p.predDnfPct != null);
  }, [analytics]);

  const sortedWdc = useMemo(() => {
    if (!analytics) return [];
    const ranked = analytics.wdc.map((d, i) => ({ ...d, rank: i + 1 }));
    ranked.sort((a, b) => {
      const av = a[wdcSort.key] ?? (wdcSort.key === 'abbr' ? '' : 999);
      const bv = b[wdcSort.key] ?? (wdcSort.key === 'abbr' ? '' : 999);
      const cmp = typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(av) - Number(bv);
      return wdcSort.dir === 'asc' ? cmp : -cmp;
    });
    return ranked;
  }, [analytics, wdcSort]);

  const sortedWcc = useMemo(() => {
    if (!analytics) return [];
    const ranked = analytics.wcc.map((c, i) => ({ ...c, rank: i + 1 }));
    ranked.sort((a, b) => {
      const av = a[wccSort.key] ?? (wccSort.key === 'team' ? '' : 999);
      const bv = b[wccSort.key] ?? (wccSort.key === 'team' ? '' : 999);
      const cmp = typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(av) - Number(bv);
      return wccSort.dir === 'asc' ? cmp : -cmp;
    });
    return ranked;
  }, [analytics, wccSort]);

  const sortedSprintWdc = useMemo(() => {
    if (!analytics) return [];
    const ranked = analytics.sprintWdc.map((d, i) => ({ ...d, rank: i + 1, name: d.abbr }));
    ranked.sort((a, b) => {
      const av = a[sprintDrvSort.key];
      const bv = b[sprintDrvSort.key];
      const cmp = typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(av) - Number(bv);
      return sprintDrvSort.dir === 'asc' ? cmp : -cmp;
    });
    return ranked;
  }, [analytics, sprintDrvSort]);

  const sortedSprintWcc = useMemo(() => {
    if (!analytics) return [];
    const ranked = analytics.sprintWcc.map((c, i) => ({ ...c, rank: i + 1, name: c.team }));
    ranked.sort((a, b) => {
      const av = a[sprintTmSort.key];
      const bv = b[sprintTmSort.key];
      const cmp = typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(av) - Number(bv);
      return sprintTmSort.dir === 'asc' ? cmp : -cmp;
    });
    return ranked;
  }, [analytics, sprintTmSort]);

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
  const springTitleX = useSpring(titleCrosshairTargetX, { stiffness: 420, damping: 34, precision: 0.25 });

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

  const buildCsvString = (): string => {
    if (!analytics) return '';
    if (boardTab === 'wdc') {
      return rowsToCsv(
        ['Pos', 'Driver', 'Team', 'Points', 'Wins', 'Podiums', 'Poles', 'Top10', 'Best', 'DNF'],
        analytics.wdc.map((d, i) => [
          i + 1,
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
        analytics.wcc.map((c, i) => [
          i + 1,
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
    return rowsToCsv(
      ['Pos', 'Driver', 'Team', 'SprintPoints', 'Wins', 'Podiums', 'Entries'],
      analytics.sprintWdc.map((d, i) => [i + 1, d.abbr, d.team, d.points, d.wins, d.podiums, d.entries]),
    );
  };

  const handleDownloadCsv = () => {
    const csv = buildCsvString();
    if (!csv) return;
    downloadCsvFile(`apexgrid-${year}-standings-${boardTab}.csv`, csv);
    setDownloadedCsv(true);
    if (downloadTimerRef.current !== null) window.clearTimeout(downloadTimerRef.current);
    downloadTimerRef.current = window.setTimeout(() => {
      setDownloadedCsv(false);
      downloadTimerRef.current = null;
    }, 1800);
  };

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
        <p className="view-h1-sub">
          Cumulative points trajectories, teammate head-to-head splits &amp; reliability telemetry
        </p>
      </div>

      {/* Top Bar */}
      <div className="panel">
        <div
          className="panel-body"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 14 }}
        >
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <SeasonSelector year={year} seasons={seasons} onChange={onYearChange} idPrefix="standings" />
            <div className="field">
              <label>Championship View</label>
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
                <label>Scope</label>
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
            <span className="badge mono">
              {standingsMode === 'through' && selectedRound
                ? `${analytics.rounds.length} ROUNDS · ${throughLabel}`
                : `${analytics.rounds.length} ROUNDS COMPLETED`}
            </span>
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

      {loading && !analytics && (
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
          {boardTab === 'sprint' ? (
            <div className="grid-4">
              <div className="kpi">
                <span className="kpi-label">Sprint Driver Leader</span>
                <span className="kpi-value mono" style={{ color: 'var(--amber)' }}>
                  {analytics.sprintWdc[0]?.abbr ?? '—'}
                </span>
                <span className="kpi-sub">
                  {analytics.sprintWdc[0] ? `${analytics.sprintWdc[0].points.toFixed(0)} PTS · ${analytics.sprintWdc[0].wins} WINS` : '—'}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Sprint Team Leader</span>
                <span className="kpi-value kpi-value-md cyan">
                  {analytics.sprintWcc[0]?.team ?? '—'}
                </span>
                <span className="kpi-sub">
                  {analytics.sprintWcc[0] ? `${analytics.sprintWcc[0].points.toFixed(0)} PTS · ${analytics.sprintWcc[0].wins} WINS` : '—'}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Sprint Weekends</span>
                <span className="kpi-value mono">{analytics.sprintRoundSet.size}</span>
                <span className="kpi-sub">IN {analytics.rounds.length}-ROUND SCOPE</span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Sprint Podiums</span>
                <span className="kpi-value green mono">
                  {analytics.sprintWdc[0]?.podiums ?? 0}
                </span>
                <span className="kpi-sub">
                  {analytics.sprintWdc[0] ? `${analytics.sprintWdc[0].abbr} · ${analytics.sprintWdc[0].entries} ENTRIES` : '—'}
                </span>
              </div>
            </div>
          ) : (
            <div className="grid-4">
              <div className="kpi">
                <span className="kpi-label">WDC Leader</span>
                <span className="kpi-value mono" style={{ color: 'var(--amber)' }}>
                  {analytics.wdc[0]?.abbr ?? '—'}
                </span>
                <span className="kpi-sub">
                  {analytics.wdc[0] ? `${(animWdcPts ?? analytics.wdc[0].points).toFixed(0)} PTS · ${analytics.wdc[0].wins} WINS` : '—'}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">WCC Leader</span>
                <span className="kpi-value kpi-value-md cyan">
                  {analytics.wcc[0]?.team ?? '—'}
                </span>
                <span className="kpi-sub">
                  {analytics.wcc[0] ? `${(animWccPts ?? analytics.wcc[0].points).toFixed(0)} PTS · ${analytics.wcc[0].wins} WINS` : '—'}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Most Poles</span>
                <span className="kpi-value mono">
                  {analytics.poleLeader?.abbr ?? '—'}
                </span>
                <span className="kpi-sub">
                  {analytics.poleLeader ? `${Math.round(animTopPoles ?? analytics.poleLeader.poles)} POLES` : '—'}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Top Sunday Mover</span>
                <span className="kpi-value green mono">
                  {analytics.topGainers[0]?.abbr ?? '—'}
                </span>
                <span className="kpi-sub">
                  {analytics.topGainers[0]
                    ? `+${Math.round(animTopGain ?? analytics.topGainers[0].netGain)} NET POS (${analytics.topGainers[0].races}R)`
                    : '—'}
                </span>
              </div>
            </div>
          )}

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
                              <td className="num mono" style={{ fontWeight: 700, color: 'var(--cyan)' }}>{d.points.toFixed(0)}</td>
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
                    <Trophy size={13} color="var(--cyan)" aria-hidden="true" />
                    Sprint Constructors' Standings ({year})
                  </span>
                  <span className="badge mono">{analytics.sprintWcc.length} Teams</span>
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
                              <td className="num mono" style={{ fontWeight: 700, color: 'var(--cyan)' }}>{c.points.toFixed(0)}</td>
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
                    <TrendingUp size={13} color="var(--cyan)" aria-hidden="true" />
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
                  <div className="standings-chart-controls">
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
                      <div className="standings-title-chart-wrap">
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
                                stroke="var(--cyan)"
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
                                    className="title-race-series apex-line-draw"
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
                                  fill={titleHoverIdx === i ? 'var(--cyan)' : 'var(--svg-axis)'}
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
                              <span style={{ color: gap === 0 ? 'var(--cyan)' : 'var(--amber)' }}>-{gap.toFixed(0)}</span>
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
                  <button
                    type="button"
                    className={`export-btn ${downloadedCsv ? 'copied' : ''}`}
                    onClick={handleDownloadCsv}
                    title="Download standings leaderboard as .csv file"
                  >
                    <Download size={11} aria-hidden="true" />
                    {downloadedCsv ? 'SAVED' : 'EXPORT CSV'}
                  </button>
                  <button
                    type="button"
                    className={`export-btn ${copiedCsv ? 'copied' : ''}`}
                    onClick={handleCopyCsv}
                    title="Copy standings leaderboard as CSV"
                  >
                    {copiedCsv ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                    {copiedCsv ? 'COPIED' : 'COPY CSV'}
                  </button>
                  <div className="pred-export-wrap" ref={exportWrapRef}>
                    <button
                      ref={exportTriggerRef}
                      type="button"
                      className={`export-btn ${pngFeedback === 'copied' ? 'copied' : ''}`}
                      disabled={!analytics}
                      aria-expanded={exportOpen}
                      aria-haspopup="dialog"
                      onClick={() => setExportOpen((v) => !v)}
                      title="Open Standings PNG export presets"
                    >
                      {pngFeedback === 'copied' ? <Check size={11} aria-hidden="true" /> : <Download size={11} aria-hidden="true" />}
                      {pngFeedback === 'copied' ? 'COPIED PNG' : 'EXPORT PNG'}
                      <ChevronDown size={11} aria-hidden="true" />
                    </button>

                    {exportOpen && (
                      <div className="pred-export-popover" role="dialog" aria-label="Standings PNG export options">
                        <div className="pred-export-pop-head">
                          <span>Standings PNG Export</span>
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
                      </div>
                    )}
                  </div>
                  <span className="badge mono">
                    {boardTab === 'wdc' ? `${analytics.wdc.length} Drivers` : `${analytics.wcc.length} Teams`}
                  </span>
                </div>
              </div>
              <div className="table-wrap">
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
                            <td className="num mono" style={{ fontWeight: 700, color: 'var(--cyan)' }}>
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
                            <td className="num mono" style={{ fontWeight: 700, color: 'var(--cyan)' }}>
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
                    <TrendingUp size={13} color="var(--cyan)" aria-hidden="true" />
                    Title Probability &amp; Projected Final Standings
                  </span>
                  <span className="kpi-sub">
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
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                <span className="team-stripe" style={{ background: color, height: 14 }} />
                                <strong className="driver-abbr">{key}</strong>
                                {'abbr' in item && (
                                  <span className="driver-team-inline">{item.team}</span>
                                )}
                              </span>
                            </td>
                            <td className="num mono">
                              {item.current_points.toFixed(0)}
                            </td>
                            <td className="num mono" style={{ color: 'var(--cyan)', fontWeight: 700 }}>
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
                <Users size={13} color="var(--cyan)" aria-hidden="true" />
                {teamBreakdownTab === 'composition'
                  ? `Constructor Points Composition (${year})`
                  : `Teammate Head-to-Head (${year})`}
              </span>
              <div className="seg-control" role="group" aria-label="Constructor breakdown mode">
                <button
                  type="button"
                  className={`seg-btn ${teamBreakdownTab === 'composition' ? 'active' : ''}`}
                  style={{ padding: '3px 9px', fontSize: 10 }}
                  aria-pressed={teamBreakdownTab === 'composition'}
                  onClick={() => setTeamBreakdownTab('composition')}
                >
                  COMPOSITION
                </button>
                <button
                  type="button"
                  className={`seg-btn ${teamBreakdownTab === 'h2h' ? 'active' : ''}`}
                  style={{ padding: '3px 9px', fontSize: 10 }}
                  aria-pressed={teamBreakdownTab === 'h2h'}
                  onClick={() => setTeamBreakdownTab('h2h')}
                >
                  TEAMMATE H2H
                </button>
              </div>
            </div>
            <div className="panel-body">
              {teamBreakdownTab === 'composition' ? (
                <div key="comp" className="standings-comp-wrap apex-enter">
                  <div className="pred-bands-legend mono" style={{ marginBottom: 10 }}>
                    <span><i style={{ width: 10, height: 6, background: 'var(--cyan)', display: 'inline-block', borderRadius: 1 }} /> Driver A GP</span>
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
                              const scrollToChart = () => {
                                const reduced =
                                  typeof window !== 'undefined' &&
                                  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                                window.requestAnimationFrame(() => {
                                  titleChartPanelRef.current?.scrollIntoView({
                                    behavior: reduced ? 'auto' : 'smooth',
                                    block: 'start',
                                  });
                                });
                              };
                              if (boardTab !== 'wcc') {
                                preserveIsolatedOnSwitchRef.current = true;
                                setBoardTab('wcc');
                                setIsolatedKeys(new Set([c.team]));
                                scrollToChart();
                                return;
                              }
                              setIsolatedKeys((prev) => {
                                const next = new Set(prev);
                                if (next.has(c.team)) next.delete(c.team);
                                else next.add(c.team);
                                return next;
                              });
                              scrollToChart();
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
                                className={`standings-comp-bar${!hasMountedCompRef.current ? ' eval-bar-grow-x' : ''}`}
                                style={{
                                  width: `${wTotal}%`,
                                  animationDelay: !hasMountedCompRef.current ? `${Math.min(cIdx, 10) * 30}ms` : undefined,
                                }}
                              >
                                {pA > 0 && <div style={{ width: `${pA}%`, background: 'var(--cyan)' }} />}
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
                            <strong>{h.driverA}</strong> <span style={{ color: 'var(--cyan)' }}>{h.ptsA.toFixed(0)}</span>
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                            Q {h.qualiA}–{h.qualiB} · R {h.raceA}–{h.raceB}
                          </span>
                          <span>
                            <span style={{ color: 'var(--text-secondary)' }}>{h.ptsB.toFixed(0)}</span> <strong>{h.driverB}</strong>
                          </span>
                        </div>
                        <div className="bar-track" style={{ height: 4 }} aria-hidden="true">
                          <div className="bar-fill" style={{ width: `${pctA}%`, background: teamColor, opacity: 0.9 }} />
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
                                const scrollToChart = () => {
                                  const reduced =
                                    typeof window !== 'undefined' &&
                                    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                                  window.requestAnimationFrame(() => {
                                    titleChartPanelRef.current?.scrollIntoView({
                                      behavior: reduced ? 'auto' : 'smooth',
                                      block: 'start',
                                    });
                                  });
                                };
                                if (boardTab !== 'wdc' || outsideScope) {
                                  preserveIsolatedOnSwitchRef.current = true;
                                  if (boardTab !== 'wdc') setBoardTab('wdc');
                                  if (outsideScope) setChartScope('all');
                                  setIsolatedKeys(new Set([row.abbr]));
                                  scrollToChart();
                                  return;
                                }
                                setIsolatedKeys((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(row.abbr)) next.delete(row.abbr);
                                  else next.add(row.abbr);
                                  return next;
                                });
                                scrollToChart();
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
                                  className={`heatmap-cell heatmap-empty${heatmapHover?.row === row.abbr && heatmapHover?.col === rIdx ? ' heatmap-cell-hover' : ''}`}
                                  aria-label={emptyTip}
                                  onMouseEnter={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip: emptyTip })}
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
                                className={`heatmap-cell ${cls}${heatmapHover?.row === row.abbr && heatmapHover?.col === rIdx ? ' heatmap-cell-hover' : ''}`}
                                aria-label={`${row.abbr} R${r.round_num ?? rIdx + 1} ${tip}`}
                                onMouseEnter={() => setHeatmapHover({ row: row.abbr, col: rIdx, tip })}
                              >
                                {label}
                              </td>
                            );
                          })}
                          <td className="num" style={{ fontWeight: 700, color: 'var(--cyan)', paddingLeft: 8 }}>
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
          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <span className="panel-title">
                  <Award size={13} color="var(--green)" aria-hidden="true" />
                  Sunday Movers (Net Grid-to-Flag)
                </span>
                <span className="badge mono">Classified · Excl. Pit Lane</span>
              </div>
              <div className="panel-body sunday-movers-grid">
                <div className="panel-elevated" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span className="kpi-label">Top Gainers</span>
                  {analytics.topGainers.map((m) => (
                    <div key={m.abbr} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className="team-stripe" style={{ background: getTeamColor(m.team), height: 12 }} />
                        <span className="driver-abbr">{m.abbr}</span>
                      </span>
                      <span className="mono" style={{ color: 'var(--green)', fontWeight: 700 }}>
                        {m.netGain >= 0 ? `+${m.netGain}` : m.netGain} ({m.races}R)
                      </span>
                    </div>
                  ))}
                </div>
                <div className="panel-elevated" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span className="kpi-label">Most Positions Lost</span>
                  {analytics.topLosers.length === 0 ? (
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      No net position losses
                    </span>
                  ) : (
                    analytics.topLosers.map((m) => (
                      <div key={m.abbr} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span className="team-stripe" style={{ background: getTeamColor(m.team), height: 12 }} />
                          <span className="driver-abbr">{m.abbr}</span>
                        </span>
                        <span className="mono" style={{ color: 'var(--red-text)', fontWeight: 700 }}>
                          {m.netGain} ({m.races}R)
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
                <span className="panel-title">
                  <ShieldCheck size={13} color="var(--cyan)" aria-hidden="true" />
                  Constructor Reliability ({year})
                </span>
                <div className="seg-control" role="group" aria-label="Constructor reliability view">
                  <button
                    type="button"
                    className={`seg-btn ${reliabilityView === 'scatter' ? 'active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 10 }}
                    aria-pressed={reliabilityView === 'scatter'}
                    onClick={() => setReliabilityView('scatter')}
                  >
                    DNF SCATTER
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${reliabilityView === 'table' ? 'active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 10 }}
                    aria-pressed={reliabilityView === 'table'}
                    onClick={() => setReliabilityView('table')}
                  >
                    TABLE
                  </button>
                </div>
              </div>
              {reliabilityView === 'scatter' ? (
                <div className="panel-body" style={{ position: 'relative' }}>
                  {dnfHover && (
                    <div
                      className="chart-tooltip mono"
                      style={{
                        ...(dnfHover.pctX > 55
                          ? { right: `${Math.max(4, 100 - dnfHover.pctX + 4).toFixed(1)}%` }
                          : { left: `${Math.max(4, dnfHover.pctX + 4).toFixed(1)}%` }),
                        top: `${Math.min(68, Math.max(6, dnfHover.pctY > 55 ? dnfHover.pctY - 22 : dnfHover.pctY + 4))}%`,
                      }}
                    >
                      <span className="chart-tooltip-title">{dnfHover.team}</span>
                      <span className="chart-tooltip-sub">
                        Actual DNF {dnfHover.actualDnfPct.toFixed(1)}% ({dnfHover.dnfs}/{dnfHover.starts}) · Pred {dnfHover.predDnfPct.toFixed(1)}%
                      </span>
                    </div>
                  )}
                  {(() => {
                    const pts = dnfScatterPts;

                    if (pts.length === 0) {
                      return (
                        <div style={{ color: 'var(--text-muted)', fontSize: 12, padding: 20, textAlign: 'center' }}>
                          No predicted DNF% data available for scatter plotting.
                        </div>
                      );
                    }

                    const W = 460;
                    const H = 232;
                    const padL = 44;
                    const padR = 20;
                    const padT = 18;
                    const padB = 34;
                    const plotW = W - padL - padR;
                    const plotH = H - padT - padB;
                    const maxPct = Math.max(25, Math.ceil(Math.max(...pts.map((p) => Math.max(p.actualDnfPct, p.predDnfPct))) / 5) * 5 + 5);
                    const xFor = (v: number) => padL + (v / maxPct) * plotW;
                    const yFor = (v: number) => padT + plotH - (v / maxPct) * plotH;
                    const ticks = [0, Math.round(maxPct / 2), maxPct];
                    const shortLabelFor = (team: string) => {
                      const t = team.toLowerCase();
                      if (t.includes('red bull')) return 'RBR';
                      if (t.includes('racing bulls')) return 'RB';
                      if (t.includes('aston')) return 'AST';
                      if (t.includes('mercedes')) return 'MER';
                      if (t.includes('ferrari')) return 'FER';
                      if (t.includes('mclaren')) return 'MCL';
                      if (t.includes('alpine')) return 'ALP';
                      if (t.includes('williams')) return 'WIL';
                      if (t.includes('haas')) return 'HAA';
                      if (t.includes('audi')) return 'AUD';
                      if (t.includes('cadillac')) return 'CAD';
                      if (t.includes('sauber')) return 'SAU';
                      return team.split(' ')[0].slice(0, 3).toUpperCase();
                    };
                    const laidOutLabels = pts.map((p) => {
                      const cx = xFor(p.predDnfPct);
                      const cy = yFor(p.actualDnfPct);
                      const flipLeft = cx > W - padR - 40;
                      return {
                        team: p.team,
                        label: shortLabelFor(p.team),
                        lx: flipLeft ? cx - 8 : cx + 8,
                        ly: cy + 3,
                        anchor: (flipLeft ? 'end' : 'start') as 'start' | 'end',
                      };
                    });
                    for (let pass = 0; pass < 4; pass++) {
                      for (let i = 0; i < laidOutLabels.length; i++) {
                        for (let j = i + 1; j < laidOutLabels.length; j++) {
                          const a = laidOutLabels[i];
                          const b = laidOutLabels[j];
                          if (Math.abs(a.lx - b.lx) < 28 && Math.abs(a.ly - b.ly) < 10) {
                            const push = (10 - Math.abs(a.ly - b.ly)) / 2 + 0.5;
                            if (a.ly <= b.ly) {
                              a.ly = Math.max(padT + 9, a.ly - push);
                              b.ly = Math.min(H - padB - 3, b.ly + push);
                            } else {
                              b.ly = Math.max(padT + 9, b.ly - push);
                              a.ly = Math.min(H - padB - 3, a.ly + push);
                            }
                          }
                        }
                      }
                    }
                    const labelByTeam = new Map(laidOutLabels.map((l) => [l.team, l]));

                    return (
                      <div className="eval-chart-scroll">
                        <svg
                          className="eval-chart-svg"
                          viewBox={`0 0 ${W} ${H}`}
                          role="img"
                          aria-label="Predicted vs actual DNF percentage scatter plot by constructor"
                          onMouseLeave={() => setDnfHover(null)}
                        >
                        {ticks.map((t) => (
                          <g key={t}>
                            <line x1={padL} y1={yFor(t)} x2={W - padR} y2={yFor(t)} stroke="var(--svg-grid)" strokeWidth="1" />
                            <line x1={xFor(t)} y1={padT} x2={xFor(t)} y2={H - padB} stroke="var(--border-subtle)" strokeWidth="1" />
                            <text x={padL - 6} y={yFor(t) + 3} textAnchor="end" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                              {t}%
                            </text>
                            <text x={xFor(t)} y={H - 16} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" style={{ fontVariantNumeric: 'tabular-nums' }}>
                              {t}%
                            </text>
                          </g>
                        ))}
                        <line
                          x1={xFor(0)}
                          y1={yFor(0)}
                          x2={xFor(maxPct)}
                          y2={yFor(maxPct)}
                          stroke="var(--whisker-stroke)"
                          strokeWidth="1"
                          strokeDasharray="4 3"
                        />
                        <text x={padL + 6} y={padT + 10} fill="var(--red-text)" fontFamily="var(--font-mono)" fontSize="9" opacity="0.72" pointerEvents="none">
                          WORSE THAN FORECAST
                        </text>
                        <text x={W - padR - 4} y={H - padB - 6} textAnchor="end" fill="var(--cyan)" fontFamily="var(--font-mono)" fontSize="9" opacity="0.72" pointerEvents="none">
                          BETTER THAN FORECAST
                        </text>
                        <text x={padL + plotW / 2} y={H - 3} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5">
                          PREDICTED DNF %
                        </text>
                        <text x={11} y={padT + plotH / 2} textAnchor="middle" fill="var(--svg-axis)" fontFamily="var(--font-mono)" fontSize="9.5" transform={`rotate(-90 11 ${padT + plotH / 2})`}>
                          ACTUAL DNF %
                        </text>
                        {dnfHover && (
                          <g pointerEvents="none">
                            <line x1={xFor(dnfHover.predDnfPct)} y1={padT} x2={xFor(dnfHover.predDnfPct)} y2={H - padB} stroke="var(--cyan)" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
                            <line x1={padL} y1={yFor(dnfHover.actualDnfPct)} x2={W - padR} y2={yFor(dnfHover.actualDnfPct)} stroke="var(--cyan)" strokeWidth="1" strokeDasharray="3 3" opacity="0.45" />
                          </g>
                        )}
                        {pts.map((p, pIdx) => {
                          const cx = xFor(p.predDnfPct);
                          const cy = yFor(p.actualDnfPct);
                          const color = getTeamColor(p.team);
                          const isHot = dnfHover?.team === p.team;
                          const lbl = labelByTeam.get(p.team);
                          const hoverObj = {
                            ...p,
                            pctX: (cx / W) * 100,
                            pctY: (cy / H) * 100,
                          };
                          return (
                            <g
                              key={p.team}
                              className="mae-bar-group svg-focus-target"
                              role="button"
                              tabIndex={0}
                              aria-label={`${p.team}: Actual DNF ${p.actualDnfPct.toFixed(1)}%, Predicted ${p.predDnfPct.toFixed(1)}%`}
                              onMouseEnter={() => setDnfHover(hoverObj)}
                              onFocus={() => setDnfHover(hoverObj)}
                              onBlur={() => setDnfHover(null)}
                            >
                              <circle cx={cx} cy={cy} r="9" fill="transparent" />
                              <circle
                                cx={cx}
                                cy={cy}
                                r={isHot ? '7' : '5.5'}
                                fill={color}
                                stroke={isHot ? 'var(--text)' : 'var(--bg)'}
                                strokeWidth="1.5"
                                className="eval-scatter-dot"
                                style={{ animationDelay: `${Math.min(pIdx, 10) * 24}ms` }}
                              />
                              <text
                                x={lbl?.lx ?? cx + 8}
                                y={lbl?.ly ?? cy + 3}
                                textAnchor={lbl?.anchor ?? 'start'}
                                fill={isHot ? 'var(--cyan)' : 'var(--medal-silver)'}
                                fontFamily="var(--font-mono)"
                                fontSize="9.5"
                                style={{ fontVariantNumeric: 'tabular-nums' }}
                                paintOrder="stroke"
                                stroke="var(--surface-1)"
                                strokeWidth="3"
                                strokeLinejoin="round"
                              >
                                {lbl?.label ?? p.team.slice(0, 3).toUpperCase()}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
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
                                {predDnf != null ? `${predDnf.toFixed(1)}%` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
