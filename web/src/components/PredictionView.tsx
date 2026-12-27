import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, Copy, Download, Gauge, Pin, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api';
import { getTeamColor } from '../teams';
import { usePinnedFavorites } from '../hooks/usePinnedFavorites';
import {
  copyPredictionCardPng,
  copyTextToClipboard,
  downloadCsvFile,
  downloadPredictionCardPng,
  rowsToCsv,
  type PredictionExportOptions,
  type PredictionExportPreset,
} from '../utils/export';
import { formatWeekendRange } from '../utils/schedule';
import { CustomSelect } from './CustomSelect';
import { ErrorBanner } from './ErrorBanner';
import { RoundStepper } from './RoundStepper';
import { SeasonSelector } from './SeasonSelector';
import { WhatIfSandbox } from './WhatIfSandbox';
import {
  createDefaultWhatIfScenario,
  hasWhatIfModifications,
  runWhatIfSimulation,
  type WhatIfScenario,
} from '../utils/whatIfSim';
import {
  STAGE_LABELS,
  ariaSortFor,
  formatCompactModel,
  formatStatusFallback,
  getPodiumColorVar,
  isClassifiedStatus,
  isDnsStatus,
  normalizePct,
} from '../utils/format';
import type {
  DriverPredictionRow,
  PredictionResultPayload,
  PredictionStage,
  RoundSummary,
} from '../types';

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

const DEFAULT_STANDARD_STAGES: PredictionStage[] = [
  'pre_fp1',
  'after_fp1',
  'after_fp2',
  'after_fp3',
  'after_qualifying',
  'before_race',
  'post_race',
];

const SHORT_STAGE_LABELS: Record<string, string> = {
  pre_fp1: 'PRE',
  after_fp1: 'FP1',
  after_fp2: 'FP2',
  after_fp3: 'FP3',
  after_sprint_qualifying: 'SQ',
  after_sprint_race: 'SPR',
  after_qualifying: 'Q',
  before_race: 'GRID',
  post_race: 'RACE',
};

type SortKey =
  | 'predicted_position'
  | 'abbreviation'
  | 'actual_starting_grid'
  | 'delta'
  | 'expected_finish'
  | 'p10_p90_spread'
  | 'win_probability'
  | 'top3_probability'
  | 'points_probability'
  | 'dnf_probability'
  | 'recommended_strategy'
  | 'actual_position';

type QuickFilter = 'all' | 'top10' | 'high_dnf' | 'pinned';
type SplitPanel = 'flow' | 'odds' | 'focus' | 'stints' | 'pulse';

const SPLIT_PANELS: Array<{ key: SplitPanel; label: string; title: string }> = [
  { key: 'flow', label: 'FLOW', title: 'Grid → Predicted → Actual dumbbell flow' },
  { key: 'odds', label: 'ODDS', title: '100% stacked outcome probability bars' },
  { key: 'focus', label: 'FOCUS', title: 'Selected driver & teammate inspector' },
  { key: 'stints', label: 'STINTS', title: 'Pit strategy & tyre stint timeline' },
  { key: 'pulse', label: 'PULSE', title: 'Win threats, biggest movers & DNF risk' },
];

function parseAllPitLaps(raw: string | null | undefined): number[] {
  if (!raw) return [];
  const parenMatch = raw.match(/\(([^)]+)\)/);
  const inner = parenMatch ? parenMatch[1] : raw;
  const lapSection = inner.match(/L(?:ap)?\s*([\d,\s/&+-]+)/i);
  if (!lapSection) return [];
  return lapSection[1]
    .split(/[,/&-]+/)
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0 && n < 120);
}

function fmtFixed(val: number | null | undefined, digits: number): string {
  return val != null && Number.isFinite(val) ? val.toFixed(digits) : '';
}

function pct(val: number | null | undefined): number {
  return normalizePct(val, 'percent') ?? 0;
}

function formatPosRange(low: number | null | undefined, high: number | null | undefined): string {
  if (low == null || high == null) return '—';
  return `P${Math.round(low)}–P${Math.round(high)}`;
}

function clamp01(val: number): number {
  return Math.min(1, Math.max(0, val));
}

function getStrategyAccent(stops: number | null | undefined): string {
  if (stops === 1) return 'var(--cyan)';
  if (stops === 2) return 'var(--amber)';
  if (stops != null && stops >= 3) return 'var(--red)';
  return 'var(--text-muted)';
}

interface ParsedStrategy {
  compounds: string[];
  lapLabel: string | null;
  stopsLabel: string;
}

function parseStrategy(raw: string | null | undefined, optimalStops: number | null | undefined): ParsedStrategy | null {
  if (!raw) return null;
  const stopsMatch = raw.match(/(\d+)\s*-?\s*stop/i);
  const stopsLabel = stopsMatch
    ? `${stopsMatch[1]}S`
    : optimalStops != null
      ? `${optimalStops}S`
      : '—';
  const parenMatch = raw.match(/\(([^)]+)\)/);
  const inner = parenMatch ? parenMatch[1] : raw;
  const lapMatch = inner.match(/L(?:ap)?\s*(\d+(?:\s*[,/&-]\s*\d+)*)/i);
  const lapLabel = lapMatch ? `L${lapMatch[1].replace(/\s+/g, '')}` : null;
  const compTokens = inner
    .split(/[\s,]+/)[0]
    ?.split(/[-/>]+/)
    .map((c) => c.trim().toUpperCase())
    .filter((c) => ['S', 'M', 'H', 'I', 'W', 'SOFT', 'MED', 'MEDIUM', 'HARD', 'INTER', 'WET'].includes(c))
    .map((c) => c[0]);
  return {
    compounds: compTokens ?? [],
    lapLabel,
    stopsLabel,
  };
}

function compoundColor(code: string): string {
  if (code === 'S') return '#e10600';
  if (code === 'M') return '#f5b700';
  if (code === 'H') return '#e5e7eb';
  if (code === 'I') return '#22c55e';
  if (code === 'W') return '#00d4ff';
  return 'var(--text-muted)';
}

function getStrategySortValue(r: DriverPredictionRow): number | null {
  const parsed = parseStrategy(r.recommended_strategy, r.optimal_stops);
  if (r.optimal_stops == null && !parsed) return null;
  const stops = r.optimal_stops ?? (parsed ? parseInt(parsed.stopsLabel, 10) || 9 : 9);
  const lapMatch = r.recommended_strategy?.match(/L(?:ap)?\s*(\d+)/i);
  const lap = lapMatch ? Number(lapMatch[1]) : 99;
  const delta = r.strategy_delta_sec != null && Number.isFinite(r.strategy_delta_sec) ? r.strategy_delta_sec : 0;
  return stops * 10000 + lap * 100 + delta;
}

function getSortValue(r: DriverPredictionRow, key: SortKey): string | number | null {
  if (key === 'delta') {
    const g = r.actual_starting_grid ?? r.qualifying_position;
    const p = r.predicted_position;
    return g != null && p != null ? g - p : null;
  }
  if (key === 'p10_p90_spread') {
    return r.p90 != null && r.p10 != null ? r.p90 - r.p10 : null;
  }
  if (key === 'recommended_strategy') {
    return getStrategySortValue(r);
  }
  if (key === 'actual_position') {
    if (r.actual_position != null && Number.isFinite(r.actual_position)) {
      const classified = r.actual_status != null ? isClassifiedStatus(r.actual_status) : true;
      return classified ? r.actual_position : 100 + r.actual_position;
    }
    return null;
  }
  if (
    key === 'win_probability' ||
    key === 'top3_probability' ||
    key === 'points_probability' ||
    key === 'dnf_probability'
  ) {
    return pct(r[key]);
  }
  const raw = r[key];
  return raw === undefined ? null : raw;
}

function posToPct(pos: number, maxField: number): number {
  return ((Math.max(1, Math.min(maxField, pos)) - 1) / Math.max(1, maxField - 1)) * 100;
}

