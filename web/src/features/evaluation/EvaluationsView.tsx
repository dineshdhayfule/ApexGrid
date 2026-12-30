import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download, X } from 'lucide-react';
import { api } from '../../shared/api/api';
import { getTeamColor } from '../../shared/utils/teams';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
import { formatCompactModel, isClassifiedStatus, isDnsStatus } from '../../shared/utils/format';
import {
  copyEvalRoundCardPng,
  copyEvalSeasonCardPng,
  copyTextToClipboard,
  downloadCsvFile,
  downloadEvalRoundCardPng,
  downloadEvalSeasonCardPng,
  rowsToCsv,
  type EvalExportPreset,
  type EvalRoundExportOptions,
  type EvalSeasonExportOptions,
} from '../../shared/utils/export';
import { CustomSelect } from '../../shared/components/CustomSelect';
import { ErrorBanner } from '../../shared/components/ErrorBanner';
import { ExportPopover } from '../../shared/components/ExportPopover';
import { RoundStepper } from '../../shared/components/RoundStepper';
import { SeasonSelector } from '../../shared/components/SeasonSelector';
import { EvalSeasonCharts } from './EvalSeasonCharts';
import { DriverSeasonTracker } from './DriverSeasonTracker';
import { EvalKpiStrip } from './EvalKpiStrip';
import { EvalRoundDetail } from './EvalRoundDetail';
import { EvalRoundRail, type OutcomeFilter } from './EvalRoundRail';
import { UpsetLedger } from './UpsetLedger';
import type {
  EvaluationDetailResponse,
  EvaluationSummary,
  ModelComparisonResponse,
  SeasonOverviewResponse,
} from '../../shared/api/types';

interface EvaluationsViewProps {
  year: number;
  seasons?: number[];
  onYearChange: (year: number) => void;
  selectedTrackKey?: string | null;
  onSelectTrack?: (trackKey: string) => void;
  trackedDriver?: string;
  onTrackedDriverChange?: (driver: string) => void;
  roundsError?: string | null;
  onRefreshArchive?: () => void;
}

