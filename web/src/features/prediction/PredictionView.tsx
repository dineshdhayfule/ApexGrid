import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Gauge, Pin, SlidersHorizontal, X } from 'lucide-react';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
import { useAnimatedNumber } from '../../shared/hooks/useAnimatedNumber';
import { useExportFeedback } from '../../shared/hooks/useExportFeedback';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { prefersReducedMotionNow } from '../../shared/hooks/useReducedMotion';
import {
  copyPredictionCardPng,
  copyTextToClipboard,
  downloadCsvFile,
  downloadPredictionCardPng,
  rowsToCsv,
  type PredictionExportOptions,
  type PredictionExportPreset,
} from '../../shared/utils/export';
import { CustomSelect } from '../../shared/components/CustomSelect';
import { ErrorBanner } from '../../shared/components/ErrorBanner';
import { ExportPopoverPanel } from '../../shared/components/ExportPopoverPanel';
import { RoundStepper } from '../../shared/components/RoundStepper';
import { SeasonSelector } from '../../shared/components/SeasonSelector';
import { WhatIfSandbox } from './WhatIfSandbox';
import { PodiumStage } from './PodiumStage';
import { PredictionTable } from './PredictionTable';
import { PredictionSplitPanels } from './PredictionSplitPanels';
import { usePredictionData } from './usePredictionData';
import {
  createDefaultWhatIfScenario,
  hasWhatIfModifications,
  runWhatIfSimulation,
  type WhatIfScenario,
} from './whatIfSim';
import {
  SHORT_STAGE_LABELS,
  clamp01,
  fmtFixed,
  getSortValue,
  pct,
  type QuickFilter,
  type SortKey,
  type SplitPanel,
} from './predictionHelpers';
import {
  STAGE_LABELS,
  ariaSortFor,
  formatCompactModel,
  isPredictionStage,
  resolveStartingGrid,
} from '../../shared/utils/format';
import type {
  PredictionStage,
  RoundSummary,
} from '../../shared/api/types';

export type PredViewMode = 'table' | 'split';

interface PredictionViewProps {
  year: number;
  seasons?: number[];
  onYearChange: (year: number) => void;
  rounds: RoundSummary[];
  selectedRound: RoundSummary | null;
  onSelectRound: (round: RoundSummary) => void;
  initialStage?: PredictionStage;
  initialTeam?: string | null;
  initialViewMode?: PredViewMode;
  initialPins?: string[];
  onStageChange?: (stage: PredictionStage) => void;
  onTeamChange?: (team: string | null) => void;
  onViewModeChange?: (mode: PredViewMode) => void;
  onPinsChange?: (pins: string[]) => void;
  onOpenEvaluation?: () => void;
  roundsLoading?: boolean;
  roundsError?: string | null;
  onRefreshArchive?: () => void;
}