function getActErrorInfo(predPos: number | null, actPos: number | null | undefined, actClassified: boolean) {
  if (!actClassified || predPos == null || actPos == null) return null;
  const diff = predPos - actPos; // positive = finished better than predicted
  const abs = Math.abs(diff);
  const cls = abs <= 1 ? 'hit' : abs === 2 ? 'close' : 'miss';
  const label = diff === 0 ? '±0' : diff > 0 ? `+${diff}` : `${diff}`;
  return { diff, abs, cls, label };
}

function StrategyPill({ strategy, stops }: { strategy: string | null | undefined; stops: number | null | undefined }) {
  const parsed = parseStrategy(strategy, stops);
  if (!parsed) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  return (
    <span className="pred-strategy-pill" style={{ borderColor: getStrategyAccent(stops) }} title={strategy ?? undefined}>
      <span className="pred-strat-stops">{parsed.stopsLabel}</span>
      {parsed.compounds.length > 0 && (
        <span className="pred-comp-dots" aria-hidden="true">
          {parsed.compounds.map((c, i) => (
            <span
              key={`${c}-${i}`}
              className="pred-comp-dot"
              style={{ borderColor: compoundColor(c), color: compoundColor(c) }}
            >
              {c}
            </span>
          ))}
        </span>
      )}
      {parsed.lapLabel && <span className="pred-strat-lap">{parsed.lapLabel}</span>}
    </span>
  );
}