export function EvaluationsView({
  year,
  seasons,
  onYearChange,
  selectedTrackKey: parentTrackKey,
  onSelectTrack,
  trackedDriver: controlledTrackedDriver,
  onTrackedDriverChange,
  roundsError = null,
  onRefreshArchive,
}: EvaluationsViewProps) {
  const { pinnedDriver } = usePinnedFavorites();
  const [list, setList] = useState<EvaluationSummary[]>([]);
  const [overview, setOverview] = useState<SeasonOverviewResponse | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [filter, setFilter] = useState<OutcomeFilter>('all');
  const [detail, setDetail] = useState<EvaluationDetailResponse | null>(null);
  const [comparison, setComparison] = useState<ModelComparisonResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [detailRetryNonce, setDetailRetryNonce] = useState(0);
  const [localTrackedDriver, setLocalTrackedDriver] = useState<string>(controlledTrackedDriver || '');
  const trackedDriver = controlledTrackedDriver !== undefined && controlledTrackedDriver !== ''
    ? controlledTrackedDriver
    : localTrackedDriver;
  const setTrackedDriver = useCallback(
    (abbr: string) => {
      setLocalTrackedDriver(abbr);
      onTrackedDriverChange?.(abbr);
    },
    [onTrackedDriverChange],
  );
  const [hoveredTrackKey, setHoveredTrackKey] = useState<string | null>(null);
  const [circuitTypes, setCircuitTypes] = useState<Record<string, string>>({});
  const [showSeasonBreakdown, setShowSeasonBreakdown] = useState<boolean>(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPreset, setExportPreset] = useState<EvalExportPreset>('season');
  const [pngFeedback, setPngFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const [csvFeedback, setCsvFeedback] = useState<'idle' | 'copied' | 'downloaded'>('idle');

  const railShellRef = useRef<HTMLDivElement | null>(null);
  const trackerRef = useRef<HTMLDivElement | null>(null);
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pngTimerRef = useRef<number | null>(null);
  const csvTimerRef = useRef<number | null>(null);
  const parentTrackRef = useRef(parentTrackKey);
  parentTrackRef.current = parentTrackKey;

  useEffect(() => {
    return () => {
      if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
      if (csvTimerRef.current !== null) window.clearTimeout(csvTimerRef.current);
    };
  }, []);

  const preferredScrollBehavior = useCallback(
    (): ScrollBehavior =>
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setDetail(null);
    setComparison(null);
    setSelectedKey('');
    setOverview(null);
    if (!controlledTrackedDriver) {
      setLocalTrackedDriver('');
    }
    setFilter('all');

    Promise.all([
      api.evaluations(year, controller.signal),
      api.evaluationSeasonOverview(year, controller.signal),
      api.rounds(year, controller.signal).catch((err) => {
        if (!controller.signal.aborted && !(err instanceof DOMException && err.name === 'AbortError')) {
          console.warn('[ApexGrid] Failed to load rounds for archetype splits:', err);
        }
        return null;
      }),
    ])
      .then(([listRes, overviewRes, roundsRes]) => {
        if (controller.signal.aborted) return;
        setList(listRes.evaluations);
        setOverview(overviewRes);
        if (roundsRes) {
          const map: Record<string, string> = {};
          for (const r of roundsRes.rounds) {
            if (r.topology?.circuit_type) {
              map[r.track_key] = r.topology.circuit_type;
            }
          }
          setCircuitTypes(map);
        } else {
          setCircuitTypes({});
        }
        const preferred = parentTrackRef.current;
        const matchesParam = (roundNum: number | null | undefined, trackKey: string): boolean => {
          if (!preferred) return false;
          if (/^\d+$/.test(preferred)) return roundNum === Number(preferred);
          return trackKey === preferred.toLowerCase();
        };
        const matchInList = preferred ? listRes.evaluations.find((e) => matchesParam(e.round_num, e.track_key)) : undefined;
        const matchInOverview = preferred ? overviewRes.rounds.find((r) => matchesParam(r.round_num, r.track_key)) : undefined;
        if (matchInList) {
          setSelectedKey(`${matchInList.year}:${matchInList.track_key}`);
        } else if (matchInOverview) {
          setSelectedKey(`${matchInOverview.year}:${matchInOverview.track_key}`);
        } else if (listRes.evaluations.length > 0) {
          const first = listRes.evaluations[0];
          setSelectedKey(`${first.year}:${first.track_key}`);
        } else if (overviewRes.rounds.length > 0) {
          const first = overviewRes.rounds[0];
          setSelectedKey(`${first.year}:${first.track_key}`);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setList([]);
        setOverview(null);
        setError(err instanceof Error ? err.message : 'Failed to load evaluations');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [year, retryNonce]);

  useEffect(() => {
    if (!parentTrackKey || overview?.rounds.length === 0) return;
    const expected = `${year}:${parentTrackKey}`;
    if (selectedKey && selectedKey !== expected && overview?.rounds.some((r) => r.track_key === parentTrackKey)) {
      setSelectedKey(expected);
    }
  }, [parentTrackKey, year, overview, selectedKey]);

  useEffect(() => {
    if (!selectedKey) return;
    const controller = new AbortController();
    const [yr, track] = selectedKey.split(':');
    const yrNum = Number(yr);
    if (!Number.isInteger(yrNum) || yrNum < 1950 || !track) {
      setDetailError('Invalid round identifier');
      setLoading(false);
      return;
    }

    setLoading(true);
    setDetailError(null);
    setDetail(null);
    setComparison(null);

    Promise.allSettled([
      api.evaluationDetail(yrNum, track, controller.signal),
      api.modelComparison(yrNum, track, controller.signal),
    ])
      .then(([detRes, cmpRes]) => {
        if (controller.signal.aborted) return;
        if (detRes.status === 'fulfilled') {
          setDetail(detRes.value);
        } else {
          setDetailError(detRes.reason instanceof Error ? detRes.reason.message : 'Failed to load evaluation detail');
        }
        if (cmpRes.status === 'fulfilled') setComparison(cmpRes.value);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [selectedKey, detailRetryNonce]);

  const overviewRounds = overview?.rounds ?? [];
  const selectedTrackKey = selectedKey.includes(':') ? selectedKey.split(':')[1] : '';

  const selectedRoundIdx = useMemo(
    () => overviewRounds.findIndex((r) => r.track_key === selectedTrackKey),
    [overviewRounds, selectedTrackKey],
  );

  const selectTrack = useCallback(
    (trackKey: string, scrollToRail = false) => {
      setSelectedKey(`${year}:${trackKey}`);
      onSelectTrack?.(trackKey);
      if (scrollToRail && railShellRef.current) {
        railShellRef.current.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
      }
    },
    [year, onSelectTrack, preferredScrollBehavior],
  );

  const handleSelectTrackFromChart = useCallback((tk: string) => selectTrack(tk, true), [selectTrack]);
  const handleSelectTrackDirect = useCallback((tk: string) => selectTrack(tk, false), [selectTrack]);

  const driverCodes = useMemo(() => {
    const set = new Set<string>();
    for (const r of overviewRounds) {
      for (const d of r.drivers) {
        if (d.abbreviation) set.add(d.abbreviation);
      }
    }
    return Array.from(set).sort();
  }, [overviewRounds]);

  useEffect(() => {
    if (!trackedDriver && driverCodes.length > 0) {
      if (pinnedDriver && driverCodes.includes(pinnedDriver)) {
        setTrackedDriver(pinnedDriver);
        return;
      }
      // Pick championship / points leader across overview rounds if available
      const pts = new Map<string, number>();
      for (const r of overviewRounds) {
        for (const d of r.drivers) {
          if (d.abbreviation) {
            pts.set(
              d.abbreviation,
              (pts.get(d.abbreviation) ?? 0) + (d.points ?? 0) + (d.sprint_points ?? 0),
            );
          }
        }
      }
      const leader = Array.from(pts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
      setTrackedDriver(leader && driverCodes.includes(leader) ? leader : driverCodes[0]);
    }
  }, [driverCodes, trackedDriver, pinnedDriver, overviewRounds, setTrackedDriver]);

  const jumpToDriverTracker = useCallback(
    (abbr: string) => {
      setTrackedDriver(abbr);
      trackerRef.current?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
    },
    [preferredScrollBehavior, setTrackedDriver],
  );

  const s = overview?.summary;
  const evalRoundsCount = s?.evaluated_rounds ?? 0;
  const canPrevRound = selectedRoundIdx > 0;
  const canNextRound = selectedRoundIdx >= 0 && selectedRoundIdx < overviewRounds.length - 1;

  const buildEvalCsv = (): { filename: string; csv: string } | null => {
    if (detail && detail.driver_deltas.length > 0) {
      const csv = rowsToCsv(
        ['Driver', 'Team', 'Grid', 'PredPos', 'ExpectedFinish', 'ActualPos', 'Delta', 'Status', 'WinPct', 'PodPct', 'PtsPct', 'DnfPct'],
        detail.driver_deltas.map((d) => [
          d.abbreviation,
          d.team_name,
          d.is_pit_lane_start ? 'PL' : (d.grid ?? ''),
          d.predicted_position ?? '',
          d.expected_finish != null ? d.expected_finish.toFixed(2) : '',
          d.actual_position ?? '',
          d.delta ?? '',
          d.status ?? '',
          d.win_probability != null ? d.win_probability.toFixed(1) : '',
          d.podium_probability != null ? d.podium_probability.toFixed(1) : '',
          d.points_probability != null ? d.points_probability.toFixed(1) : '',
          d.dnf_probability != null ? d.dnf_probability.toFixed(1) : '',
        ]),
      );
      const slug = detail.track_key.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
      return { filename: `apexgrid-${year}-${slug}-eval.csv`, csv };
    }
    if (overviewRounds.length > 0) {
      const csv = rowsToCsv(
        ['Round', 'Track', 'GrandPrix', 'WinnerHit', 'WinnerInPodium', 'PredWinner', 'ActualWinner', 'MAE', 'Spearman'],
        overviewRounds.map((r) => [
          r.round_num ?? '',
          r.track_key,
          r.display_name,
          r.winner_hit ? 'YES' : 'NO',
          r.winner_in_podium ? 'YES' : 'NO',
          r.pred_winner ?? '',
          r.actual_winner ?? '',
          r.mae_expected != null ? r.mae_expected.toFixed(2) : '',
          r.spearman != null ? r.spearman.toFixed(4) : '',
        ]),
      );
      return { filename: `apexgrid-${year}-eval-season.csv`, csv };
    }
    return null;
  };

  const setTransientCsvFeedback = (next: 'copied' | 'downloaded') => {
    setCsvFeedback(next);
    if (csvTimerRef.current !== null) window.clearTimeout(csvTimerRef.current);
    csvTimerRef.current = window.setTimeout(() => {
      setCsvFeedback('idle');
      csvTimerRef.current = null;
    }, 2200);
  };

  const handleDownloadCsv = () => {
    const payload = buildEvalCsv();
    if (!payload) return;
    downloadCsvFile(payload.filename, payload.csv);
    setTransientCsvFeedback('downloaded');
    setExportOpen(false);
  };

  const handleCopyCsv = async () => {
    const payload = buildEvalCsv();
    if (!payload) return;
    const ok = await copyTextToClipboard(payload.csv);
    if (ok) {
      setTransientCsvFeedback('copied');
      setExportOpen(false);
    }
  };

  const buildSeasonExportOpts = (): EvalSeasonExportOptions | null => {
    if (!s || overviewRounds.length === 0) return null;
    const roundDots = overviewRounds.map((r) => ({
      code: r.track_key.slice(0, 3).toUpperCase(),
      outcome: r.winner_hit
        ? ('winner' as const)
        : r.winner_in_podium
          ? ('podium' as const)
          : ('miss' as const),
    }));
    const modelName = detail?.source_file
      ? formatCompactModel(overviewRounds.find((r) => r.track_key === detail.track_key)?.model_name)
      : formatCompactModel(overviewRounds[0]?.model_name);
    return {
      year,
      evaluatedRounds: evalRoundsCount,
      totalRounds: overviewRounds.length,
      winnerHits: s.winner_hits,
      winnerInPodiumHits: s.winner_in_podium_hits,
      avgMae: s.avg_mae_expected,
      avgSpearman: s.avg_spearman,
      avgTop10Overlap: s.avg_top10_overlap,
      avgDnfAccuracy: s.avg_dnf_accuracy,
      modelLabel: modelName,
      rounds: roundDots,
    };
  };

  const buildRoundExportOpts = (): EvalRoundExportOptions | null => {
    if (!detail || detail.driver_deltas.length === 0) return null;
    const predSorted = [...detail.driver_deltas]
      .filter((d) => d.predicted_position != null)
      .sort((a, b) => (a.predicted_position ?? 99) - (b.predicted_position ?? 99))
      .slice(0, 3);
    const actSorted = [...detail.driver_deltas]
      .filter((d) => d.actual_position != null && isClassifiedStatus(d.status))
      .sort((a, b) => (a.actual_position ?? 99) - (b.actual_position ?? 99))
      .slice(0, 3);
    const actSet = new Set(actSorted.map((a) => a.abbreviation));
    const predTop3 = predSorted.map((d) => {
      const act = actSorted.find((a) => a.abbreviation === d.abbreviation);
      const classified = isClassifiedStatus(d.status);
      const badge =
        act && act.actual_position === d.predicted_position
          ? 'EXACT'
          : actSet.has(d.abbreviation)
            ? 'PODIUM'
            : !classified
              ? isDnsStatus(d.status)
                ? 'DNS'
                : 'DNF'
              : d.actual_position != null
                ? `P${d.actual_position}`
                : '—';
      return {
        pos: d.predicted_position ?? 0,
        abbr: d.abbreviation,
        teamColor: getTeamColor(d.team_name),
        badge,
      };
    });
    const actTop3 = actSorted.map((d) => ({
      pos: d.actual_position ?? 0,
      abbr: d.abbreviation,
      teamColor: getTeamColor(d.team_name),
      badge: d.predicted_position != null ? `PRED P${d.predicted_position}` : undefined,
    }));
    const modelName = overviewRounds.find((r) => r.track_key === detail.track_key)?.model_name;
    return {
      year,
      displayName: detail.display_name,
      trackKey: detail.track_key,
      roundNum: detail.round_num,
      predictedTop3: predTop3,
      actualTop3: actTop3,
      mae: detail.metrics.mae_expected_finish,
      spearman: detail.metrics.spearman,
      top10Hits: detail.metrics.top10_hits,
      dnfAccuracy: detail.metrics.dnf_accuracy,
      modelLabel: formatCompactModel(modelName),
    };
  };

  const handleDownloadPng = () => {
    if (exportPreset === 'round') {
      const opts = buildRoundExportOpts();
      if (!opts) return;
      downloadEvalRoundCardPng(opts);
    } else {
      const opts = buildSeasonExportOpts();
      if (!opts) return;
      downloadEvalSeasonCardPng(opts);
    }
    setExportOpen(false);
  };

  const handleCopyPng = async () => {
    let ok = false;
    if (exportPreset === 'round') {
      const opts = buildRoundExportOpts();
      if (opts) ok = await copyEvalRoundCardPng(opts);
    } else {
      const opts = buildSeasonExportOpts();
      if (opts) ok = await copyEvalSeasonCardPng(opts);
    }
    setPngFeedback(ok ? 'copied' : 'error');
    if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    pngTimerRef.current = window.setTimeout(() => {
      setPngFeedback('idle');
      pngTimerRef.current = null;
    }, 2200);
    if (ok) setExportOpen(false);
  };

  const {
    avgWinBrier,
    avgPodiumBrier,
    avgPointsBrier,
    avgDnfBrier,
    avgRps,
    avgWinLogLoss,
    avgCvMae,
    winBrierEstimated,
    podiumBrierEstimated,
    pointsBrierEstimated,
    dnfBrierEstimated,
    rpsEstimated,
    winLogLossEstimated,
    cvMaeIsSelection,
  } = useMemo(() => {
    const avgOf = (vals: Array<number | null | undefined>) => {
      const clean = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      return clean.length > 0 ? clean.reduce((a, b) => a + b, 0) / clean.length : null;
    };
    return {
      avgWinBrier: avgOf(list.map((ev) => ev.metrics.win_brier)),
      avgPodiumBrier: avgOf(list.map((ev) => ev.metrics.podium_brier)),
      avgPointsBrier: avgOf(list.map((ev) => ev.metrics.points_brier)),
      avgDnfBrier: avgOf(list.map((ev) => ev.metrics.dnf_brier)),
      avgRps: avgOf(list.map((ev) => ev.metrics.rps)),
      avgWinLogLoss: avgOf(list.map((ev) => ev.metrics.win_log_loss)),
      avgCvMae: avgOf(list.map((ev) => ev.metrics.cv_mae)),
      winBrierEstimated: list.some((ev) => ev.metrics.win_brier_estimated),
      podiumBrierEstimated: list.some((ev) => ev.metrics.podium_brier_estimated),
      pointsBrierEstimated: list.some((ev) => ev.metrics.points_brier_estimated),
      dnfBrierEstimated: list.some((ev) => ev.metrics.dnf_brier_estimated),
      rpsEstimated: list.some((ev) => ev.metrics.rps_estimated),
      winLogLossEstimated: list.some((ev) => ev.metrics.win_log_loss_estimated),
      cvMaeIsSelection: list.some((ev) => ev.metrics.cv_mae_is_selection),
    };
  }, [list]);

  const archetypeSplits = useMemo(() => {
    if (evalRoundsCount < 3 || overviewRounds.length === 0) return [];
    const groups = new Map<string, { label: string; count: number; hits: number; maes: number[] }>();
    for (const r of overviewRounds) {
      const rawType = (circuitTypes[r.track_key] || '').toLowerCase();
      if (!rawType) continue;
      const key = rawType === 'permanent' ? 'permanent' : 'street_temp';
      const label = key === 'permanent' ? 'Permanent Circuits' : 'Street / Temporary';
      const g = groups.get(key) ?? { label, count: 0, hits: 0, maes: [] };
      g.count += 1;
      if (r.winner_hit) g.hits += 1;
      if (typeof r.mae_expected === 'number' && Number.isFinite(r.mae_expected)) {
        g.maes.push(r.mae_expected);
      }
      groups.set(key, g);
    }
    return Array.from(groups.values()).map((g) => ({
      label: g.label,
      count: g.count,
      hits: g.hits,
      hitPct: g.count > 0 ? (g.hits / g.count) * 100 : 0,
      avgMae: g.maes.length > 0 ? g.maes.reduce((a, b) => a + b, 0) / g.maes.length : null,
    }));
  }, [evalRoundsCount, overviewRounds, circuitTypes]);

  const residualLeaders = useMemo(() => {
    if (evalRoundsCount < 3 || overviewRounds.length === 0) {
      return { overperformers: [], underperformers: [] };
    }
    const acc = new Map<string, { abbr: string; team: string; sumDelta: number; count: number }>();
    for (const r of overviewRounds) {
      for (const d of r.drivers) {
        if (
          !isClassifiedStatus(d.status) ||
          d.actual_position == null ||
          d.expected_finish == null ||
          !Number.isFinite(d.actual_position) ||
          !Number.isFinite(d.expected_finish)
        ) {
          continue;
        }
        const cur = acc.get(d.abbreviation) ?? {
          abbr: d.abbreviation,
          team: d.team_name,
          sumDelta: 0,
          count: 0,
        };
        cur.sumDelta += d.expected_finish - d.actual_position;
        cur.count += 1;
        if (d.team_name) cur.team = d.team_name;
        acc.set(d.abbreviation, cur);
      }
    }
    const eligible = Array.from(acc.values()).filter((x) => x.count >= 5);
    const overperformers = [...eligible]
      .filter((x) => x.sumDelta > 0)
      .sort((a, b) => b.sumDelta - a.sumDelta)
      .slice(0, 3);
    const underperformers = [...eligible]
      .filter((x) => x.sumDelta < 0)
      .sort((a, b) => a.sumDelta - b.sumDelta)
      .slice(0, 3);
    return { overperformers, underperformers };
  }, [evalRoundsCount, overviewRounds]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="view-heading-bar">
        <h1 className="view-h1">{year} Model Evaluations</h1>
       
      </div>

      {/* Command Ribbon */}
      <div className="panel eval-ribbon">
        <div className="panel-body selector-bar-body">
          <div className="selector-controls-group">
            <SeasonSelector year={year} seasons={seasons} onChange={onYearChange} idPrefix="eval" />

            {overviewRounds.length > 0 && (
              <div className="field field-grow selector-round-field">
                <div className="round-picker-row">
                  <RoundStepper
                    canPrev={canPrevRound}
                    canNext={canNextRound}
                    onPrev={() => canPrevRound && handleSelectTrackDirect(overviewRounds[selectedRoundIdx - 1].track_key)}
                    onNext={() => canNextRound && handleSelectTrackDirect(overviewRounds[selectedRoundIdx + 1].track_key)}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <CustomSelect
                      id="eval-round-select"
                      value={selectedTrackKey}
                      options={overviewRounds.map((r) => ({
                        value: r.track_key,
                        label: `${r.round_num != null ? `R${String(r.round_num).padStart(2, '0')}- ` : ''}${r.display_name}`,
                      }))}
                      onChange={handleSelectTrackDirect}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="selector-meta-group">
            {overviewRounds.length > 0 && (
              <span className="badge mono selector-pill">
                {evalRoundsCount} / {overviewRounds.length} EVALUATED
              </span>
            )}

            <div className="pred-export-wrap">
              <button
                ref={exportTriggerRef}
                type="button"
                className={`export-btn ${pngFeedback === 'copied' || csvFeedback === 'copied' || csvFeedback === 'downloaded' ? 'copied' : ''}`}
                disabled={!s && !detail && overviewRounds.length === 0}
                aria-expanded={exportOpen}
                aria-haspopup="dialog"
                onClick={() => setExportOpen((v) => !v)}
                title="Open PNG & CSV export options"
              >
                {pngFeedback === 'copied' || csvFeedback === 'copied' ? <Check size={11} aria-hidden="true" /> : <Download size={11} aria-hidden="true" />}
                {pngFeedback === 'copied'
                  ? 'COPIED PNG'
                  : csvFeedback === 'copied'
                    ? 'COPIED CSV'
                    : csvFeedback === 'downloaded'
                      ? 'SAVED CSV'
                      : 'EXPORT'}
                <ChevronDown size={11} aria-hidden="true" />
              </button>

              <ExportPopover
                open={exportOpen}
                onClose={() => setExportOpen(false)}
                triggerRef={exportTriggerRef}
                ariaLabel="Export PNG and CSV options"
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

                <div className="pred-export-presets" role="radiogroup" aria-label="Evaluation export preset">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={exportPreset === 'season'}
                    disabled={!s}
                    className={`pred-export-preset${exportPreset === 'season' ? ' active' : ''}`}
                    onClick={() => setExportPreset('season')}
                  >
                    <span className="pred-export-radio" aria-hidden="true" />
                    <span className="pred-export-preset-copy">
                      <strong>Season Model Report Card</strong>
                      <small>1200×630 · KPIs &amp; round outcome strip</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={exportPreset === 'round'}
                    disabled={!detail}
                    className={`pred-export-preset${exportPreset === 'round' ? ' active' : ''}`}
                    onClick={() => setExportPreset('round')}
                  >
                    <span className="pred-export-radio" aria-hidden="true" />
                    <span className="pred-export-preset-copy">
                      <strong>Selected Round Accuracy Card</strong>
                      <small>1200×630 · Pred vs Actual podium</small>
                    </span>
                  </button>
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
                    disabled={exportPreset === 'round' ? !detail : !s || overviewRounds.length === 0}
                    onClick={handleDownloadPng}
                  >
                    <Download size={12} aria-hidden="true" />
                    Download PNG
                  </button>
                  <button
                    type="button"
                    className="pred-export-btn-secondary"
                    disabled={exportPreset === 'round' ? !detail : !s || overviewRounds.length === 0}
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
                    disabled={!detail && overviewRounds.length === 0}
                    onClick={handleDownloadCsv}
                  >
                    <Download size={12} aria-hidden="true" />
                    {csvFeedback === 'downloaded' ? 'Saved CSV' : 'Download CSV'}
                  </button>
                  <button
                    type="button"
                    className="pred-export-btn-secondary"
                    disabled={!detail && overviewRounds.length === 0}
                    onClick={handleCopyCsv}
                  >
                    {csvFeedback === 'copied' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    {csvFeedback === 'copied' ? 'Copied CSV' : 'Copy CSV'}
                  </button>
                </div>
              </ExportPopover>
            </div>
          </div>
        </div>
      </div>

      

      {(error || detailError || roundsError) && (
        <ErrorBanner
          message={error || detailError || `Archive Error: ${roundsError}`}
          onRetry={() => {
            if (roundsError && onRefreshArchive) onRefreshArchive();
            if (detailError && !error) {
              setDetailRetryNonce((n) => n + 1);
            } else {
              setRetryNonce((n) => n + 1);
            }
          }}
        />
      )}

      {loading && !detail && overviewRounds.length === 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-live="polite" aria-busy="true">
          <div className="eval-kpi-strip">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-card" />
            ))}
          </div>
          <div className="grid-2">
            <div className="skeleton skeleton-card" style={{ height: 180 }} />
            <div className="skeleton skeleton-card" style={{ height: 180 }} />
          </div>
        </div>
      )}

      {!loading && !error && overviewRounds.length === 0 && list.length === 0 && (
        <div className="panel">
          <div className="panel-body" style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: 32 }}>
            No post-race evaluation artifacts are available for season {year} yet.
          </div>
        </div>
      )}

      {/* Season Telemetry Strip (8 KPIs) */}
      {s && overviewRounds.length > 0 && (
        <EvalKpiStrip
          year={year}
          summary={s}
          avgWinBrier={avgWinBrier}
          avgPodiumBrier={avgPodiumBrier}
          avgPointsBrier={avgPointsBrier}
          avgDnfBrier={avgDnfBrier}
          avgRps={avgRps}
          avgWinLogLoss={avgWinLogLoss}
          avgCvMae={avgCvMae}
          winBrierEstimated={winBrierEstimated}
          podiumBrierEstimated={podiumBrierEstimated}
          pointsBrierEstimated={pointsBrierEstimated}
          dnfBrierEstimated={dnfBrierEstimated}
          rpsEstimated={rpsEstimated}
          winLogLossEstimated={winLogLossEstimated}
          cvMaeIsSelection={cvMaeIsSelection}
        />
      )}

      {/* Inline SVG Telemetry Charts */}
      {overviewRounds.length > 0 && (
        <EvalSeasonCharts
          year={year}
          rounds={overviewRounds}
          summary={s ?? null}
          selectedTrackKey={selectedTrackKey}
          hoveredTrackKey={hoveredTrackKey}
          onHoverRound={setHoveredTrackKey}
          onSelectRound={handleSelectTrackFromChart}
          onSelectRoundAndDriver={(tk, abbr) => {
            handleSelectTrackFromChart(tk);
            jumpToDriverTracker(abbr);
          }}
        />
      )}

      {/* Upset & Surprise Ledger (directly above Round Inspector) */}
      {evalRoundsCount > 0 && overviewRounds.length > 0 && (
        <UpsetLedger
          rounds={overviewRounds}
          onSelectRound={handleSelectTrackDirect}
        />
      )}

      {/* Timing Rail + Round Evaluation Panel */}
      {(overviewRounds.length > 0 || detail) && (
        <div ref={railShellRef} className="grid-sidebar">
          <EvalRoundRail
            year={year}
            rounds={overviewRounds}
            filter={filter}
            onFilterChange={setFilter}
            selectedTrackKey={selectedTrackKey}
            hoveredTrackKey={hoveredTrackKey}
            onHoverRound={setHoveredTrackKey}
            onSelectRound={handleSelectTrackDirect}
          />

          <EvalRoundDetail
            year={year}
            loading={loading}
            detail={detail}
            comparison={comparison}
            trackedDriver={trackedDriver}
            onJumpToDriver={jumpToDriverTracker}
          />
        </div>
      )}

      {/* Collapsible Season Splits & Residual Leaders */}
      {(archetypeSplits.length > 0 || residualLeaders.overperformers.length > 0 || residualLeaders.underperformers.length > 0) && (
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Season Splits &amp; Residual Leaders</span>
            <button
              type="button"
              className={`btn-markings ${showSeasonBreakdown ? 'active' : ''}`}
              aria-expanded={showSeasonBreakdown}
              aria-controls="eval-season-breakdown"
              onClick={() => setShowSeasonBreakdown((v) => !v)}
            >
              {showSeasonBreakdown ? 'HIDE BREAKDOWN' : 'SHOW BREAKDOWN'}
            </button>
          </div>
          {showSeasonBreakdown && (
            <div id="eval-season-breakdown" className="pred-detail-collapse">
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {archetypeSplits.length > 0 && (
                <div className="grid-2" aria-label="Track archetype performance splits">
                  {archetypeSplits.map((sp) => (
                    <div key={sp.label} className="kpi" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span className="kpi-label">{sp.label}</span>
                        <span className="kpi-sub">
                          {sp.hits} / {sp.count} P1 HITS ({sp.hitPct.toFixed(1)}%)
                        </span>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <span className="kpi-value ice mono" style={{ fontSize: 20 }}>
                          {sp.avgMae !== null ? sp.avgMae.toFixed(2) : '—'}
                        </span>
                        <div className="kpi-sub">AVG MAE</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(residualLeaders.overperformers.length > 0 || residualLeaders.underperformers.length > 0) && (
                <div className="grid-2" aria-label="Cumulative expected vs actual residual leaders">
                  <div className="panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="kpi-label">Top Overperformers (vs. Expected)</span>
                      <span className="badge badge-green">GAINED POS</span>
                    </div>
                    {residualLeaders.overperformers.map((d) => (
                      <button
                        key={d.abbr}
                        type="button"
                        className="driver-link-btn"
                        style={{ width: '100%', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--surface-1)', borderRadius: 'var(--radius-xs)' }}
                        onClick={() => jumpToDriverTracker(d.abbr)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 14 }} />
                          <span className="driver-abbr">{d.abbr}</span>
                          <span className="driver-team" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.team}</span>
                        </span>
                        <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--green)', flexShrink: 0 }}>
                          +{d.sumDelta.toFixed(1)} pos ({d.count}R)
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="panel-elevated" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="kpi-label">Top Underperformers (vs. Expected)</span>
                      <span className="badge badge-red">LOST POS</span>
                    </div>
                    {residualLeaders.underperformers.map((d) => (
                      <button
                        key={d.abbr}
                        type="button"
                        className="driver-link-btn"
                        style={{ width: '100%', justifyContent: 'space-between', padding: '6px 8px', background: 'var(--surface-1)', borderRadius: 'var(--radius-xs)' }}
                        onClick={() => jumpToDriverTracker(d.abbr)}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <span className="team-stripe" style={{ background: getTeamColor(d.team), height: 14 }} />
                          <span className="driver-abbr">{d.abbr}</span>
                          <span className="driver-team" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.team}</span>
                        </span>
                        <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--red-text)', flexShrink: 0 }}>
                          {d.sumDelta.toFixed(1)} pos ({d.count}R)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Driver Season Tracker (R01–R23) */}
      <DriverSeasonTracker
        ref={trackerRef}
        year={year}
        driverCodes={driverCodes}
        trackedDriver={trackedDriver}
        onTrackedDriverChange={setTrackedDriver}
        overviewRounds={overviewRounds}
        selectedTrackKey={selectedTrackKey}
        onSelectTrack={handleSelectTrackFromChart}
      />
    </div>
  );
}