export function PredictionView({
  year,
  seasons,
  onYearChange,
  rounds,
  selectedRound,
  onSelectRound,
  initialStage,
  initialTeam = null,
  initialViewMode = 'table',
  initialPins,
  onStageChange,
  onTeamChange,
  onViewModeChange,
  onPinsChange,
  onOpenEvaluation,
  roundsLoading = false,
  roundsError = null,
  onRefreshArchive,
}: PredictionViewProps) {
  const [viewMode, setViewMode] = useState<PredViewMode>(initialViewMode);
  const [splitPanel, setSplitPanel] = useState<SplitPanel>('flow');
  const [mobileSplitTab, setMobileSplitTab] = useState<'table' | 'insights'>('table');
  const [showStageDelta, setShowStageDelta] = useState(false);
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [whatIfRendered, setWhatIfRendered] = useState(false);
  const [whatIfClosing, setWhatIfClosing] = useState(false);
  const whatIfTimerRef = useRef<number | null>(null);
  const motionEnabled = useMotionEnabled();
  const [whatIfScenario, setWhatIfScenario] = useState<WhatIfScenario>(() => createDefaultWhatIfScenario());
  const [sortKey, setSortKey] = useState<SortKey>('predicted_position');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [stopFilter, setStopFilter] = useState<number | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(initialTeam);
  const [showAllConstructors, setShowAllConstructors] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<string | null>(null);
  const [hoveredDriver, setHoveredDriver] = useState<string | null>(null);
  const pendingScrollDriverRef = useRef<string | null>(null);
  const appliedInitialPinsRef = useRef(false);
  const {
    csvFeedback,
    flashCsvFeedback,
    pngFeedback,
    flashPngFeedback,
  } = useExportFeedback(2200);
  const [exportPreset, setExportPreset] = useState<PredictionExportPreset>('podium');
  const [includeActuals, setIncludeActuals] = useState(true);
  const { pinnedDrivers, isDriverPinned, isPinnedRow, togglePinDriver, evictionNotice } = usePinnedFavorites();

  const {
    setStage,
    availableStages,
    effectiveStage,
    previousStageKey,
    result,
    loading,
    error,
    retry,
    prevStageRows,
    prevStageError,
    changedDeltas,
    changedStageRows,
    hasMountedRows,
  } = usePredictionData({
    year,
    selectedRound,
    initialStage,
    showStageDelta,
    motionEnabled,
    onStageChange,
    onRoundSwitch: () => {
      setSelectedTeam(null);
      setStopFilter(null);
      setWhatIfScenario(createDefaultWhatIfScenario());
      setSelectedDriver(null);
    },
  });

  useEffect(() => {
    setSelectedDriver(null);
  }, [year, selectedRound, effectiveStage]);

  useEffect(() => {
    if (!appliedInitialPinsRef.current && initialPins && initialPins.length > 0) {
      appliedInitialPinsRef.current = true;
      for (const p of initialPins) {
        if (!isDriverPinned(p)) togglePinDriver(p);
      }
    }
  }, [initialPins, isDriverPinned, togglePinDriver]);

  useEffect(() => {
    onPinsChange?.(pinnedDrivers);
  }, [pinnedDrivers, onPinsChange]);

  useEffect(() => {
    onTeamChange?.(selectedTeam);
  }, [selectedTeam, onTeamChange]);

  useEffect(() => {
    onViewModeChange?.(viewMode);
  }, [viewMode, onViewModeChange]);

  useEffect(() => {
    const abbr = pendingScrollDriverRef.current;
    if (!abbr || selectedDriver !== abbr) return;
    pendingScrollDriverRef.current = null;
    const target = document.getElementById(`pred-row-${abbr}`);
    if (target) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    }
  }, [selectedDriver, searchQuery, selectedTeam, quickFilter, stopFilter]);

  const hasWhatIfOverrides = useMemo(
    () => hasWhatIfModifications(whatIfScenario),
    [whatIfScenario],
  );

  const whatIfOverrideCount = useMemo(
    () =>
      Object.keys(whatIfScenario.driverOverrides).length +
      (whatIfScenario.weather !== 'dry' ? 1 : 0) +
      (whatIfScenario.scChaos !== 'normal' ? 1 : 0),
    [whatIfScenario],
  );

  const whatIfSim = useMemo(() => {
    if (!hasWhatIfOverrides || !result || result.rows.length === 0) return null;
    return runWhatIfSimulation(result.rows, selectedRound?.topology, whatIfScenario);
  }, [hasWhatIfOverrides, result, selectedRound?.topology, whatIfScenario]);

  const activeRows = whatIfSim?.rows ?? result?.rows ?? [];
  const whatIfDeltas = whatIfSim?.deltas ?? null;

  const dnfThreshold = useMemo(() => {
    if (activeRows.length === 0) return 20;
    const vals = activeRows.map((r) => pct(r.dnf_probability));
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance);
    return Math.max(15, Math.round(mean + std));
  }, [activeRows]);

  const highDnfCount = useMemo(
    () => activeRows.filter((r) => pct(r.dnf_probability) >= dnfThreshold).length,
    [activeRows, dnfThreshold],
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(
        key === 'win_probability' ||
          key === 'top3_probability' ||
          key === 'points_probability' ||
          key === 'delta'
          ? 'desc'
          : 'asc',
      );
    }
  };

  const sortedRows = useMemo(() => {
    if (activeRows.length === 0) return [];
    const q = searchQuery.trim().toLowerCase();
    const filtered = activeRows.filter((r) => {
      if (selectedTeam && r.team_name !== selectedTeam) return false;
      if (stopFilter !== null) {
        if (stopFilter >= 3) {
          if (r.optimal_stops == null || r.optimal_stops < 3) return false;
        } else if (r.optimal_stops !== stopFilter) {
          return false;
        }
      }
      if (quickFilter === 'top10' && (r.predicted_position == null || r.predicted_position > 10)) {
        return false;
      }
      if (quickFilter === 'high_dnf' && pct(r.dnf_probability) < dnfThreshold) return false;
      if (quickFilter === 'pinned' && !isPinnedRow(r.abbreviation, r.team_name)) return false;
      if (!q) return true;
      return (
        r.abbreviation.toLowerCase().includes(q) ||
        formatDriverName(r.abbreviation, 'full').toLowerCase().includes(q) ||
        r.team_name.toLowerCase().includes(q) ||
        (r.recommended_strategy || '').toLowerCase().includes(q)
      );
    });
    filtered.sort((a, b) => {
      const av = getSortValue(a, sortKey);
      const bv = getSortValue(b, sortKey);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp =
        typeof av === 'string' && typeof bv === 'string'
          ? av.localeCompare(bv)
          : Number(av) - Number(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return filtered;
  }, [activeRows, sortKey, sortDir, searchQuery, quickFilter, selectedTeam, stopFilter, dnfThreshold, isPinnedRow]);

  const handlePodiumClick = useCallback(
    (abbr: string) => {
      if (selectedDriver === abbr) {
        setSelectedDriver(null);
        return;
      }
      const isVisible = sortedRows.some((r) => r.abbreviation === abbr);
      if (!isVisible) {
        setSearchQuery('');
        setSelectedTeam(null);
        setQuickFilter('all');
        setStopFilter(null);
      }
      pendingScrollDriverRef.current = abbr;
      setSelectedDriver(abbr);
    },
    [selectedDriver, sortedRows],
  );

  const top3Podium = useMemo(() => {
    if (activeRows.length === 0) return [];
    return [...activeRows]
      .sort((a, b) => (a.predicted_position ?? 999) - (b.predicted_position ?? 999))
      .slice(0, 3);
  }, [activeRows]);

  const animPodWin0 = useAnimatedNumber(top3Podium[0] ? pct(top3Podium[0].win_probability) : null, { durationMs: 600, enabled: motionEnabled });
  const animPodWin1 = useAnimatedNumber(top3Podium[1] ? pct(top3Podium[1].win_probability) : null, { durationMs: 600, enabled: motionEnabled });
  const animPodWin2 = useAnimatedNumber(top3Podium[2] ? pct(top3Podium[2].win_probability) : null, { durationMs: 600, enabled: motionEnabled });
  const animPodTop3_0 = useAnimatedNumber(top3Podium[0] ? pct(top3Podium[0].top3_probability) : null, { durationMs: 600, enabled: motionEnabled });
  const animPodTop3_1 = useAnimatedNumber(top3Podium[1] ? pct(top3Podium[1].top3_probability) : null, { durationMs: 600, enabled: motionEnabled });
  const animPodTop3_2 = useAnimatedNumber(top3Podium[2] ? pct(top3Podium[2].top3_probability) : null, { durationMs: 600, enabled: motionEnabled });
  const animPodWins = [animPodWin0, animPodWin1, animPodWin2];
  const animPodTop3s = [animPodTop3_0, animPodTop3_1, animPodTop3_2];

  useEffect(() => {
    if (whatIfTimerRef.current !== null) {
      window.clearTimeout(whatIfTimerRef.current);
      whatIfTimerRef.current = null;
    }
    if (whatIfOpen) {
      setWhatIfClosing(false);
      setWhatIfRendered(true);
      return;
    }
    if (!whatIfRendered) return;
    if (prefersReducedMotionNow()) {
      setWhatIfClosing(false);
      setWhatIfRendered(false);
      return;
    }
    setWhatIfClosing(true);
    whatIfTimerRef.current = window.setTimeout(() => {
      setWhatIfRendered(false);
      setWhatIfClosing(false);
      whatIfTimerRef.current = null;
    }, 240);
  }, [whatIfOpen, whatIfRendered]);

  useEffect(() => {
    return () => {
      if (whatIfTimerRef.current !== null) window.clearTimeout(whatIfTimerRef.current);
    };
  }, []);

  const stopDistribution = useMemo(() => {
    if (activeRows.length === 0) return null;
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    for (const r of activeRows) {
      if (r.optimal_stops === 1) s1 += 1;
      else if (r.optimal_stops === 2) s2 += 1;
      else if (r.optimal_stops != null && r.optimal_stops >= 3) s3 += 1;
    }
    const totalStops = s1 + s2 + s3;
    if (totalStops === 0) return null;
    return {
      s1,
      s2,
      s3,
      totalStops,
      p1: (s1 / totalStops) * 100,
      p2: (s2 / totalStops) * 100,
      p3: (s3 / totalStops) * 100,
    };
  }, [activeRows]);

  const simTelemetry = useMemo(() => {
    if (activeRows.length === 0) return null;
    const rows = activeRows;
    const byWin = [...rows].sort((a, b) => pct(b.win_probability) - pct(a.win_probability));
    const winnerEdge =
      byWin.length >= 2 ? pct(byWin[0].win_probability) - pct(byWin[1].win_probability) : null;
    const expFinishers = rows.reduce(
      (acc, r) => acc + Math.max(0, 1 - pct(r.dnf_probability) / 100),
      0,
    );
    const meanDnfPct = rows.reduce((acc, r) => acc + pct(r.dnf_probability), 0) / rows.length;
    const vols = rows
      .filter((r) => r.p90 != null && r.p10 != null)
      .map((r) => Number(r.p90) - Number(r.p10));
    const avgVol = vols.length > 0 ? vols.reduce((a, b) => a + b, 0) / vols.length : null;
    return {
      winnerEdge,
      leaderAbbr: byWin[0]?.abbreviation ?? '',
      expFinishers,
      meanDnfPct,
      totalDrivers: rows.length,
      avgVol,
    };
  }, [activeRows]);

  const hasTrueExpectedPoints = useMemo(
    () => Boolean(activeRows.some((r) => r.expected_points != null && Number.isFinite(r.expected_points))),
    [activeRows],
  );

  const constructorProjAll = useMemo(() => {
    if (activeRows.length === 0) return [];
    const map = new Map<string, { team: string; expPts: number; winShare: number; podShare: number }>();
    for (const r of activeRows) {
      const key = r.team_name || 'Unknown';
      const cur = map.get(key) ?? { team: key, expPts: 0, winShare: 0, podShare: 0 };
      const winPct = pct(r.win_probability);
      const top3Pct = pct(r.top3_probability);
      const top5Pct = pct(r.top5_probability);
      const ptsPct = pct(r.points_probability);
      if (r.expected_points != null && Number.isFinite(r.expected_points)) {
        cur.expPts += r.expected_points;
      } else {
        const pWin = clamp01(winPct / 100);
        const pTop3 = clamp01(top3Pct / 100);
        const pTop5 = clamp01(top5Pct / 100);
        const pPts = clamp01(ptsPct / 100);
        cur.expPts +=
          pWin * 25 +
          Math.max(0, pTop3 - pWin) * 16.5 +
          Math.max(0, pTop5 - pTop3) * 11 +
          Math.max(0, pPts - pTop5) * 4.2;
      }
      cur.winShare += winPct;
      cur.podShare += top3Pct;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.expPts - a.expPts || b.winShare - a.winShare);
  }, [activeRows]);

  const maxConstructorPts = useMemo(
    () => Math.max(1, ...constructorProjAll.map((c) => c.expPts)),
    [constructorProjAll],
  );

  const constructorProj = showAllConstructors
    ? constructorProjAll
    : constructorProjAll.slice(0, 5);

  const modelBadge = useMemo(() => {
    const cmp = result?.model_comparison ?? [];
    if (cmp.length > 0) {
      const ranked = [...cmp]
        .filter((m) => m.mae != null && Number.isFinite(m.mae))
        .sort((a, b) => Number(a.mae) - Number(b.mae));
      if (ranked.length > 0) {
        return {
          winner: formatCompactModel(ranked[0].model_name),
          runnerUp: ranked[1] ? formatCompactModel(ranked[1].model_name) : null,
          mae: ranked[0].mae,
        };
      }
    }
    if (result?.model_name) {
      return {
        winner: formatCompactModel(result.model_name),
        runnerUp: null,
        mae: result.selection_mae ?? null,
      };
    }
    return null;
  }, [result]);

  const buildCsvString = () => {
    if (!result || sortedRows.length === 0) return '';
    return rowsToCsv(
      [
        'Pos',
        'Driver',
        'DriverName',
        'Team',
        'Grid',
        'Delta',
        'ExpectedFinish',
        'Median',
        'ExpectedPoints',
        'P5',
        'P10',
        'P25',
        'P75',
        'P90',
        'P95',
        'WinPct',
        'PodiumPct',
        'Top5Pct',
        'PointsPct',
        'DnfPct',
        'Strategy',
        'OptimalStops',
        'ActualPos',
        'ActualStatus',
      ],
      sortedRows.map((r) => {
        const gridVal = resolveStartingGrid(r);
        const delta = gridVal != null && r.predicted_position != null ? gridVal - r.predicted_position : null;
        return [
          r.predicted_position,
          r.abbreviation,
          formatDriverName(r.abbreviation, 'full'),
          r.team_name,
          r.is_pit_lane_start ? 'pl' : (gridVal ?? ''),
          delta ?? '',
          fmtFixed(r.expected_finish, 2),
          fmtFixed(r.median_finish ?? r.p50, 1),
          fmtFixed(r.expected_points, 2),
          fmtFixed(r.p5, 1),
          fmtFixed(r.p10, 1),
          fmtFixed(r.p25, 1),
          fmtFixed(r.p75, 1),
          fmtFixed(r.p90, 1),
          fmtFixed(r.p95, 1),
          fmtFixed(pct(r.win_probability), 1),
          fmtFixed(pct(r.top3_probability), 1),
          fmtFixed(pct(r.top5_probability), 1),
          fmtFixed(pct(r.points_probability), 1),
          fmtFixed(pct(r.dnf_probability), 1),
          r.recommended_strategy ?? '',
          r.optimal_stops ?? '',
          r.actual_position ?? '',
          r.actual_status ?? '',
        ];
      }),
    );
  };

  const handleCopyCsv = async () => {
    const csv = buildCsvString();
    if (!csv) return;
    const ok = await copyTextToClipboard(csv);
    flashCsvFeedback(ok ? 'copied' : 'error');
  };

  const handleDownloadCsv = () => {
    const csv = buildCsvString();
    if (!csv || !result) return;
    const slug = result.track_key.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
    const suffix = hasWhatIfOverrides ? '_whatif' : '';
    downloadCsvFile(`apexgrid-${result.year}-${slug}-${result.stage}${suffix}.csv`, csv);
    flashCsvFeedback('downloaded');
  };

  const hasActualResults = useMemo(
    () => Boolean(result?.rows.some((r) => r.actual_position != null || r.actual_status != null)),
    [result],
  );

  const buildExportOptions = (): PredictionExportOptions | null => {
    if (!result || activeRows.length === 0) return null;
    const drivers = [...activeRows]
      .filter((r): r is typeof r & { predicted_position: number } => r.predicted_position != null)
      .sort((a, b) => a.predicted_position - b.predicted_position)
      .map((r) => {
        const gridVal = resolveStartingGrid(r);
        const delta = gridVal != null ? gridVal - r.predicted_position : null;
        return {
          pos: r.predicted_position,
          abbr: r.abbreviation,
          team: r.team_name,
          teamColor: getTeamColor(r.team_name),
          grid: gridVal,
          isPitLaneStart: r.is_pit_lane_start,
          delta,
          expFinish: r.expected_finish,
          winPct: pct(r.win_probability),
          podPct: pct(r.top3_probability),
          ptsPct: pct(r.points_probability),
          dnfPct: pct(r.dnf_probability),
          p10: r.p10,
          p90: r.p90,
          actualPos: r.actual_position,
          actualStatus: r.actual_status,
        };
      });
    if (drivers.length === 0) return null;
    return {
      preset: exportPreset,
      includeActuals: hasActualResults && includeActuals,
      year: result.year,
      displayName: hasWhatIfOverrides ? `${result.display_name} (What-If)` : result.display_name,
      trackKey: hasWhatIfOverrides ? `${result.track_key}_whatif` : result.track_key,
      stageLabel: isPredictionStage(result.stage) ? (STAGE_LABELS[result.stage] || result.stage) : result.stage,
      modelLabel: result.model_name ? formatCompactModel(result.model_name) : undefined,
      weights: result.weights,
      nSimulations: result.n_simulations,
      nSimulationsEstimated: result.n_simulations_estimated,
      drivers,
    };
  };

  const handleDownloadPngExport = () => {
    const opts = buildExportOptions();
    if (!opts) return;
    downloadPredictionCardPng(opts);
  };

  const handleCopyPngExport = async (): Promise<boolean> => {
    const opts = buildExportOptions();
    if (!opts) return false;
    const ok = await copyPredictionCardPng(opts);
    flashPngFeedback(ok ? 'copied' : 'error');
    return ok;
  };
  const tableColCount = hasActualResults ? 12 : 11;
  const sortAttr = (key: SortKey) => ariaSortFor(sortKey, sortDir, key);
  const currentIndex = selectedRound
    ? rounds.findIndex((r) => r.track_key === selectedRound.track_key)
    : -1;
  const canPrev = currentIndex > 0;
  const canNext = currentIndex >= 0 && currentIndex < rounds.length - 1;
  
  const activeStageLabel = effectiveStage
    ? STAGE_LABELS[effectiveStage] || effectiveStage
    : result
      ? STAGE_LABELS[result.stage] || result.stage
      : '-';
  const maxField = Math.max(20, result?.rows.length ?? 20);
  const estTotalLaps = useMemo(() => {
    const topoLaps = selectedRound?.topology?.laps;
    if (topoLaps && topoLaps >= 30 && topoLaps <= 90) return topoLaps;
    return 58;
  }, [selectedRound]);

  const tableElement = (
    <PredictionTable
      sortedRows={sortedRows}
      tableColCount={tableColCount}
      hasActualResults={hasActualResults}
      maxField={maxField}
      dnfThreshold={dnfThreshold}
      selectedDriver={selectedDriver}
      hoveredDriver={hoveredDriver}
      onSelectDriver={setSelectedDriver}
      onHoverDriver={setHoveredDriver}
      sortAttr={sortAttr}
      onToggleSort={toggleSort}
      hasMountedRows={hasMountedRows}
      changedDeltas={changedDeltas}
      changedStageRows={changedStageRows}
      prevStageRows={prevStageRows}
      showStageDelta={showStageDelta}
      whatIfDeltas={whatIfDeltas}
    />
  );

  return (
    <div className="pred-stack">
      <div className="view-heading-bar">
        <h1 className="view-h1">
          {selectedRound
            ? `${selectedRound.display_name} ${year} Race Prediction`
            : `${year} Race Predictions`}
        </h1>
      </div>

      {/* Band 1: Tightened Command Ribbon */}
      <div className="panel pred-ribbon">
        <div className="pred-ribbon-body">
          <div className="pred-ribbon-controls">
            <SeasonSelector year={year} seasons={seasons} onChange={onYearChange} idPrefix="pred" />

            <div className="field pred-ribbon-round-field">
              
              <div className="round-picker-row">
                <RoundStepper
                  canPrev={canPrev}
                  canNext={canNext}
                  onPrev={() => canPrev && onSelectRound(rounds[currentIndex - 1])}
                  onNext={() => canNext && onSelectRound(rounds[currentIndex + 1])}
                />
                <div style={{ flex: '1 1 0%', minWidth: 0 }}>
                  <CustomSelect
                    id="pred-round"
                    value={selectedRound?.track_key || ''}
                    options={rounds.map((r) => ({
                      value: r.track_key,
                      label: `R${String(r.round_number).padStart(2, '0')}- ${r.display_name}${r.is_sprint ? ' (sprint)' : ''}`,
                    }))}
                    onChange={(val) => {
                      const found = rounds.find((r) => r.track_key === val);
                      if (found) onSelectRound(found);
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="field pred-ribbon-stage-field">
              
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {availableStages.length > 1 ? (
                  <div className="pred-stage-stepper" role="group" aria-label="Weekend stage stepper">
                    {availableStages.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        className={`pred-stage-pill${effectiveStage === s.key ? ' active' : ''}`}
                        aria-pressed={effectiveStage === s.key}
                        title={s.label}
                        onClick={() => setStage(s.key)}
                      >
                        {SHORT_STAGE_LABELS[s.key] || s.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="pred-stage-single" title={activeStageLabel}>
                    <span className="status-dot online" aria-hidden="true" />
                    {activeStageLabel}
                  </span>
                )}
                {evictionNotice && (
                  <span className="badge badge-amber mono" role="status" aria-live="polite">
                    {evictionNotice}
                  </span>
                )}
                <button
                  type="button"
                  className={`whatif-sim-btn${whatIfOpen || whatIfOverrideCount > 0 ? ' active' : ''}`}
                  aria-expanded={whatIfOpen}
                  disabled={!result || result.rows.length === 0}
                  onClick={() => setWhatIfOpen((v) => !v)}
                  title="Open What-If Grid, Weather & DNF Simulator"
                >
                  <SlidersHorizontal size={11} aria-hidden="true" />
                  <span>What-if sim</span>
                  {whatIfOverrideCount > 0 && (
                    <span className="whatif-sim-badge">{whatIfOverrideCount}</span>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="pred-ribbon-actions">
            
            <ExportPopoverPanel
              triggerDisabled={!result || result.rows.length === 0}
              ariaLabel="Export PNG and CSV options"
              presetGroupLabel="Export layout preset"
              presets={[
                { key: 'podium', label: 'Podium Card', meta: '1200×630 · Social share' },
                { key: 'top10', label: 'Podium + Top 10', meta: '1200×1040 · Broadcast sheet' },
                { key: 'full', label: 'Full Grid (22 Cars)', meta: '1200×1320 · Complete classification' },
              ]}
              preset={exportPreset}
              onPresetChange={setExportPreset}
              pngFeedback={pngFeedback}
              csvFeedback={csvFeedback}
              pngDisabled={!result || result.rows.length < 3}
              csvDisabled={sortedRows.length === 0}
              onDownloadPng={handleDownloadPngExport}
              onCopyPng={handleCopyPngExport}
              onDownloadCsv={handleDownloadCsv}
              onCopyCsv={handleCopyCsv}
              extraContent={
                hasActualResults ? (
                  <label className="pred-export-check">
                    <input
                      type="checkbox"
                      checked={includeActuals}
                      onChange={(e) => setIncludeActuals(e.target.checked)}
                    />
                    <span>Include Actuals</span>
                  </label>
                ) : null
              }
            />
          </div>
        </div>
      </div>

      {/* Full-Width Error Placement */}
      {(error || (roundsError && !result)) && (
        <ErrorBanner
          message={error || `Archive Error: ${roundsError}`}
          onRetry={error ? retry : onRefreshArchive}
        />
      )}

      {/* Loading Skeleton */}
      {(loading || roundsLoading) ? (
        <div className="view-skeleton" aria-live="polite" aria-busy="true">
          <div className="skeleton skeleton-card" style={{ height: 52 }} />
          <div className="pred-podium-stage" style={{ padding: 0 }}>
            <div className="skeleton skeleton-card" style={{ height: 96 }} />
            <div className="skeleton skeleton-card" style={{ height: 118 }} />
            <div className="skeleton skeleton-card" style={{ height: 88 }} />
          </div>
          <div className="skeleton skeleton-card" style={{ height: 36 }} />
          <div className="panel">
            <div className="panel-body">
              {Array.from({ length: 20 }).map((_, i) => (
                <div key={i} className="skeleton skeleton-row" />
              ))}
            </div>
          </div>
        </div>
      ) : !result ? (
        <div className="panel">
          <div className="panel-body" style={{ color: 'var(--text-secondary)', padding: 36, textAlign: 'center' }}>
            No archived {year} prediction found for the selected season or round.
          </div>
        </div>
      ) : (
        <>
          {prevStageError && (
            <div className="warning-box" role="status">
              {prevStageError}
            </div>
          )}
          {result.warnings && result.warnings.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {result.warnings.map((w, idx) => (
                <div key={idx} className="warning-box" role="status">
                  {w}
                </div>
              ))}
            </div>
          )}

          {/* Band 2: Elevated Summary Strip */}
          <div className="pred-summary-grid">
            <PodiumStage
              top3Podium={top3Podium}
              animPodWins={animPodWins}
              animPodTop3s={animPodTop3s}
              selectedDriver={selectedDriver}
              winnerEdge={simTelemetry?.winnerEdge}
              leaderAbbr={simTelemetry?.leaderAbbr}
              whatIfDeltas={whatIfDeltas}
              onSelectDriver={handlePodiumClick}
            />

            <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="panel-header" style={{ padding: '8px 12px' }}>
                <span className="panel-title">
                  Constructor Projections ({showAllConstructors ? `All ${constructorProjAll.length}` : 'Top 5'})
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {selectedTeam && (
                    <button
                      type="button"
                      className="btn-markings active"
                      onClick={() => setSelectedTeam(null)}
                    >
                      Clear ×
                    </button>
                  )}
                  {constructorProjAll.length > 5 && (
                    <button
                      type="button"
                      className={`btn-markings ${showAllConstructors ? 'active' : ''}`}
                      aria-pressed={showAllConstructors}
                      onClick={() => setShowAllConstructors((v) => !v)}
                    >
                      {showAllConstructors ? 'Top 5' : `All (${constructorProjAll.length})`}
                    </button>
                  )}
                </div>
              </div>
              <div className="pred-constructor-strip" style={{ padding: '10px 12px', flex: 1 }}>
                  {constructorProj.map((c) => {
                    const activeTeam = selectedTeam === c.team;
                    const tColor = getTeamColor(c.team);
                    const barW = Math.max(4, (c.expPts / maxConstructorPts) * 100);
                    return (
                      <button
                        key={c.team}
                        type="button"
                        className={`pred-constructor-card${activeTeam ? ' is-active' : ''}`}
                        aria-pressed={activeTeam}
                        title={
                          hasTrueExpectedPoints
                            ? `Filter table by ${c.team}. Monte Carlo expected points sum. W = sum of driver Win%, P = expected podium finishes (sum of driver Pod%, up to 200%).`
                            : `Filter table by ${c.team}. Bucketed estimate (~) from Win/Top-3/Top-5/Points probabilities (expected_points not in archive). W = sum of driver Win%, P = expected podium finishes (sum of driver Pod%, up to 200%).`
                        }
                        onClick={() => setSelectedTeam(activeTeam ? null : c.team)}
                      >
                        <div className="pred-constructor-top">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span className="team-stripe" style={{ background: tColor, height: 12 }} />
                            <span style={{ fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {c.team}
                            </span>
                          </div>
                          <div className="mono" style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexShrink: 0 }}>
                            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--ice)' }}>
                              {hasTrueExpectedPoints ? c.expPts.toFixed(1) : `~${c.expPts.toFixed(1)}`} pts
                            </span>
                            <span
                              style={{ fontSize: 11, color: 'var(--text-muted)' }}
                              title="W: sum of driver Win% · P: expected podium finishes (sum of driver Pod%, up to 200%)"
                            >
                              W {c.winShare.toFixed(0)}% · P {c.podShare.toFixed(0)}%
                            </span>
                          </div>
                        </div>
                        <span className="pred-constructor-bar" aria-hidden="true">
                          <span style={{ width: `${barW}%`, background: tColor }} />
                        </span>
                      </button>
                    );
                  })}
                </div>

              <div className="pred-risk-strip">
                <div className="pred-risk-item" title="Average half-width of the P10–P90 Monte Carlo finish band: (P90 − P10) / 2">
                  <span className="pred-risk-label">Vol</span>
                  <strong style={{ color: 'var(--text)' }}>
                    {simTelemetry?.avgVol != null ? `±${(simTelemetry.avgVol / 2).toFixed(1)}` : '-'}
                  </strong>
                </div>
                <div className="pred-risk-item" title="Expected finishers and mean DNF probability across the grid">
                  <span className="pred-risk-label">DNF</span>
                  <strong style={{ color: 'var(--green)' }}>
                    {simTelemetry ? `${simTelemetry.expFinishers.toFixed(1)}/${simTelemetry.totalDrivers} · ${simTelemetry.meanDnfPct.toFixed(1)}%` : '-'}
                  </strong>
                </div>
                <div
                  className="pred-risk-item"
                  title={
                    result.n_simulations_estimated
                      ? 'Simulation draw count not exported in archive JSON; showing default estimate.'
                      : 'Monte Carlo simulation draws'
                  }
                >
                  <span className="pred-risk-label">Draws</span>
                  <strong style={{ color: 'var(--text-secondary)' }}>
                    {result.n_simulations_estimated
                      ? `~${result.n_simulations.toLocaleString()}`
                      : result.n_simulations.toLocaleString()}
                  </strong>
                </div>
                {stopDistribution && (
                  <div className="pred-risk-stop">
                    <span className="pred-risk-label">Stops</span>
                    <div className="pred-stop-chips" role="group" aria-label="Filter by optimal pit stops">
                      {[
                        { val: 1, label: `1S:${stopDistribution.s1}`, color: 'var(--ice)', count: stopDistribution.s1 },
                        { val: 2, label: `2S:${stopDistribution.s2}`, color: 'var(--amber)', count: stopDistribution.s2 },
                        { val: 3, label: `3+:${stopDistribution.s3}`, color: 'var(--text-secondary)', count: stopDistribution.s3 },
                      ]
                        .filter((seg) => seg.count > 0)
                        .map((seg) => (
                          <button
                            key={seg.val}
                            type="button"
                            className={`pred-stop-chip${stopFilter === seg.val ? ' active' : ''}`}
                            aria-pressed={stopFilter === seg.val}
                            style={{ borderColor: stopFilter === seg.val ? seg.color : undefined }}
                            onClick={() => setStopFilter((cur) => (cur === seg.val ? null : seg.val))}
                          >
                            <span className="pred-stop-dot" style={{ background: seg.color }} aria-hidden="true" />
                            {seg.label}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {whatIfRendered && result && (
            <div className={`pred-detail-collapse${whatIfClosing ? ' closing' : ''}`}>
              <div style={{ minHeight: 0 }}>
                <div className="panel" style={{ overflow: 'hidden' }}>
                  <WhatIfSandbox
                    rows={result.rows}
                    scenario={whatIfScenario}
                    hasOverrides={hasWhatIfOverrides}
                    nSimulations={whatIfSim?.nSimulations ?? whatIfScenario.nSimulations ?? 2500}
                    onChangeScenario={setWhatIfScenario}
                    onReset={() => setWhatIfScenario(createDefaultWhatIfScenario())}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Band 4 (with merged Band 3 toolbar): Timing Table & Views */}
          <div className="panel pred-table-panel">
            <div className="panel-header pred-table-header">
              <div className="pred-table-title-row">
                <div className="panel-title">
                  <Gauge size={13} color="var(--text-secondary)" aria-hidden="true" />
                  {selectedRound
                    ? `${selectedRound.display_name} ${year} · ${activeStageLabel}`
                    : `${result.display_name} ${result.year} · ${activeStageLabel}`}
                </div>
                <div className="pred-header-right">
                  {modelBadge && (
                    <button
                      type="button"
                      className="pred-model-pill"
                      onClick={() => onOpenEvaluation?.()}
                      title={
                        modelBadge.runnerUp
                          ? `Winning model vs ${modelBadge.runnerUp}. Click to inspect Evaluation.`
                          : 'Click to inspect Evaluation'
                      }
                    >
                      <span>{modelBadge.winner}</span>
                      {modelBadge.mae != null && <strong>MAE {modelBadge.mae.toFixed(2)}</strong>}
                    </button>
                  )}
                  <div className="pred-view-toggle" role="group" aria-label="Prediction layout mode">
                    {(['table', 'split'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`pred-view-btn${viewMode === m ? ' active' : ''}`}
                        aria-pressed={viewMode === m}
                        onClick={() => setViewMode(m)}
                      >
                        {m === 'table' ? 'Table' : 'Split'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="pred-toolbar-merged">
                <div className="pred-filter-left">
                  <div className="pred-search-wrap">
                    <input
                      type="text"
                      className="pred-search-input"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setSearchQuery('');
                      }}
                      placeholder="Filter driver / team…"
                      aria-label="Filter drivers, teams, or strategies"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="pred-search-clear"
                        aria-label="Clear search"
                        onClick={() => setSearchQuery('')}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="pred-filter-chips" data-scroll-container role="group" aria-label="Quick driver filters">
                    {(
                      [
                        { key: 'all', label: 'All' },
                        { key: 'top10', label: 'Top 10' },
                        { key: 'high_dnf', label: `High DNF ≥${dnfThreshold}% (${highDnfCount})` },
                        { key: 'pinned', label: `Pinned (${pinnedDrivers.length})` },
                      ] as const
                    ).map((chip) => (
                      <button
                        key={chip.key}
                        type="button"
                        className={`pred-chip-btn${quickFilter === chip.key ? ' active' : ''}`}
                        aria-pressed={quickFilter === chip.key}
                        onClick={() => setQuickFilter(chip.key)}
                      >
                        {chip.label}
                      </button>
                    ))}
                    {selectedTeam && (
                      <button
                        type="button"
                        className="pred-chip-btn is-team"
                        onClick={() => setSelectedTeam(null)}
                        aria-label={`Clear team filter ${selectedTeam}`}
                      >
                        <span className="pred-stop-dot" style={{ background: getTeamColor(selectedTeam) }} aria-hidden="true" />
                        {selectedTeam}
                        <X size={10} aria-hidden="true" />
                      </button>
                    )}
                    {stopFilter !== null && (
                      <button
                        type="button"
                        className="pred-chip-btn is-team"
                        onClick={() => setStopFilter(null)}
                      >
                        {stopFilter >= 3 ? '3+ stops' : `${stopFilter}-stop`}
                        <X size={10} aria-hidden="true" />
                      </button>
                    )}
                    {previousStageKey && (
                      <button
                        type="button"
                        className={`pred-chip-btn${showStageDelta ? ' active' : ''}`}
                        aria-pressed={showStageDelta}
                        onClick={() => setShowStageDelta((v) => !v)}
                        title={`Show position shift vs ${STAGE_LABELS[previousStageKey] || previousStageKey}`}
                      >
                        Stage Δ
                      </button>
                    )}
                    {pinnedDrivers.map((abbr) => (
                      <button
                        key={`unpin-${abbr}`}
                        type="button"
                        className="pred-chip-btn is-pinned"
                        aria-label={`Unpin ${abbr}`}
                        onClick={() => togglePinDriver(abbr)}
                      >
                        <Pin size={10} aria-hidden="true" />
                        {abbr}
                        <X size={10} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>

                <span className="pred-filter-status" aria-live="polite">
                  {sortedRows.length} / {activeRows.length} drivers
                </span>
              </div>
            </div>

            <div key={viewMode} className="apex-tab-enter">
              {viewMode === 'table' && tableElement}
              {viewMode === 'split' && (
                <>
                  <div className="pred-split-mobile-tabs" role="tablist" aria-label="Split view section">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mobileSplitTab === 'table'}
                      className={`sub-tab${mobileSplitTab === 'table' ? ' active' : ''}`}
                      onClick={() => setMobileSplitTab('table')}
                    >
                      Table
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mobileSplitTab === 'insights'}
                      className={`sub-tab${mobileSplitTab === 'insights' ? ' active' : ''}`}
                      onClick={() => setMobileSplitTab('insights')}
                    >
                      Insights
                    </button>
                  </div>
                  <div className="pred-split-grid">
                    <div className={`pred-split-col${mobileSplitTab === 'insights' ? ' is-hidden-mobile' : ''}`}>{tableElement}</div>
                    <div className={`pred-split-col pred-split-bands${mobileSplitTab === 'table' ? ' is-hidden-mobile' : ''}`}>
                      <PredictionSplitPanels
                        splitPanel={splitPanel}
                        onSplitPanelChange={setSplitPanel}
                        activeRows={activeRows}
                        sortedRows={sortedRows}
                        selectedDriver={selectedDriver}
                        onSelectDriver={setSelectedDriver}
                        onPodiumClick={handlePodiumClick}
                        hasActualResults={hasActualResults}
                        maxField={maxField}
                        estTotalLaps={estTotalLaps}
                        dnfThreshold={dnfThreshold}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
