import { useCallback, useEffect, useRef, useState } from 'react';
import { usePinnedFavorites } from '../../shared/hooks/usePinnedFavorites';
import { formatCompactModel, isClassifiedStatus, isDnsStatus } from '../../shared/utils/format';
import { getTeamColor } from '../../shared/utils/teams';
import { formatDriverName } from '../../shared/utils/driverNames';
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
import { ExportPopoverPanel } from '../../shared/components/ExportPopoverPanel';
import { RoundStepper } from '../../shared/components/RoundStepper';
import { SeasonSelector } from '../../shared/components/SeasonSelector';
import { EvalSeasonCharts } from './EvalSeasonCharts';
import { DriverSeasonTracker } from './DriverSeasonTracker';
import { EvalKpiStrip } from './EvalKpiStrip';
import { EvalRoundDetail } from './EvalRoundDetail';
import { EvalRoundRail, type OutcomeFilter } from './EvalRoundRail';
import { UpsetLedger } from './UpsetLedger';
import { ResidualLeaders } from './ResidualLeaders';
import { useEvaluationData } from './useEvaluationData';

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
  const {
    list,
    overviewRounds,
    summary: s,
    evalRoundsCount,
    selectedTrackKey,
    selectedRoundIdx,
    setSelectedKey,
    detail,
    comparison,
    loading,
    error,
    detailError,
    retryOverview,
    retryDetail,
    driverCodes,
    aggregatedMetrics: {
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
    },
    archetypeSplits,
    residualLeaders,
  } = useEvaluationData(year, parentTrackKey ?? undefined);

  const [filter, setFilter] = useState<OutcomeFilter>('all');
  const isControlledTrackedDriver =
    controlledTrackedDriver !== undefined && onTrackedDriverChange !== undefined;
  const [localTrackedDriver, setLocalTrackedDriver] = useState<string>(controlledTrackedDriver || '');
  const trackedDriver = isControlledTrackedDriver ? controlledTrackedDriver : localTrackedDriver;
  const setTrackedDriver = useCallback(
    (abbr: string) => {
      if (!isControlledTrackedDriver) {
        setLocalTrackedDriver(abbr);
      }
      onTrackedDriverChange?.(abbr);
    },
    [isControlledTrackedDriver, onTrackedDriverChange],
  );
  const [hoveredTrackKey, setHoveredTrackKey] = useState<string | null>(null);
  const [exportPreset, setExportPreset] = useState<EvalExportPreset>('season');
  const [pngFeedback, setPngFeedback] = useState<'idle' | 'copied' | 'error'>('idle');
  const [csvFeedback, setCsvFeedback] = useState<'idle' | 'copied' | 'downloaded'>('idle');

  const railShellRef = useRef<HTMLDivElement | null>(null);
  const trackerRef = useRef<HTMLDivElement | null>(null);
  const pngTimerRef = useRef<number | null>(null);
  const csvTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setFilter('all');
    if (!isControlledTrackedDriver) {
      setLocalTrackedDriver('');
    }
  }, [year, isControlledTrackedDriver]);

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

  const selectTrack = useCallback(
    (trackKey: string, scrollToRail = false) => {
      setSelectedKey(`${year}:${trackKey}`);
      onSelectTrack?.(trackKey);
      if (scrollToRail && railShellRef.current) {
        railShellRef.current.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'start' });
      }
    },
    [year, onSelectTrack, preferredScrollBehavior, setSelectedKey],
  );

  const handleSelectTrackFromChart = useCallback((tk: string) => selectTrack(tk, true), [selectTrack]);
  const handleSelectTrackDirect = useCallback((tk: string) => selectTrack(tk, false), [selectTrack]);

  const canPrevRound = selectedRoundIdx > 0;
  const canNextRound = selectedRoundIdx >= 0 && selectedRoundIdx < overviewRounds.length - 1;

  const buildEvalCsv = (): { filename: string; csv: string } | null => {
    if (detail && detail.driver_deltas.length > 0) {
      const csv = rowsToCsv(
        ['Driver', 'DriverName', 'Team', 'Grid', 'PredPos', 'ExpectedFinish', 'ActualPos', 'Delta', 'Status', 'WinPct', 'PodPct', 'PtsPct', 'DnfPct'],
        detail.driver_deltas.map((d) => [
          d.abbreviation,
          formatDriverName(d.abbreviation, 'full'),
          d.team_name,
          d.is_pit_lane_start ? 'pl' : (d.grid ?? ''),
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
        ['Round', 'Track', 'GrandPrix', 'WinnerHit', 'WinnerInPodium', 'PredWinner', 'PredWinnerName', 'ActualWinner', 'ActualWinnerName', 'MAE', 'Spearman'],
        overviewRounds.map((r) => [
          r.round_num ?? '',
          r.track_key,
          r.display_name,
          r.winner_hit ? 'YES' : 'NO',
          r.winner_in_podium ? 'YES' : 'NO',
          r.pred_winner ?? '',
          r.pred_winner ? formatDriverName(r.pred_winner, 'full') : '',
          r.actual_winner ?? '',
          r.actual_winner ? formatDriverName(r.actual_winner, 'full') : '',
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
  };

  const handleCopyCsv = async () => {
    const payload = buildEvalCsv();
    if (!payload) return;
    const ok = await copyTextToClipboard(payload.csv);
    if (ok) {
      setTransientCsvFeedback('copied');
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
          ? 'Exact'
          : actSet.has(d.abbreviation)
            ? 'Podium'
            : !classified
              ? isDnsStatus(d.status)
                ? 'DNS'
                : 'DNF'
              : d.actual_position != null
                ? `P${d.actual_position}`
                : '-';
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
  };

  const handleCopyPng = async (): Promise<boolean> => {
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
    return ok;
  };

  useEffect(() => {
    if (!trackedDriver && driverCodes.length > 0) {
      if (pinnedDriver && driverCodes.includes(pinnedDriver)) {
        setTrackedDriver(pinnedDriver);
        return;
      }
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
                {evalRoundsCount} / {overviewRounds.length} evaluated
              </span>
            )}

            <ExportPopoverPanel
              triggerDisabled={!s && !detail && overviewRounds.length === 0}
              ariaLabel="Export PNG and CSV options"
              presetGroupLabel="Evaluation export preset"
              presets={[
                { key: 'season', label: 'Season Model Report Card', meta: '1200×630 · KPIs & round outcome strip', disabled: !s },
                { key: 'round', label: 'Selected Round Accuracy Card', meta: '1200×630 · Pred vs Actual podium', disabled: !detail },
              ]}
              preset={exportPreset}
              onPresetChange={setExportPreset}
              pngFeedback={pngFeedback}
              csvFeedback={csvFeedback}
              pngDisabled={exportPreset === 'round' ? !detail : !s || overviewRounds.length === 0}
              csvDisabled={!detail && overviewRounds.length === 0}
              onDownloadPng={handleDownloadPng}
              onCopyPng={handleCopyPng}
              onDownloadCsv={handleDownloadCsv}
              onCopyCsv={handleCopyCsv}
            />
          </div>
        </div>
      </div>

      

      {(error || detailError || roundsError) && (
        <ErrorBanner
          message={error || detailError || `Archive Error: ${roundsError}`}
          onRetry={() => {
            if (roundsError && onRefreshArchive) onRefreshArchive();
            if (detailError && !error) {
              retryDetail();
            } else {
              retryOverview();
            }
          }}
        />
      )}

      {loading && !detail && overviewRounds.length === 0 && (
        <div className="view-skeleton" aria-live="polite" aria-busy="true">
          <div className="eval-kpi-strip">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-card" />
            ))}
          </div>
          <div className="grid-2">
            <div className="skeleton skeleton-card" style={{ height: 180 }} />
            <div className="skeleton skeleton-card" style={{ height: 180 }} />
          </div>
          <div className="skeleton skeleton-card" style={{ height: 54 }} />
          <div className="panel">
            <div className="panel-body">
              {Array.from({ length: 20 }).map((_, i) => (
                <div key={i} className="skeleton skeleton-row" />
              ))}
            </div>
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
          key={year}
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
      <ResidualLeaders
        archetypeSplits={archetypeSplits}
        overperformers={residualLeaders.overperformers}
        underperformers={residualLeaders.underperformers}
        onSelectDriver={jumpToDriverTracker}
      />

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