function DistributionWhisker({
  row,
  maxField,
  hasActualResults,
  tall = false,
}: {
  row: DriverPredictionRow;
  maxField: number;
  hasActualResults: boolean;
  tall?: boolean;
}) {
  const p5 = row.p5 != null ? posToPct(row.p5, maxField) : null;
  const p10 = row.p10 != null ? posToPct(row.p10, maxField) : null;
  const p25 = row.p25 != null ? posToPct(row.p25, maxField) : null;
  const p75 = row.p75 != null ? posToPct(row.p75, maxField) : null;
  const p90 = row.p90 != null ? posToPct(row.p90, maxField) : null;
  const p95 = row.p95 != null ? posToPct(row.p95, maxField) : null;
  const med = row.median_finish ?? row.p50;
  const medPct = med != null ? posToPct(med, maxField) : null;
  const expPct = row.expected_finish != null ? posToPct(row.expected_finish, maxField) : null;
  const actClassified =
    row.actual_status != null ? isClassifiedStatus(row.actual_status) : row.actual_position != null;
  const actPct =
    hasActualResults && actClassified && row.actual_position != null
      ? posToPct(row.actual_position, maxField)
      : null;
  const p10Tick = posToPct(10, maxField);

  return (
    <div className={`pred-whisker${tall ? ' pred-whisker-tall' : ''}`} aria-hidden="true">
      <span className="pred-whisker-p10-tick" style={{ left: `${p10Tick}%` }} />
      {p5 != null && p95 != null && (
        <span
          className="pred-whisker-tail"
          style={{ left: `${Math.min(p5, p95)}%`, width: `${Math.max(1, Math.abs(p95 - p5))}%` }}
        />
      )}
      {p10 != null && p90 != null && (
        <span
          className="pred-whisker-band"
          style={{ left: `${Math.min(p10, p90)}%`, width: `${Math.max(2, Math.abs(p90 - p10))}%` }}
        />
      )}
      {p25 != null && p75 != null && (
        <span
          className="pred-whisker-iqr"
          style={{ left: `${Math.min(p25, p75)}%`, width: `${Math.max(2, Math.abs(p75 - p25))}%` }}
        />
      )}
      {medPct != null && <span className="pred-whisker-med" style={{ left: `${medPct}%` }} />}
      {expPct != null && <span className="pred-whisker-exp" style={{ left: `${expPct}%` }} />}
      {actPct != null && <span className="pred-whisker-act" style={{ left: `${actPct}%` }} />}
    </div>
  );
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
  const [stage, setStage] = useState<PredictionStage>(initialStage || 'post_race');
  const [viewMode, setViewMode] = useState<PredViewMode>(initialViewMode);
  const [splitPanel, setSplitPanel] = useState<SplitPanel>('flow');
  const [showStageDelta, setShowStageDelta] = useState(false);
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [whatIfScenario, setWhatIfScenario] = useState<WhatIfScenario>(() => createDefaultWhatIfScenario());
  const [prevStageRows, setPrevStageRows] = useState<Map<string, number>>(new Map());
  const [result, setResult] = useState<PredictionResultPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey>('predicted_position');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [stopFilter, setStopFilter] = useState<number | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(initialTeam);
  const [showAllConstructors, setShowAllConstructors] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<string | null>(null);
  const [hoveredDriver, setHoveredDriver] = useState<string | null>(null);
  const hasMountedRowsRef = useRef(false);
  const prevInitialStageRef = useRef<PredictionStage | undefined>(initialStage);
  const prevRoundKeyRef = useRef<string | null>(null);
  const prevDeltasRef = useRef<Map<string, number | null>>(new Map());
  const deltaTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const pendingScrollDriverRef = useRef<string | null>(null);
  const appliedInitialPinsRef = useRef(false);
  const [changedDeltas, setChangedDeltas] = useState<Set<string>>(() => new Set());
  const [csvFeedback, setCsvFeedback] = useState<'idle' | 'copied' | 'downloaded' | 'error'>('idle');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPreset, setExportPreset] = useState<PredictionExportPreset>('podium');
  const [includeActuals, setIncludeActuals] = useState(true);
  const [pngFeedback, setPngFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const exportWrapRef = useRef<HTMLDivElement | null>(null);
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pngTimerRef = useRef<number | null>(null);
  const { pinnedDrivers, isDriverPinned, isPinnedRow, togglePinDriver } = usePinnedFavorites();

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
    return () => {
      if (deltaTimerRef.current !== null) window.clearTimeout(deltaTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    };
  }, []);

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

  const availableStages = useMemo<{ key: PredictionStage; label: string }[]>(() => {
    if (!selectedRound) {
      return DEFAULT_STANDARD_STAGES.map((k) => ({ key: k, label: STAGE_LABELS[k] || k }));
    }
    const cached = selectedRound.cached_stages;
    const keys =
      cached.length > 0
        ? selectedRound.stages.length > 0
          ? selectedRound.stages.map((s) => s.key).filter((k) => cached.includes(k))
          : cached
        : [];
    return keys.map((k) => ({
      key: k as PredictionStage,
      label: STAGE_LABELS[k as PredictionStage] || k,
    }));
  }, [selectedRound]);

  const effectiveStage = useMemo<PredictionStage | null>(() => {
    if (availableStages.length === 0) return null;
    if (availableStages.some((s) => s.key === stage)) return stage;
    return (
      availableStages.find((s) => s.key === 'post_race')?.key ||
      availableStages[availableStages.length - 1]?.key ||
      null
    );
  }, [availableStages, stage]);

  const previousStageKey = useMemo<PredictionStage | null>(() => {
    if (!effectiveStage || availableStages.length < 2) return null;
    const idx = availableStages.findIndex((s) => s.key === effectiveStage);
    if (idx <= 0) return null;
    return availableStages[idx - 1].key;
  }, [availableStages, effectiveStage]);

  useEffect(() => {
    if (effectiveStage) onStageChange?.(effectiveStage);
  }, [effectiveStage, onStageChange]);

  useEffect(() => {
    if (initialStage && initialStage !== prevInitialStageRef.current) {
      prevInitialStageRef.current = initialStage;
      if (availableStages.some((s) => s.key === initialStage)) {
        setStage(initialStage);
      }
    }
  }, [initialStage, availableStages]);

  useEffect(() => {
    const roundKey = `${year}:${selectedRound?.track_key ?? ''}`;
    if (prevRoundKeyRef.current && prevRoundKeyRef.current !== roundKey) {
      setSelectedTeam(null);
      setStopFilter(null);
      setWhatIfScenario(createDefaultWhatIfScenario());
    }
  }, [year, selectedRound?.track_key]);

  useEffect(() => {
    if (!selectedRound || !effectiveStage) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    const roundKey = `${year}:${selectedRound.track_key}`;
    const isSameRound = prevRoundKeyRef.current === roundKey;
    prevRoundKeyRef.current = roundKey;
    if (!isSameRound) {
      prevDeltasRef.current = new Map();
      setChangedDeltas(new Set());
    }
    setLoading(true);
    setError(null);
    setSelectedDriver(null);
    setResult((prev) => (prev && prev.year !== year ? null : prev));
    api
      .prediction(year, selectedRound.track_key, effectiveStage, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const nextDeltas = new Map<string, number | null>();
        const changed = new Set<string>();
        res?.rows.forEach((r) => {
          const gridVal = r.actual_starting_grid ?? r.qualifying_position;
          const predPos = r.predicted_position;
          const d = gridVal != null && predPos != null ? gridVal - predPos : null;
          nextDeltas.set(r.abbreviation, d);
          if (
            isSameRound &&
            prevDeltasRef.current.size > 0 &&
            prevDeltasRef.current.has(r.abbreviation) &&
            prevDeltasRef.current.get(r.abbreviation) !== d
          ) {
            changed.add(r.abbreviation);
          }
        });
        prevDeltasRef.current = nextDeltas;
        setChangedDeltas(changed);
        if (changed.size > 0) {
          if (deltaTimerRef.current !== null) window.clearTimeout(deltaTimerRef.current);
          deltaTimerRef.current = window.setTimeout(() => {
            setChangedDeltas(new Set());
            deltaTimerRef.current = null;
          }, 640);
        }
        hasMountedRowsRef.current = true;
        setResult(res);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        setResult(null);
        setError(err instanceof Error ? err.message : 'Unable to load archived prediction');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [year, selectedRound, effectiveStage, retryNonce]);

  useEffect(() => {
    if (!showStageDelta || !selectedRound || !previousStageKey) {
      setPrevStageRows(new Map());
      return;
    }
    const controller = new AbortController();
    api
      .prediction(year, selectedRound.track_key, previousStageKey, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || !res) return;
        const m = new Map<string, number>();
        res.rows.forEach((r) => {
          if (r.predicted_position != null) m.set(r.abbreviation, r.predicted_position);
        });
        setPrevStageRows(m);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPrevStageRows(new Map());
      });
    return () => controller.abort();
  }, [showStageDelta, selectedRound, previousStageKey, year]);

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
  }, [result]);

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
        const gridVal = r.actual_starting_grid ?? r.qualifying_position;
        const delta = gridVal != null && r.predicted_position != null ? gridVal - r.predicted_position : null;
        return [
          r.predicted_position,
          r.abbreviation,
          r.team_name,
          r.is_pit_lane_start ? 'PL' : (gridVal ?? ''),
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

  const setTimedFeedback = (state: 'copied' | 'downloaded' | 'error') => {
    setCsvFeedback(state);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCsvFeedback('idle');
      copyTimerRef.current = null;
    }, 2200);
  };

  const handleCopyCsv = async () => {
    const csv = buildCsvString();
    if (!csv) return;
    const ok = await copyTextToClipboard(csv);
    setTimedFeedback(ok ? 'copied' : 'error');
  };

  const handleDownloadCsv = () => {
    const csv = buildCsvString();
    if (!csv || !result) return;
    const slug = result.track_key.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
    const suffix = hasWhatIfOverrides ? '_whatif' : '';
    downloadCsvFile(`apexgrid-${result.year}-${slug}-${result.stage}${suffix}.csv`, csv);
    setTimedFeedback('downloaded');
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
        const gridVal = r.actual_starting_grid ?? r.qualifying_position;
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
      stageLabel: STAGE_LABELS[result.stage as PredictionStage] || result.stage,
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
    setExportOpen(false);
  };

  const handleCopyPngExport = async () => {
    const opts = buildExportOptions();
    if (!opts) return;
    const ok = await copyPredictionCardPng(opts);
    setPngFeedback(ok ? 'copied' : 'error');
    if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    pngTimerRef.current = window.setTimeout(() => {
      setPngFeedback('idle');
      pngTimerRef.current = null;
    }, 2200);
    if (ok) setExportOpen(false);
  };
  const tableColCount = hasActualResults ? 12 : 11;
  const sortAttr = (key: SortKey) => ariaSortFor(sortKey, sortDir, key);
  const currentIndex = selectedRound
    ? rounds.findIndex((r) => r.track_key === selectedRound.track_key)
    : -1;
  const canPrev = currentIndex > 0;
  const canNext = currentIndex >= 0 && currentIndex < rounds.length - 1;
  const weekendRangeLabel = selectedRound
    ? formatWeekendRange(
        selectedRound.weekend_start_utc,
        selectedRound.weekend_end_utc,
        selectedRound.event_date,
        selectedRound.timezone,
      )
    : null;
  const activeStageLabel = effectiveStage
    ? STAGE_LABELS[effectiveStage] || effectiveStage
    : result
      ? STAGE_LABELS[result.stage] || result.stage
      : '—';
  const maxField = Math.max(20, result?.rows.length ?? 20);
  const estTotalLaps = useMemo(() => {
    const topoLaps = selectedRound?.topology?.laps;
    if (topoLaps && topoLaps >= 30 && topoLaps <= 90) return topoLaps;
    return 58;
  }, [selectedRound]);

  const focusedRow = useMemo(() => {
    if (activeRows.length === 0) return null;
    if (selectedDriver) {
      const hit = activeRows.find((r) => r.abbreviation === selectedDriver);
      if (hit) return hit;
    }
    return sortedRows[0] ?? activeRows[0] ?? null;
  }, [activeRows, selectedDriver, sortedRows]);

  const teammateRow = useMemo(() => {
    if (!focusedRow || activeRows.length === 0) return null;
    return (
      activeRows.find(
        (r) => r.team_name === focusedRow.team_name && r.abbreviation !== focusedRow.abbreviation,
      ) ?? null
    );
  }, [activeRows, focusedRow]);

  const pulseData = useMemo(() => {
    if (activeRows.length === 0) return null;
    const rows = activeRows;
    const winThreats = [...rows]
      .sort((a, b) => pct(b.win_probability) - pct(a.win_probability))
      .slice(0, 5);
    const movers = rows
      .map((r) => {
        const g = r.actual_starting_grid ?? r.qualifying_position;
        const p = r.predicted_position;
        const d = g != null && p != null ? g - p : null;
        return { row: r, delta: d };
      })
      .filter((x): x is { row: DriverPredictionRow; delta: number } => x.delta !== null && x.delta !== 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 6);
    const dnfWatch = [...rows]
      .sort((a, b) => pct(b.dnf_probability) - pct(a.dnf_probability))
      .slice(0, 5);
    return { winThreats, movers, dnfWatch };
  }, [result]);

  const stintGroups = useMemo(() => {
    const groups: Array<{ stops: number; label: string; rows: DriverPredictionRow[] }> = [
      { stops: 1, label: '1-STOP', rows: [] },
      { stops: 2, label: '2-STOP', rows: [] },
      { stops: 3, label: '3+ STOP', rows: [] },
    ];
    for (const r of sortedRows) {
      const s = r.optimal_stops;
      if (s === 1) groups[0].rows.push(r);
      else if (s === 2) groups[1].rows.push(r);
      else if (s != null && s >= 3) groups[2].rows.push(r);
    }
    return groups.filter((g) => g.rows.length > 0);
  }, [sortedRows]);

  const renderTableBlock = () => (
    <div className="table-wrap">
      <table className="timing-table pred-timing-table">
        <thead>
          <tr>
            <th scope="col" className="num" aria-sort={sortAttr('predicted_position')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('predicted_position')}>
                Pred
              </button>
            </th>
            <th scope="col" aria-sort={sortAttr('abbreviation')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('abbreviation')}>
                Driver
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('actual_starting_grid')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('actual_starting_grid')}>
                Grid
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('delta')} title="Positions gained vs starting grid (Grid − Pred)">
              <button type="button" className="sort-btn" onClick={() => toggleSort('delta')}>
                Δ
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('expected_finish')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('expected_finish')}>
                Exp
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('p10_p90_spread')} title="P10–P90 Monte Carlo band (sorted by width)">
              <button type="button" className="sort-btn" onClick={() => toggleSort('p10_p90_spread')}>
                P10–P90
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('win_probability')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('win_probability')}>
                Win%
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('top3_probability')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('top3_probability')}>
                Pod%
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('points_probability')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('points_probability')}>
                Pts%
              </button>
            </th>
            <th scope="col" className="num" aria-sort={sortAttr('dnf_probability')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('dnf_probability')}>
                DNF%
              </button>
            </th>
            <th scope="col" aria-sort={sortAttr('recommended_strategy')}>
              <button type="button" className="sort-btn" onClick={() => toggleSort('recommended_strategy')}>
                Strategy
              </button>
            </th>
            {hasActualResults && (
              <th scope="col" className="num" aria-sort={sortAttr('actual_position')} title="Official post-race classification (click to sort)">
                <button type="button" className="sort-btn" onClick={() => toggleSort('actual_position')}>
                  Act
                </button>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {sortedRows.length === 0 ? (
            <tr>
              <td colSpan={tableColCount} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                No drivers match the active filters.
              </td>
            </tr>
          ) : (
            sortedRows.map((row, idx) => {
              const stripe = getTeamColor(row.team_name);
              const gridVal = row.actual_starting_grid ?? row.qualifying_position;
              const predPos = row.predicted_position;
              const delta = gridVal != null && predPos != null ? gridVal - predPos : null;
              const deltaCls = delta === null || delta === 0 ? 'zero' : delta > 0 ? 'pos' : 'neg';
              const podiumCls =
                predPos === 1 ? 'podium-p1' : predPos === 2 ? 'podium-p2' : predPos === 3 ? 'podium-p3' : '';
              const actClassified =
                row.actual_status != null ? isClassifiedStatus(row.actual_status) : row.actual_position != null;
              const actLabel =
                row.actual_position == null && !row.actual_status
                  ? '—'
                  : !actClassified
                    ? isDnsStatus(row.actual_status)
                      ? 'DNS'
                      : 'DNF'
                    : row.actual_position != null
                      ? `P${row.actual_position}`
                      : '—';
              const actErr = getActErrorInfo(predPos, row.actual_position, actClassified);
              const isSelected = selectedDriver === row.abbreviation;
              const isHovered = hoveredDriver === row.abbreviation;
              const med = row.median_finish ?? row.p50 ?? row.expected_finish;
              const detailRowId = `pred-detail-${row.abbreviation}`;
              const spreadVal =
                row.p10 != null && row.p90 != null ? (Math.abs(row.p90 - row.p10) / 2).toFixed(1) : null;
              const winVal = pct(row.win_probability);
              const podVal = pct(row.top3_probability);
              const ptsVal = pct(row.points_probability);
              const dnfVal = pct(row.dnf_probability);
              const prevPos = prevStageRows.get(row.abbreviation);
              const stageShift =
                showStageDelta && prevPos != null && predPos != null ? prevPos - predPos : null;

              return (
                <Fragment key={row.abbreviation}>
                  <tr
                    id={`pred-row-${row.abbreviation}`}
                    className={`${podiumCls} pred-row-clickable${!hasMountedRowsRef.current ? ' pred-row-stagger' : ''}${isSelected ? ' pred-row-selected' : ''}${isHovered ? ' pred-row-hovered' : ''}${isPinnedRow(row.abbreviation, row.team_name) ? ' pinned-row' : ''}`}
                    style={!hasMountedRowsRef.current ? { animationDelay: `${Math.min(idx, 10) * 28}ms` } : undefined}
                    onClick={() => setSelectedDriver(isSelected ? null : row.abbreviation)}
                    onMouseEnter={() => setHoveredDriver(row.abbreviation)}
                    onMouseLeave={() => setHoveredDriver((cur) => (cur === row.abbreviation ? null : cur))}
                  >
                    <td
                      className="num mono"
                      style={{
                        fontWeight: 700,
                        color: predPos != null && predPos <= 3 ? getPodiumColorVar(predPos) : 'var(--text)',
                      }}
                    >
                      <span className="pred-pos-cell">
                        {predPos != null ? `P${predPos}` : '—'}
                        {whatIfDeltas?.[row.abbreviation] && whatIfDeltas[row.abbreviation].posDelta !== 0 && (
                          <span className={`whatif-delta-pill ${whatIfDeltas[row.abbreviation].posDelta > 0 ? 'up' : 'down'}`}>
                            {whatIfDeltas[row.abbreviation].posDelta > 0
                              ? `+${whatIfDeltas[row.abbreviation].posDelta}`
                              : whatIfDeltas[row.abbreviation].posDelta}
                          </span>
                        )}
                        {!whatIfDeltas && stageShift !== null && stageShift !== 0 && (
                          <span className={`pred-stage-shift ${stageShift > 0 ? 'up' : 'down'}`}>
                            {stageShift > 0 ? `▲${stageShift}` : `▼${Math.abs(stageShift)}`}
                          </span>
                        )}
                      </span>
                    </td>
                    <td>
                      <div className="driver-cell" style={{ gap: 4 }}>
                        <button
                          type="button"
                          className={`pin-btn ${isDriverPinned(row.abbreviation) ? 'active' : ''}`}
                          aria-pressed={isDriverPinned(row.abbreviation)}
                          aria-label={isDriverPinned(row.abbreviation) ? `Unpin ${row.abbreviation}` : `Pin ${row.abbreviation} (max 2)`}
                          title={isDriverPinned(row.abbreviation) ? `Unpin ${row.abbreviation}` : `Pin ${row.abbreviation} (up to 2)`}
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePinDriver(row.abbreviation);
                          }}
                        >
                          <Pin size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="driver-link-btn driver-expand-btn"
                          aria-expanded={isSelected}
                          aria-controls={detailRowId}
                          aria-label={`Toggle details for ${row.abbreviation}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDriver(isSelected ? null : row.abbreviation);
                          }}
                        >
                          <span className="team-stripe" style={{ background: stripe, height: 15 }} />
                          <span className="driver-inline-cell">
                            <span className="driver-abbr">{row.abbreviation}</span>
                            <span className="driver-team-inline" title={row.team_name}>
                              {row.team_name}
                            </span>
                          </span>
                        </button>
                      </div>
                    </td>
                    <td className="num mono" style={{ color: 'var(--text-secondary)' }}>
                      {row.is_pit_lane_start ? 'PL' : gridVal != null ? `P${gridVal}` : '—'}
                    </td>
                    <td className="num mono">
                      <span
                        className={`delta-pill ${deltaCls}${changedDeltas.has(row.abbreviation) ? ' apex-delta-flash' : ''}`}
                        title={delta !== null ? `Grid − Pred = ${delta > 0 ? `+${delta}` : delta}` : 'Grid delta unavailable'}
                      >
                        {delta !== null ? (delta > 0 ? `+${delta}` : delta) : '—'}
                      </span>
                    </td>
                    <td className="num mono" style={{ color: 'var(--text)', fontWeight: 600 }}>
                      {row.expected_finish?.toFixed(2) ?? '—'}
                    </td>
                    <td className="num mono" style={{ color: 'var(--cyan)', whiteSpace: 'nowrap' }}>
                      <div className="pred-range-cell">
                        <span className="pred-range-label">
                          {formatPosRange(row.p10, row.p90)}
                          {spreadVal != null && <span className="pred-spread-num">±{spreadVal}</span>}
                        </span>
                        <DistributionWhisker row={row} maxField={maxField} hasActualResults={hasActualResults} />
                      </div>
                    </td>
                    <td className={`num mono${winVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span style={{ color: winVal >= 10 ? 'var(--cyan)' : undefined }}>
                          {winVal.toFixed(1)}%
                          {whatIfDeltas?.[row.abbreviation] && Math.abs(whatIfDeltas[row.abbreviation].winDelta) >= 0.5 && (
                            <span className={`whatif-delta-pill ${whatIfDeltas[row.abbreviation].winDelta > 0 ? 'up' : 'down'}`}>
                              {whatIfDeltas[row.abbreviation].winDelta > 0
                                ? `+${whatIfDeltas[row.abbreviation].winDelta.toFixed(1)}`
                                : whatIfDeltas[row.abbreviation].winDelta.toFixed(1)}
                            </span>
                          )}
                        </span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ width: `${Math.min(100, winVal)}%`, background: 'var(--cyan)' }} />
                        </div>
                      </div>
                    </td>
                    <td className={`num mono${podVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span>{podVal.toFixed(1)}%</span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ width: `${Math.min(100, podVal)}%`, background: 'var(--green)' }} />
                        </div>
                      </div>
                    </td>
                    <td className={`num mono${ptsVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span style={{ color: ptsVal >= 50 ? 'var(--amber)' : undefined }}>
                          {ptsVal.toFixed(1)}%
                        </span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ width: `${Math.min(100, ptsVal)}%`, background: 'var(--amber)' }} />
                        </div>
                      </div>
                    </td>
                    <td className={`num mono${dnfVal < 0.5 ? ' pred-prob-muted' : ''}`} style={{ minWidth: 58 }}>
                      <div className="prob-slim">
                        <span style={{ color: dnfVal >= dnfThreshold ? 'var(--red-text)' : undefined }}>
                          {dnfVal.toFixed(1)}%
                        </span>
                        <div className="bar-track bar-track-slim" style={{ width: '100%' }} aria-hidden="true">
                          <div className="bar-fill" style={{ width: `${Math.min(100, dnfVal)}%`, background: 'var(--red)' }} />
                        </div>
                      </div>
                    </td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                      <StrategyPill strategy={row.recommended_strategy} stops={row.optimal_stops} />
                    </td>
                    {hasActualResults && (
                      <td
                        className="num mono"
                        style={{
                          fontWeight: 700,
                          color:
                            !actClassified && actLabel !== '—'
                              ? 'var(--red-text)'
                              : row.actual_position != null && row.actual_position <= 3
                                ? getPodiumColorVar(row.actual_position)
                                : 'var(--text)',
                        }}
                        title={row.actual_status ? formatStatusFallback(row.actual_status) : undefined}
                      >
                        <span className="pred-act-cell">
                          <span>{actLabel}</span>
                          {actErr && (
                            <span className={`pred-act-delta ${actErr.cls}`} title={`Pred P${predPos} → Act P${row.actual_position}`}>
                              {actErr.label}
                            </span>
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                  {isSelected && (
                    <tr id={detailRowId} key={`${row.abbreviation}-detail`} className="pred-detail-row">
                      <td colSpan={tableColCount}>
                        <div className="pred-detail-collapse">
                          <div>
                            <div className="pred-telemetry-card">
                              <div className="pred-tel-col">
                                <div className="pred-tel-heading">
                                  <span className="team-stripe" style={{ background: stripe, height: 11 }} />
                                  <span>{row.abbreviation} Finish Distribution</span>
                                </div>
                                <DistributionWhisker row={row} maxField={maxField} hasActualResults={hasActualResults} tall />
                                <div className="pred-tel-kv">
                                  <span>P5–P95 <strong>{formatPosRange(row.p5, row.p95)}</strong></span>
                                  <span>P10–P90 <strong style={{ color: 'var(--cyan)' }}>{formatPosRange(row.p10, row.p90)}</strong></span>
                                  {row.p25 != null && row.p75 != null && (
                                    <span>IQR <strong>{formatPosRange(row.p25, row.p75)}</strong></span>
                                  )}
                                  <span>Med <strong>{med != null ? `P${med.toFixed(1)}` : '—'}</strong></span>
                                  <span>Exp <strong>{row.expected_finish != null ? `P${row.expected_finish.toFixed(2)}` : '—'}</strong></span>
                                </div>
                              </div>

                              <div className="pred-tel-col">
                                <div className="pred-tel-heading">Key Probabilities</div>
                                <div className="pred-tel-probs">
                                  {[
                                    { label: 'Win', value: winVal, color: 'var(--cyan)' },
                                    { label: 'Top-3', value: podVal, color: 'var(--green)' },
                                    { label: 'Top-5', value: pct(row.top5_probability), color: 'var(--cyan)' },
                                    { label: 'Points', value: ptsVal, color: 'var(--amber)' },
                                    { label: 'DNF', value: dnfVal, color: 'var(--red)' },
                                  ].map((item) => (
                                    <div key={item.label} className="pred-tel-prob-row">
                                      <span>{item.label}</span>
                                      <div className="bar-track bar-track-slim" style={{ flex: 1 }}>
                                        <div className="bar-fill" style={{ width: `${Math.min(100, item.value)}%`, background: item.color }} />
                                      </div>
                                      <strong>{item.value.toFixed(1)}%</strong>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div className="pred-tel-col">
                                <div className="pred-tel-heading">Strategy &amp; Status</div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  <StrategyPill strategy={row.recommended_strategy} stops={row.optimal_stops} />
                                  <div className="pred-tel-kv">
                                    <span>Stops <strong>{row.optimal_stops ?? '—'}</strong></span>
                                    {row.strategy_delta_sec != null && (
                                      <span>
                                        Strat Δ{' '}
                                        <strong>
                                          {row.strategy_delta_sec >= 0
                                            ? `+${row.strategy_delta_sec.toFixed(2)}s`
                                            : `${row.strategy_delta_sec.toFixed(2)}s`}
                                        </strong>
                                      </span>
                                    )}
                                    {row.expected_points != null && (
                                      <span>Exp Pts <strong style={{ color: 'var(--cyan)' }}>{row.expected_points.toFixed(2)}</strong></span>
                                    )}
                                    {row.grid_penalty != null && row.grid_penalty !== 0 && (
                                      <span style={{ color: row.grid_penalty > 0 ? 'var(--amber)' : 'var(--green)' }}>
                                        Grid {row.grid_penalty > 0 ? `−${row.grid_penalty}` : `+${Math.abs(row.grid_penalty)}`}
                                      </span>
                                    )}
                                    {hasActualResults && (
                                      <span>
                                        Act{' '}
                                        <strong style={{ color: !actClassified && actLabel !== '—' ? 'var(--red-text)' : 'var(--green)' }}>
                                          {actLabel}
                                        </strong>{' '}
                                        ({formatStatusFallback(row.actual_status)})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  const renderFlowPanel = () => (
    <div className="pred-lens-wrap">
      <div className="pred-lens-legend">
        <span><i className="pred-dot-grid" />Grid</span>
        <span><i className="pred-dot-pred" />Pred</span>
        {hasActualResults && <span><i className="pred-dot-act" />Actual</span>}
        <span className="pred-lens-legend-right">P1 → P{maxField}</span>
      </div>
      {sortedRows.length === 0 ? (
        <div className="pred-lens-empty">No drivers match the active filters.</div>
      ) : (
        sortedRows.map((row) => {
          const stripe = getTeamColor(row.team_name);
          const gridVal = row.actual_starting_grid ?? row.qualifying_position;
          const predPos = row.predicted_position;
          const actClassified =
            row.actual_status != null ? isClassifiedStatus(row.actual_status) : row.actual_position != null;
          const actVal = hasActualResults && actClassified ? row.actual_position : null;
          const gPct = gridVal != null ? posToPct(gridVal, maxField) : null;
          const pPct = predPos != null ? posToPct(predPos, maxField) : null;
          const aPct = actVal != null ? posToPct(actVal, maxField) : null;
          const delta = gridVal != null && predPos != null ? gridVal - predPos : null;
          const linkColor = delta == null || delta === 0 ? 'rgba(255,255,255,0.2)' : delta > 0 ? 'var(--green)' : 'var(--red)';
          const isSel = selectedDriver === row.abbreviation;
          return (
            <button
              key={`flow-${row.abbreviation}`}
              type="button"
              className={`pred-lens-row${isSel ? ' is-selected' : ''}`}
              onClick={() => setSelectedDriver(isSel ? null : row.abbreviation)}
            >
              <span className="pred-lens-driver mono">
                <span className="team-stripe" style={{ background: stripe, height: 11 }} />
                <strong>{row.abbreviation}</strong>
              </span>
              <span className="pred-flow-track" aria-hidden="true">
                {gPct != null && pPct != null && (
                  <span
                    className="pred-flow-line"
                    style={{
                      left: `${Math.min(gPct, pPct)}%`,
                      width: `${Math.max(1.5, Math.abs(pPct - gPct))}%`,
                      background: linkColor,
                    }}
                  />
                )}
                {gPct != null && <span className="pred-flow-node is-grid" style={{ left: `${gPct}%` }} />}
                {pPct != null && <span className="pred-flow-node is-pred" style={{ left: `${pPct}%` }} />}
                {aPct != null && <span className="pred-flow-node is-act" style={{ left: `${aPct}%` }} />}
              </span>
              <span className={`pred-lens-meta mono ${delta != null && delta > 0 ? 'is-pos' : delta != null && delta < 0 ? 'is-neg' : ''}`}>
                {delta != null ? (delta > 0 ? `+${delta}` : delta === 0 ? '0' : `${delta}`) : '—'}
              </span>
            </button>
          );
        })
      )}
    </div>
  );

  const renderOddsPanel = () => (
    <div className="pred-lens-wrap">
      <div className="pred-lens-legend">
        <span><i style={{ background: 'var(--cyan)' }} />Win</span>
        <span><i style={{ background: 'var(--green)' }} />P2–3</span>
        <span><i style={{ background: '#38bdf8' }} />P4–5</span>
        <span><i style={{ background: 'var(--amber)' }} />Pts</span>
        <span><i style={{ background: 'var(--red)' }} />DNF</span>
      </div>
      {sortedRows.length === 0 ? (
        <div className="pred-lens-empty">No drivers match the active filters.</div>
      ) : (
        sortedRows.map((row) => {
          const stripe = getTeamColor(row.team_name);
          const win = pct(row.win_probability);
          const p23 = Math.max(0, pct(row.top3_probability) - win);
          const p45 = Math.max(0, pct(row.top5_probability) - pct(row.top3_probability));
          const p610 = Math.max(0, pct(row.points_probability) - pct(row.top5_probability));
          const dnf = pct(row.dnf_probability);
          const out = Math.max(0, 100 - (win + p23 + p45 + p610 + dnf));
          const isSel = selectedDriver === row.abbreviation;
          return (
            <button
              key={`odds-${row.abbreviation}`}
              type="button"
              className={`pred-lens-row${isSel ? ' is-selected' : ''}`}
              onClick={() => setSelectedDriver(isSel ? null : row.abbreviation)}
            >
              <span className="pred-lens-driver mono">
                <span className="team-stripe" style={{ background: stripe, height: 11 }} />
                <strong>{row.abbreviation}</strong>
              </span>
              <span className="pred-odds-bar" aria-hidden="true">
                {win > 0 && <span style={{ width: `${win}%`, background: 'var(--cyan)' }} />}
                {p23 > 0 && <span style={{ width: `${p23}%`, background: 'var(--green)' }} />}
                {p45 > 0 && <span style={{ width: `${p45}%`, background: '#38bdf8' }} />}
                {p610 > 0 && <span style={{ width: `${p610}%`, background: 'var(--amber)' }} />}
                {out > 0 && <span style={{ width: `${out}%`, background: 'rgba(255,255,255,0.08)' }} />}
                {dnf > 0 && <span style={{ width: `${dnf}%`, background: 'var(--red)' }} />}
              </span>
              <span className="pred-lens-meta mono">
                {pct(row.points_probability).toFixed(0)}%
              </span>
            </button>
          );
        })
      )}
    </div>
  );

  const renderFocusPanel = () => {
    if (!focusedRow) return <div className="pred-lens-empty">Select a driver to inspect.</div>;
    const stripe = getTeamColor(focusedRow.team_name);
    const metrics: Array<{ label: string; a: string; b: string; highlight?: boolean }> = [
      {
        label: 'Pred / Exp',
        a: `P${focusedRow.predicted_position ?? '—'} / ${focusedRow.expected_finish?.toFixed(2) ?? '—'}`,
        b: teammateRow ? `P${teammateRow.predicted_position ?? '—'} / ${teammateRow.expected_finish?.toFixed(2) ?? '—'}` : '—',
      },
      {
        label: 'Grid',
        a: focusedRow.is_pit_lane_start ? 'PL' : `P${focusedRow.actual_starting_grid ?? focusedRow.qualifying_position ?? '—'}`,
        b: teammateRow ? (teammateRow.is_pit_lane_start ? 'PL' : `P${teammateRow.actual_starting_grid ?? teammateRow.qualifying_position ?? '—'}`) : '—',
      },
      {
        label: 'Win%',
        a: `${pct(focusedRow.win_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.win_probability).toFixed(1)}%` : '—',
        highlight: true,
      },
      {
        label: 'Pod%',
        a: `${pct(focusedRow.top3_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.top3_probability).toFixed(1)}%` : '—',
      },
      {
        label: 'Pts%',
        a: `${pct(focusedRow.points_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.points_probability).toFixed(1)}%` : '—',
      },
      {
        label: 'DNF%',
        a: `${pct(focusedRow.dnf_probability).toFixed(1)}%`,
        b: teammateRow ? `${pct(teammateRow.dnf_probability).toFixed(1)}%` : '—',
      },
      {
        label: 'P10–P90',
        a: formatPosRange(focusedRow.p10, focusedRow.p90),
        b: teammateRow ? formatPosRange(teammateRow.p10, teammateRow.p90) : '—',
      },
      ...(hasActualResults
        ? [
            {
              label: 'Actual',
              a: focusedRow.actual_position != null ? `P${focusedRow.actual_position}` : formatStatusFallback(focusedRow.actual_status),
              b: teammateRow
                ? teammateRow.actual_position != null
                  ? `P${teammateRow.actual_position}`
                  : formatStatusFallback(teammateRow.actual_status)
                : '—',
            },
          ]
        : []),
    ];
    return (
      <div className="pred-focus-wrap">
        <div className="pred-focus-head">
          <div className="pred-focus-id">
            <span className="team-stripe" style={{ background: stripe, height: 26 }} />
            <div>
              <div className="pred-focus-name mono">
                {focusedRow.abbreviation}
                {teammateRow ? <span className="pred-focus-vs">vs {teammateRow.abbreviation}</span> : null}
              </div>
              <div className="pred-focus-team">{focusedRow.team_name}</div>
            </div>
          </div>
          <StrategyPill strategy={focusedRow.recommended_strategy} stops={focusedRow.optimal_stops} />
        </div>

        <div className="pred-focus-table mono">
          <div className="pred-focus-tr is-head">
            <span>Metric</span>
            <span>{focusedRow.abbreviation}</span>
            <span>{teammateRow?.abbreviation ?? '—'}</span>
          </div>
          {metrics.map((m) => (
            <div key={m.label} className={`pred-focus-tr${m.highlight ? ' is-accent' : ''}`}>
              <span className="pred-focus-lbl">{m.label}</span>
              <strong>{m.a}</strong>
              <span className="pred-focus-mate">{m.b}</span>
            </div>
          ))}
        </div>

        {teammateRow && (
          <div className="pred-focus-strat-pair">
            <span className="pred-focus-lbl">Teammate Strategy</span>
            <StrategyPill strategy={teammateRow.recommended_strategy} stops={teammateRow.optimal_stops} />
          </div>
        )}
      </div>
    );
  };

  const renderStintsPanel = () => (
    <div className="pred-lens-wrap">
      <div className="pred-lens-legend">
        <span><i style={{ background: '#e10600' }} />S</span>
        <span><i style={{ background: '#f5b700' }} />M</span>
        <span><i style={{ background: '#e5e7eb' }} />H</span>
        <span className="pred-lens-legend-right">Lap 1 → {estTotalLaps}</span>
      </div>
      {stintGroups.length === 0 ? (
        <div className="pred-lens-empty">No strategy stints exported for this round.</div>
      ) : (
        stintGroups.map((grp) => (
          <div key={grp.label} className="pred-stint-group">
            <div className="pred-stint-group-head mono">
              <span>{grp.label}</span>
              <span>{grp.rows.length} cars</span>
            </div>
            {grp.rows.map((row) => {
              const parsed = parseStrategy(row.recommended_strategy, row.optimal_stops);
              const comps = parsed?.compounds.length ? parsed.compounds : ['M', 'H'];
              const rawLaps = parseAllPitLaps(row.recommended_strategy);
              const stops = Math.max(1, comps.length - 1);
              const bounds: number[] = [0];
              if (rawLaps.length === stops) {
                for (const lp of rawLaps) bounds.push(Math.min(estTotalLaps, Math.max(1, lp)));
              } else {
                for (let i = 1; i <= stops; i += 1) {
                  bounds.push(Math.round((estTotalLaps * i) / (stops + 1)));
                }
              }
              bounds.push(estTotalLaps);
              const isSel = selectedDriver === row.abbreviation;
              return (
                <button
                  key={`stint-${row.abbreviation}`}
                  type="button"
                  className={`pred-lens-row${isSel ? ' is-selected' : ''}`}
                  onClick={() => setSelectedDriver(isSel ? null : row.abbreviation)}
                  title={row.recommended_strategy ?? undefined}
                >
                  <span className="pred-lens-driver mono">
                    <span className="team-stripe" style={{ background: getTeamColor(row.team_name), height: 11 }} />
                    <strong>{row.abbreviation}</strong>
                  </span>
                  <span className="pred-stint-bar" aria-hidden="true">
                    {comps.map((c, idx) => {
                      const start = bounds[idx] ?? 0;
                      const end = bounds[idx + 1] ?? estTotalLaps;
                      const width = Math.max(8, ((end - start) / estTotalLaps) * 100);
                      return (
                        <span
                          key={`${row.abbreviation}-${c}-${idx}`}
                          className="pred-stint-seg"
                          style={{ width: `${width}%`, background: compoundColor(c) }}
                        >
                          <span>{c}</span>
                        </span>
                      );
                    })}
                  </span>
                  <span className="pred-lens-meta mono">
                    {parsed?.lapLabel ?? '—'}
                  </span>
                </button>
              );
            })}
          </div>
        ))
      )}
    </div>
  );

  const renderPulsePanel = () => {
    if (!pulseData) return <div className="pred-lens-empty">No telemetry pulse available.</div>;
    const maxWin = Math.max(1, ...pulseData.winThreats.map((r) => pct(r.win_probability)));
    const maxDnf = Math.max(1, ...pulseData.dnfWatch.map((r) => pct(r.dnf_probability)));
    return (
      <div className="pred-pulse-wrap">
        <div className="pred-pulse-card">
          <div className="pred-pulse-title">Top Win Threats</div>
          {pulseData.winThreats.map((r) => {
            const w = pct(r.win_probability);
            return (
              <button
                key={`pw-${r.abbreviation}`}
                type="button"
                className="pred-pulse-row mono"
                onClick={() => handlePodiumClick(r.abbreviation)}
              >
                <span className="pred-pulse-abbr">
                  <span className="team-stripe" style={{ background: getTeamColor(r.team_name), height: 10 }} />
                  {r.abbreviation}
                </span>
                <span className="pred-pulse-bar">
                  <span style={{ width: `${Math.max(3, (w / maxWin) * 100)}%`, background: 'var(--cyan)' }} />
                </span>
                <strong>{w.toFixed(1)}%</strong>
              </button>
            );
          })}
        </div>

        <div className="pred-pulse-card">
          <div className="pred-pulse-title">Biggest Movers (Grid → Pred)</div>
          {pulseData.movers.length === 0 ? (
            <div className="pred-lens-empty" style={{ padding: 6 }}>No grid/pred shifts.</div>
          ) : (
            <div className="pred-movers-grid">
              {pulseData.movers.map(({ row: r, delta }) => (
                <button
                  key={`pm-${r.abbreviation}`}
                  type="button"
                  className="pred-mover-pill mono"
                  onClick={() => handlePodiumClick(r.abbreviation)}
                >
                  <span className="team-stripe" style={{ background: getTeamColor(r.team_name), height: 10 }} />
                  <span>{r.abbreviation}</span>
                  <strong className={delta > 0 ? 'is-pos' : 'is-neg'}>
                    {delta > 0 ? `+${delta}` : delta}
                  </strong>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="pred-pulse-card">
          <div className="pred-pulse-title">Highest DNF Risk</div>
          {pulseData.dnfWatch.map((r) => {
            const d = pct(r.dnf_probability);
            return (
              <button
                key={`pd-${r.abbreviation}`}
                type="button"
                className="pred-pulse-row mono"
                onClick={() => handlePodiumClick(r.abbreviation)}
              >
                <span className="pred-pulse-abbr">
                  <span className="team-stripe" style={{ background: getTeamColor(r.team_name), height: 10 }} />
                  {r.abbreviation}
                </span>
                <span className="pred-pulse-bar">
                  <span style={{ width: `${Math.max(3, (d / maxDnf) * 100)}%`, background: 'var(--red)' }} />
                </span>
                <strong style={{ color: d >= dnfThreshold ? 'var(--red-text)' : undefined }}>{d.toFixed(1)}%</strong>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderSplitInspector = () => (
    <div className="pred-split-inspector">
      <div className="pred-split-tabs" role="tablist" aria-label="Split companion panel">
        {SPLIT_PANELS.map((p) => (
          <button
            key={p.key}
            type="button"
            role="tab"
            aria-selected={splitPanel === p.key}
            className={`pred-split-tab${splitPanel === p.key ? ' active' : ''}`}
            title={p.title}
            onClick={() => setSplitPanel(p.key)}
          >
            {p.label}
          </button>
        ))}
      </div>
      {splitPanel === 'flow' && renderFlowPanel()}
      {splitPanel === 'odds' && renderOddsPanel()}
      {splitPanel === 'focus' && renderFocusPanel()}
      {splitPanel === 'stints' && renderStintsPanel()}
      {splitPanel === 'pulse' && renderPulsePanel()}
    </div>
  );

  return (
    <div className="pred-stack">
      <div className="view-heading-bar">
        <h1 className="view-h1">
          {selectedRound
            ? `${selectedRound.display_name} ${year} Race Prediction`
            : `${year} Race Predictions`}
        </h1>
        <p className="view-h1-sub">
          Stage-gated Monte Carlo finish projections, strategy bands &amp; outcome odds
        </p>
      </div>

      {/* Band 1: Tightened Command Ribbon */}
      <div className="panel pred-ribbon">
        <div className="pred-ribbon-body">
          <div className="pred-ribbon-controls">
            <SeasonSelector year={year} seasons={seasons} onChange={onYearChange} idPrefix="pred" />

            <div className="field pred-ribbon-round-field">
              <label htmlFor="pred-round">
                Grand Prix ({currentIndex >= 0 ? `${currentIndex + 1}/${rounds.length}` : rounds.length})
              </label>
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
                      label: `R${String(r.round_number).padStart(2, '0')} — ${r.display_name}${r.is_sprint ? ' [SPRINT]' : ''}`,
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <label htmlFor="pred-stage">Stage</label>
                {selectedRound?.is_sprint && (
                  <span className="badge badge-amber" style={{ padding: '1px 5px', fontSize: 9 }}>
                    SPRINT
                  </span>
                )}
              </div>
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
                    {activeStageLabel.toUpperCase()}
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
                  <span>WHAT-IF SIM</span>
                  {whatIfOverrideCount > 0 && (
                    <span className="whatif-sim-badge">{whatIfOverrideCount}</span>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="pred-ribbon-actions">
            {weekendRangeLabel && (
              <span className="pred-ribbon-meta" title={selectedRound?.timezone || undefined}>
                <Calendar size={12} color="var(--cyan)" aria-hidden="true" />
                {weekendRangeLabel}
              </span>
            )}
            <button
              type="button"
              className={`export-btn ${csvFeedback === 'downloaded' ? 'copied' : ''}`}
              disabled={!result || sortedRows.length === 0}
              onClick={handleDownloadCsv}
              title="Download full timing table as .csv file"
            >
              <Download size={11} aria-hidden="true" />
              {csvFeedback === 'downloaded' ? 'SAVED' : 'EXPORT CSV'}
            </button>
            <button
              type="button"
              className={`export-btn ${csvFeedback === 'copied' ? 'copied' : ''}`}
              disabled={!result || sortedRows.length === 0}
              onClick={handleCopyCsv}
              title={csvFeedback === 'error' ? 'Clipboard copy blocked' : 'Copy CSV to clipboard'}
              aria-label="Copy CSV to clipboard"
            >
              {csvFeedback === 'copied' ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
              {csvFeedback === 'copied' ? 'COPIED' : 'COPY'}
            </button>
            <div className="pred-export-wrap" ref={exportWrapRef}>
              <button
                ref={exportTriggerRef}
                type="button"
                className={`export-btn ${pngFeedback === 'copied' ? 'copied' : ''}`}
                disabled={!result || result.rows.length < 3}
                aria-expanded={exportOpen}
                aria-haspopup="dialog"
                onClick={() => setExportOpen((v) => !v)}
                title="Open PNG export presets"
              >
                {pngFeedback === 'copied' ? <Check size={11} aria-hidden="true" /> : <Download size={11} aria-hidden="true" />}
                {pngFeedback === 'copied' ? 'COPIED PNG' : 'EXPORT PNG'}
                <ChevronDown size={11} aria-hidden="true" />
              </button>

              {exportOpen && (
                <div className="pred-export-popover" role="dialog" aria-label="PNG export options">
                  <div className="pred-export-pop-head">
                    <span>PNG Export Layout</span>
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

                  <div className="pred-export-presets" role="radiogroup" aria-label="Export layout preset">
                    {(
                      [
                        { key: 'podium', label: 'Podium Card', meta: '1200×630 · Social share' },
                        { key: 'top10', label: 'Podium + Top 10', meta: '1200×1040 · Broadcast sheet' },
                        { key: 'full', label: 'Full Grid (22 Cars)', meta: '1200×1320 · Complete classification' },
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

                  {hasActualResults && (
                    <label className="pred-export-check">
                      <input
                        type="checkbox"
                        checked={includeActuals}
                        onChange={(e) => setIncludeActuals(e.target.checked)}
                      />
                      <span>Include Actuals</span>
                    </label>
                  )}

                  {pngFeedback === 'error' && (
                    <div className="pred-export-err" role="status">
                      Image clipboard blocked — use Download PNG.
                    </div>
                  )}

                  <div className="pred-export-actions">
                    <button
                      type="button"
                      className="pred-export-btn-primary"
                      onClick={handleDownloadPngExport}
                    >
                      <Download size={12} aria-hidden="true" />
                      Download PNG
                    </button>
                    <button
                      type="button"
                      className="pred-export-btn-secondary"
                      onClick={handleCopyPngExport}
                    >
                      <Copy size={12} aria-hidden="true" />
                      Copy Image
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Full-Width Error Placement */}
      {(error || (roundsError && !result)) && (
        <ErrorBanner
          message={error || `Archive Error: ${roundsError}`}
          onRetry={error ? () => setRetryNonce((n) => n + 1) : onRefreshArchive}
        />
      )}

      {/* Loading Skeleton */}
      {(loading || roundsLoading) && !result ? (
        <div className="panel" aria-live="polite" aria-busy="true">
          <div className="panel-body">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-row" />
            ))}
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
            <div className="panel">
              <div className="panel-header" style={{ padding: '8px 12px' }}>
                <span className="panel-title">Projected Podium</span>
                {simTelemetry?.winnerEdge != null && (
                  <span className="mono" style={{ fontSize: 10, color: 'var(--cyan)', fontWeight: 700 }}>
                    EDGE +{simTelemetry.winnerEdge.toFixed(1)} pp {simTelemetry.leaderAbbr}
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
                  const winVal = pct(p.win_probability);
                  const podVal = pct(p.top3_probability);
                  return (
                    <button
                      key={p.abbreviation}
                      type="button"
                      className={`pred-podium-btn ${slotCls}${isSel ? ' is-selected' : ''}`}
                      aria-pressed={isSel}
                      onClick={() => handlePodiumClick(p.abbreviation)}
                    >
                      <div className="pred-podium-head">
                        <span className="pred-podium-pos" style={{ color: posColor }}>
                          {pos != null ? `P${pos}` : '—'}
                        </span>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--cyan)', fontWeight: 700 }}>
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
                            {p.abbreviation}
                          </span>
                          <span className="driver-team" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {p.team_name}
                          </span>
                        </div>
                      </div>
                      <div className="pred-podium-metrics">
                        <span>Pod {podVal.toFixed(1)}%</span>
                        <span>Exp {p.expected_finish != null ? `P${p.expected_finish.toFixed(1)}` : '—'}</span>
                      </div>
                      <span className="pred-podium-winbar" aria-hidden="true">
                        <span
                          style={{
                            width: `${Math.min(100, winVal)}%`,
                            background: idx === 0 ? 'var(--amber)' : idx === 1 ? 'var(--medal-silver)' : 'var(--medal-bronze)',
                          }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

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
                      CLEAR ×
                    </button>
                  )}
                  {constructorProjAll.length > 5 && (
                    <button
                      type="button"
                      className={`btn-markings ${showAllConstructors ? 'active' : ''}`}
                      aria-pressed={showAllConstructors}
                      onClick={() => setShowAllConstructors((v) => !v)}
                    >
                      {showAllConstructors ? 'TOP 5' : `ALL (${constructorProjAll.length})`}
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
                            ? `Filter table by ${c.team}. Monte Carlo expected points sum.`
                            : `Filter table by ${c.team}. Bucketed estimate from Win/Top-3/Top-5/Points probabilities.`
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
                            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--cyan)' }}>
                              {hasTrueExpectedPoints ? c.expPts.toFixed(1) : `~${c.expPts.toFixed(1)}`} pts
                            </span>
                            <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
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
                    {simTelemetry?.avgVol != null ? `±${(simTelemetry.avgVol / 2).toFixed(1)}` : '—'}
                  </strong>
                </div>
                <div className="pred-risk-item" title="Expected finishers and mean DNF probability across the grid">
                  <span className="pred-risk-label">DNF</span>
                  <strong style={{ color: 'var(--green)' }}>
                    {simTelemetry ? `${simTelemetry.expFinishers.toFixed(1)}/${simTelemetry.totalDrivers} · ${simTelemetry.meanDnfPct.toFixed(1)}%` : '—'}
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
                        { val: 1, label: `1S:${stopDistribution.s1}`, color: 'var(--cyan)', count: stopDistribution.s1 },
                        { val: 2, label: `2S:${stopDistribution.s2}`, color: 'var(--amber)', count: stopDistribution.s2 },
                        { val: 3, label: `3+:${stopDistribution.s3}`, color: 'var(--red)', count: stopDistribution.s3 },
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

          {whatIfOpen && result && (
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
          )}

          {/* Band 4 (with merged Band 3 toolbar): Timing Table & Views */}
          <div className="panel pred-table-panel">
            <div className="panel-header pred-table-header">
              <div className="pred-table-title-row">
                <div className="panel-title">
                  <Gauge size={13} color="var(--red)" aria-hidden="true" />
                  {selectedRound
                    ? `${selectedRound.display_name} ${year} — ${activeStageLabel}`
                    : `${result.display_name} ${result.year} — ${activeStageLabel}`}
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
                        {m.toUpperCase()}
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

                  <div className="pred-filter-chips" role="group" aria-label="Quick driver filters">
                    {(
                      [
                        { key: 'all', label: 'ALL' },
                        { key: 'top10', label: 'TOP 10' },
                        { key: 'high_dnf', label: `HIGH DNF ≥${dnfThreshold}% (${highDnfCount})` },
                        { key: 'pinned', label: `PINNED (${pinnedDrivers.length})` },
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
                        {stopFilter >= 3 ? '3+ STOPS' : `${stopFilter}-STOP`}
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
                        STAGE Δ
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

            {viewMode === 'table' && renderTableBlock()}
            {viewMode === 'split' && (
              <div className="pred-split-grid">
                <div className="pred-split-col">{renderTableBlock()}</div>
                <div className="pred-split-col pred-split-bands">{renderSplitInspector()}</div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
