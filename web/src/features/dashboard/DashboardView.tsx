import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Compass,
  Play,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../../shared/api/mappers';
import { DEFAULT_PIT_LOSS_SEC, getCircuitMeta } from './circuitMeta';
import { CircuitBlueprint } from './CircuitBlueprint';
import { CustomSelect } from '../../shared/components/CustomSelect';
import { ErrorBanner } from '../../shared/components/ErrorBanner';
import { RoundStepper } from '../../shared/components/RoundStepper';
import { SeasonSelector } from '../../shared/components/SeasonSelector';
import { formatCompactModel, normalizePct, STAGE_LABELS } from '../../shared/utils/format';
import { DriverName } from '../../shared/components/DriverName';
import { useAnimatedNumber } from '../../shared/hooks/useAnimatedNumber';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { CircuitDnaRadar } from './CircuitDnaRadar';
import { SeasonPaceSparkline } from './SeasonPaceSparkline';
import {
  formatCountdown,
  formatSessionTimes,
  formatWeekendRange,
  resolveWeekendSessionState,
} from './schedule';
import type { PredictionResultPayload, PredictionStage, RoundSummary } from '../../shared/api/types';

interface DashboardViewProps {
  year: number;
  seasons?: number[];
  onYearChange: (year: number) => void;
  rounds: RoundSummary[];
  selectedRound: RoundSummary | null;
  onSelectRound: (round: RoundSummary) => void;
  onInspectStage: (round: RoundSummary, stage: PredictionStage) => void;
  onRefreshArchive?: () => void;
  loading: boolean;
  error: string | null;
}

function parseLapRecordSeconds(timeStr?: string): number | null {
  if (!timeStr) return null;
  const parts = timeStr.trim().split(':');
  if (parts.length !== 2) return null;
  const mins = Number(parts[0]);
  const secs = Number(parts[1]);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || mins < 0 || secs < 0) return null;
  return mins * 60 + secs;
}

function statusBadgeClass(status: string): string {
  const s = status.toUpperCase();
  if (s === 'VALIDATED' || s === 'OK' || s === 'YES' || s === 'READY' || s === 'CACHED_ARTIFACTS') {
    return 'badge badge-green';
  }
  if (s === 'EXPERIMENTAL' || s === 'WARN' || s === 'RECENT_DELAY') {
    return 'badge badge-amber';
  }
  if (s === 'BLOCKED' || s === 'MISSING' || s === 'INVALID' || s === 'NO') {
    return 'badge badge-red';
  }
  return 'badge';
}

function getStagesForSessionSlug(
  slug: string,
): Array<{ key: PredictionStage; label: string }> {
  const s = slug.toLowerCase();
  if (s === 'fp1') {
    return [
      { key: 'pre_fp1', label: 'Pre-FP1' },
      { key: 'after_fp1', label: 'FP1' },
    ];
  }
  if (s === 'fp2') return [{ key: 'after_fp2', label: 'FP2' }];
  if (s === 'fp3') return [{ key: 'after_fp3', label: 'FP3' }];
  if (s === 'sprint_qualifying' || s === 'sprint_shootout') {
    return [{ key: 'after_sprint_qualifying', label: 'Sprint Q' }];
  }
  if (s === 'sprint_race' || s === 'sprint') {
    return [{ key: 'after_sprint_race', label: 'Sprint' }];
  }
  if (s === 'qualifying') return [{ key: 'after_qualifying', label: 'Quali' }];
  if (s === 'race') {
    return [
      { key: 'before_race', label: 'Pre-race' },
      { key: 'post_race', label: 'Post-race' },
    ];
  }
  return [];
}

function getFallbackSessionSlots(
  isSprint: boolean,
): Array<{ slug: string; name: string }> {
  return isSprint
    ? [
        { slug: 'fp1', name: 'Practice 1' },
        { slug: 'sprint_qualifying', name: 'Sprint Qualifying' },
        { slug: 'sprint_race', name: 'Sprint' },
        { slug: 'qualifying', name: 'Qualifying' },
        { slug: 'race', name: 'Race' },
      ]
    : [
        { slug: 'fp1', name: 'Practice 1' },
        { slug: 'fp2', name: 'Practice 2' },
        { slug: 'fp3', name: 'Practice 3' },
        { slug: 'qualifying', name: 'Qualifying' },
        { slug: 'race', name: 'Race' },
      ];
}

export function DashboardView({
  year,
  seasons,
  onYearChange,
  rounds,
  selectedRound,
  onSelectRound,
  onInspectStage,
  onRefreshArchive,
  loading,
  error,
}: DashboardViewProps) {
  const [showMarkings, setShowMarkings] = useState(true);
  const [showReadinessLog, setShowReadinessLog] = useState(false);
  const [prediction, setPrediction] = useState<PredictionResultPayload | null>(null);
  const [predLoading, setPredLoading] = useState(false);
  const [predError, setPredError] = useState<string | null>(null);
  const [predRetryNonce, setPredRetryNonce] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const sessionState = useMemo(() => {
    const sessions = selectedRound?.sessions;
    if (!sessions || sessions.length === 0) return null;
    return resolveWeekendSessionState(sessions, nowMs);
  }, [selectedRound?.sessions, nowMs]);

  const isFarUpcoming =
    sessionState?.activeKind === 'next' &&
    sessionState.activeSession != null &&
    sessionState.activeSession.startMs - nowMs > 48 * 3600 * 1000;

  useEffect(() => {
    if (!sessionState || sessionState.activeKind === 'completed') return;
    const intervalMs = isFarUpcoming ? 60000 : 1000;
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [sessionState?.activeKind, isFarUpcoming, selectedRound?.track_key]);

  const defaultQuickStage: PredictionStage = useMemo(() => {
    const cached = selectedRound?.cached_stages ?? [];
    if (cached.includes('post_race')) return 'post_race';
    if (cached.includes('after_qualifying')) return 'after_qualifying';
    if (cached.length > 0) {
      const last = cached[cached.length - 1];
      const knownStages: readonly PredictionStage[] = [
        'pre_fp1',
        'after_fp1',
        'after_sprint_qualifying',
        'after_sprint_race',
        'after_fp2',
        'after_fp3',
        'after_qualifying',
        'before_race',
        'post_race',
      ];
      return knownStages.find((s) => s === last) ?? 'pre_fp1';
    }
    return 'pre_fp1';
  }, [selectedRound?.cached_stages]);

  const cachedStageSet = useMemo(
    () => new Set(selectedRound?.cached_stages ?? []),
    [selectedRound?.cached_stages],
  );

  useEffect(() => {
    setPrediction(null);
    setPredError(null);
    if (!selectedRound) {
      setPredLoading(false);
      return;
    }
    const controller = new AbortController();
    setPredLoading(true);
    api
      .prediction(year, selectedRound.track_key, defaultQuickStage, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setPrediction(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setPrediction(null);
          setPredError(
            err instanceof Error ? err.message : 'Failed to load prediction snapshot.',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPredLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [year, selectedRound, defaultQuickStage, predRetryNonce]);

  const fullThrottlePct = Math.max(0, Math.min(100, selectedRound?.topology.full_throttle_pct ?? 0));

  const circuitMeta = selectedRound ? getCircuitMeta(selectedRound.track_key) : null;

  const trackLenKm = selectedRound?.topology.track_length_km ?? null;
  const turnsCount = selectedRound?.topology.turns ?? null;
  const cornerDensity =
    turnsCount != null && trackLenKm != null && trackLenKm > 0
      ? (turnsCount / trackLenKm).toFixed(2)
      : null;
  const recordSeconds = parseLapRecordSeconds(selectedRound?.topology.lap_record?.time);
  const avgRecordSpeedKmh =
    trackLenKm != null && trackLenKm > 0 && recordSeconds != null && recordSeconds > 0
      ? ((trackLenKm / recordSeconds) * 3600).toFixed(1)
      : null;
  const paceSecPerKm =
    trackLenKm != null && trackLenKm > 0 && recordSeconds != null && recordSeconds > 0
      ? (recordSeconds / trackLenKm).toFixed(2)
      : null;

  const motionEnabled = useMotionEnabled();
  const p1Row =
    prediction?.rows.find((r) => r.predicted_position === 1) ?? prediction?.rows[0] ?? null;
  const p1WinRaw = normalizePct(p1Row?.win_probability, 'percent');
  const animP1Win = useAnimatedNumber(p1WinRaw, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });
  const animDraws = useAnimatedNumber(prediction?.n_simulations ?? null, { durationMs: 900, animateFromZero: true, enabled: motionEnabled });
  const animRaceDist = useAnimatedNumber(
    selectedRound?.topology.laps != null && selectedRound?.topology.track_length_km != null
      ? selectedRound.topology.laps * selectedRound.topology.track_length_km
      : null,
    { durationMs: 900, enabled: motionEnabled },
  );
  const animElevation = useAnimatedNumber(circuitMeta?.elevationM ?? null, { durationMs: 900, enabled: motionEnabled });
  const animTrackLen = useAnimatedNumber(trackLenKm, { durationMs: 900, enabled: motionEnabled });
  const animThrottle = useAnimatedNumber(selectedRound?.topology.full_throttle_pct ?? null, { durationMs: 900, enabled: motionEnabled });
  const p1WinPct = animP1Win != null ? `${animP1Win.toFixed(1)}%` : '-';
  const trackLenFormatted = useMemo(() => {
    if (animTrackLen == null) return selectedRound?.topology.track_length_km ?? '-';
    const rawStr = trackLenKm != null ? String(trackLenKm) : '';
    const decMatch = rawStr.split('.')[1];
    const decimals = decMatch ? Math.min(3, decMatch.length) : 2;
    return animTrackLen.toFixed(decimals);
  }, [animTrackLen, trackLenKm, selectedRound?.topology.track_length_km]);

  const activeWeights = prediction?.weights ?? selectedRound?.weights ?? null;
  const rawModelName = prediction?.model_name ?? selectedRound?.model_name;
  const blendLabel =
    activeWeights &&
    activeWeights.rf != null &&
    activeWeights.xgb != null &&
    activeWeights.ridge != null
      ? `${Math.round(activeWeights.rf * 100)}/${Math.round(activeWeights.xgb * 100)}/${Math.round(activeWeights.ridge * 100)}`
      : rawModelName && rawModelName.toLowerCase() !== 'auto'
        ? formatCompactModel(rawModelName)
        : '-';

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

  const ribbonSessions = useMemo(() => {
    if (!selectedRound) return [];
    if (selectedRound.sessions && selectedRound.sessions.length > 0) {
      return selectedRound.sessions.map((sess) => ({
        key: `${sess.slug}-${sess.utc}`,
        slug: sess.slug,
        name: sess.name,
        utc: sess.utc,
        stages: getStagesForSessionSlug(sess.slug),
      }));
    }
    return getFallbackSessionSlots(Boolean(selectedRound.is_sprint)).map((slot) => ({
      key: `slot-${slot.slug}`,
      slug: slot.slug,
      name: slot.name,
      utc: null as string | null,
      stages: getStagesForSessionSlug(slot.slug),
    }));
  }, [selectedRound]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="view-heading-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h1 className="view-h1">
            {selectedRound ? selectedRound.display_name : `Circuit Explorer (${year})`}
          </h1>
          {selectedRound?.is_sprint && (
            <span className="badge badge-amber">Sprint</span>
          )}
        </div>
      </div>

      {/* Merged Pit-Wall Ribbon */}
      <div className="panel pitwall-ribbon-card">
        <div className="pitwall-ribbon-top">
          <div className="pitwall-ribbon-controls">
            <div className="selector-controls-group">
              <SeasonSelector year={year} seasons={seasons} onChange={onYearChange} idPrefix="dashboard" />

              <div className="field field-grow selector-round-field">
                <div className="round-picker-row">
                  <RoundStepper
                    canPrev={canPrev}
                    canNext={canNext}
                    onPrev={() => canPrev && onSelectRound(rounds[currentIndex - 1])}
                    onNext={() => canNext && onSelectRound(rounds[currentIndex + 1])}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <CustomSelect
                      id="round-select"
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
            </div>

            {selectedRound && (
              <div className="pitwall-ribbon-actions">
                {(weekendRangeLabel || selectedRound.event_date) && (
                  <div className="pitwall-ribbon-meta">
                    <span className="pitwall-meta-date mono">
                      <Calendar size={11} color="var(--text-secondary)" aria-hidden="true" />
                      {weekendRangeLabel || selectedRound.event_date}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary pitwall-inspect-btn"
                  onClick={() => onInspectStage(selectedRound, defaultQuickStage)}
                >
                  <Play size={12} aria-hidden="true" />
                  Inspect Prediction
                </button>
              </div>
            )}
          </div>
        </div>

      {selectedRound && (
          <div className="pitwall-session-rail-wrap">
            <div
              className="pitwall-session-rail"
              data-scroll-container
              role="region"
              aria-label="Weekend session timetable and stage progression"
            >
              {ribbonSessions.map((sess) => {
                const fmt = sess.utc
                  ? formatSessionTimes(sess.utc, selectedRound.timezone, nowMs, sess.slug)
                  : null;
                const sessStartMs = sess.utc ? new Date(sess.utc).getTime() : NaN;
                const rawStatus = sess.utc
                  ? (sessionState?.statusByKey[`${sess.slug}-${sess.utc}`] ??
                      (fmt?.isCompleted ? 'completed' : 'upcoming'))
                  : selectedRound.has_evaluation
                    ? 'completed'
                    : 'upcoming';
                const isLive = rawStatus === 'live';
                const isNext = rawStatus === 'next';
                const isCompleted = rawStatus === 'completed';
                const hasActiveStage = sess.stages.some((st) => st.key === defaultQuickStage);
                const cardCls = [
                  'pitwall-session-card',
                  isLive ? 'is-live' : '',
                  isNext ? 'is-next' : '',
                  isCompleted && !hasActiveStage ? 'is-completed' : '',
                  hasActiveStage ? 'is-active-stage' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                const countdownText =
                  isLive
                    ? 'In progress'
                    : !isCompleted && Number.isFinite(sessStartMs) && sessStartMs > nowMs
                      ? `T− ${formatCountdown(sessStartMs - nowMs)}`
                      : null;

                return (
                  <div key={sess.key} className={cardCls}>
                    <div className="pitwall-session-body">
                      <div className="pitwall-session-head">
                        <span className="pitwall-session-name">{sess.name}</span>
                        {isLive ? (
                          <span className="badge badge-red pitwall-status-badge">
                            <span className="live-dot live-dot-red" aria-hidden="true" />
                            Live
                          </span>
                        ) : isCompleted ? (
                          <span className="badge badge-green pitwall-status-badge">Completed</span>
                        ) : (
                          <span className={`badge pitwall-status-badge ${isNext ? 'badge-ice' : 'badge-amber'}`}>
                            Upcoming
                          </span>
                        )}
                      </div>

                      {countdownText && (
                        <div
                          className={`pitwall-session-countdown mono ${isLive ? 'is-live' : isNext ? 'is-next' : ''}`}
                          aria-live="off"
                        >
                          {countdownText}
                        </div>
                      )}

                      {fmt ? (
                        <div className="pitwall-session-times mono">
                          <div className="pitwall-time-row">
                            <span className="pitwall-time-label">{fmt.trackDay}</span>
                            <span className="pitwall-time-track">
                              {fmt.trackHm} {fmt.trackTz}
                            </span>
                          </div>
                          <div className="pitwall-time-row">
                            <span className="pitwall-time-label">Your Time</span>
                            <span className="pitwall-time-local">
                              {fmt.localHm} local{fmt.isDayShifted ? ` (${fmt.localDay})` : ''}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="pitwall-session-times mono">
                          <span className="pitwall-time-label">
                            {sess.utc ?? 'Schedule pending'}
                          </span>
                        </div>
                      )}
                    </div>

                    {sess.stages.length > 0 && (
                      <div className="pitwall-session-stage" role="group" aria-label={`${sess.name} prediction stages`}>
                        {sess.stages.map((st) => {
                          const isReady = cachedStageSet.has(st.key);
                          const isActivePill = isReady && st.key === defaultQuickStage;
                          const isEvaluatedPill = isReady && st.key === 'post_race' && selectedRound.has_evaluation;
                          const statusLabel = isEvaluatedPill
                            ? 'Evaluated'
                            : isReady
                              ? 'Available'
                              : 'Not exported';
                          const compactStatus = isEvaluatedPill
                            ? 'Eval'
                            : isReady
                              ? 'Ready'
                              : '-';
                          return (
                            <button
                              key={st.key}
                              type="button"
                              disabled={!isReady}
                              className={`pitwall-stage-pill mono${isActivePill ? ' is-active' : isReady ? ' is-available' : ''}`}
                              aria-label={`${st.label}: ${statusLabel}`}
                              title={
                                isReady
                                  ? `Inspect ${STAGE_LABELS[st.key] || st.key} (${statusLabel})`
                                  : `${STAGE_LABELS[st.key] || st.key} snapshot is not exported in this archive`
                              }
                              onClick={() => {
                                if (isReady) onInspectStage(selectedRound, st.key);
                              }}
                            >
                              <span className="pitwall-stage-pill-label">{st.label}</span>
                              <span className="pitwall-stage-pill-status">{compactStatus}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {error && (
        <ErrorBanner
          message={`Archive Error: ${error}`}
          onRetry={onRefreshArchive}
        />
      )}

      {loading && !selectedRound && (
        <div className="view-skeleton" aria-live="polite" aria-busy="true">
          <div className="dash-circuit-grid">
            <div className="skeleton skeleton-card" style={{ minHeight: 280 }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="grid-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton skeleton-card" style={{ height: 76 }} />
                ))}
              </div>
              <div className="skeleton skeleton-card" style={{ height: 112 }} />
            </div>
          </div>
          <div className="skeleton skeleton-card" style={{ height: 96 }} />
        </div>
      )}

      {!loading && !error && !selectedRound && (
        <div className="panel">
          <div className="panel-body" style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: 36 }}>
            No circuit rounds found in the {year} archive yet. Try selecting another season above.
          </div>
        </div>
      )}

      {selectedRound && (
        <>
          {/* Circuit Blueprint + 2x3 Topology KPIs */}
          <div className="dash-circuit-grid">
            <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="panel-header">
                <div
                  className="panel-title blueprint-panel-title"
                  title={`${selectedRound.circuit_name} · ${selectedRound.location ? `${selectedRound.location}, ` : ''}${selectedRound.country}`}
                >
                  <Compass size={13} color="var(--text-secondary)" style={{ flexShrink: 0 }} aria-hidden="true" />
                  <span>
                    {selectedRound.circuit_name} · {selectedRound.location ? `${selectedRound.location}, ` : ''}
                    {selectedRound.country}
                  </span>
                </div>
                <div className="blueprint-header-controls">
                  {rounds.length > 1 && (
                    <div className="blueprint-mobile-stepper" aria-label="Step Grand Prix round">
                      <RoundStepper
                        canPrev={canPrev}
                        canNext={canNext}
                        onPrev={() => canPrev && onSelectRound(rounds[currentIndex - 1])}
                        onNext={() => canNext && onSelectRound(rounds[currentIndex + 1])}
                      />
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 28, textAlign: 'center' }}>
                        R{String(selectedRound.round_number).padStart(2, '0')}
                      </span>
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      aria-pressed={showMarkings}
                      className={`btn-markings ${showMarkings ? 'active' : ''}`}
                      onClick={() => setShowMarkings((v) => !v)}
                    >
                      Markings: {showMarkings ? 'On' : 'Off'}
                    </button>
                    {selectedRound.topology.first_gp_year && (
                      <span className="badge mono">First GP {selectedRound.topology.first_gp_year}</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, justifyContent: 'space-between' }}>
                <CircuitBlueprint
                  trackKey={selectedRound.track_key}
                  displayName={selectedRound.display_name}
                  topology={selectedRound.topology}
                  showMarkings={showMarkings}
                />
                <div className="track-info-grid">
                  <div className="panel-elevated track-info-cell">
                    <span className="kpi-label">Race Distance</span>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                      {animRaceDist !== null ? `${animRaceDist.toFixed(2)} km` : '-'}
                    </span>
                  </div>
                  <div className="panel-elevated track-info-cell">
                    <span className="kpi-label">Direction</span>
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
                      {circuitMeta?.direction ?? '-'}
                    </span>
                  </div>
                  <div className="panel-elevated track-info-cell" title="Total track elevation change (max minus min altitude)">
                    <span className="kpi-label">Elev. Δ</span>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                      {animElevation != null ? `${Math.round(animElevation)} m` : '-'}
                    </span>
                  </div>
                  <div className="panel-elevated track-info-cell">
                    <span className="kpi-label">Pit Loss</span>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                      {`~${(circuitMeta?.pitLossSec ?? DEFAULT_PIT_LOSS_SEC).toFixed(1)}s`}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="dash-right-col">
              <div className="panel">
                <div className="panel-header panel-header-inline">
                  <div className="panel-title">
                    <Activity size={13} color="var(--text-secondary)" aria-hidden="true" />
                    Simulation Snapshot
                  </div>
                  <span className="badge mono">{STAGE_LABELS[defaultQuickStage] || defaultQuickStage}</span>
                </div>
                <div className="panel-body" style={{ padding: '10px 12px' }}>
                  {predLoading ? (
                    <div className="sim-snapshot-grid" aria-live="polite" aria-busy="true">
                      {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="skeleton skeleton-card" style={{ height: 56 }} />
                      ))}
                    </div>
                  ) : predError ? (
                    <ErrorBanner
                      message={`Simulation snapshot unavailable: ${predError}`}
                      onRetry={() => setPredRetryNonce((n) => n + 1)}
                    />
                  ) : (
                  <div className="sim-snapshot-grid">
                    <div className="panel-elevated track-info-cell">
                      <span className="kpi-label">Predicted P1</span>
                      <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                        {p1Row ? <DriverName code={p1Row.abbreviation} /> : '-'}
                      </span>
                    </div>
                    <div className="panel-elevated track-info-cell">
                      <span className="kpi-label">Win Prob</span>
                      <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                        {p1WinPct}
                      </span>
                    </div>
                    <div className="panel-elevated track-info-cell">
                      <span className="kpi-label">Model Blend</span>
                      <span
                        className="mono"
                        title={blendLabel}
                        style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                      >
                        {blendLabel}
                      </span>
                    </div>
                    <div
                      className="panel-elevated track-info-cell"
                      title={
                        prediction?.n_simulations_estimated
                          ? 'Draw count not exported in archive JSON; showing default estimate.'
                          : 'Monte Carlo simulation draws'
                      }
                    >
                      <span className="kpi-label">Sim Draws</span>
                      <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                        {animDraws != null
                          ? prediction?.n_simulations_estimated
                            ? `~${Math.round(animDraws).toLocaleString()} est.`
                            : Math.round(animDraws).toLocaleString()
                          : '-'}
                      </span>
                    </div>
                  </div>
                  )}
                </div>
              </div>

              <div className="dash-kpi-grid">
                <div className="kpi">
                  <span className="kpi-label">Circuit Type</span>
                  <span className="kpi-value kpi-value-md ice" >
                    {selectedRound.topology.circuit_type}
                  </span>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Downforce</span>
                      <strong>{selectedRound.topology.downforce_level ?? '-'}</strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Tyre Stress</span>
                      <strong>{selectedRound.topology.tyre_stress ?? '-'}</strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Track Length</span>
                  <span className="kpi-value">
                    {trackLenFormatted}
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 3 }}>km</span>
                  </span>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Laps</span>
                      <strong>{selectedRound.topology.laps ?? '-'}</strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Avg Record Speed</span>
                      <strong>{avgRecordSpeedKmh !== null ? `${avgRecordSpeedKmh} km/h` : '-'}</strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Turns / DRS</span>
                  <span className="kpi-value">
                    {selectedRound.topology.turns ?? '-'}
                    <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>
                      {' / '}
                      {selectedRound.topology.drs_zones ?? '-'}
                    </span>
                  </span>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Overtaking</span>
                      <strong>
                        {selectedRound.topology.overtaking_ease != null
                          ? `${selectedRound.topology.overtaking_ease.toFixed(2)} / 1.0`
                          : '-'}
                      </strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Corner Density</span>
                      <strong>{cornerDensity !== null ? `${cornerDensity} turns/km` : '-'}</strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Full Throttle</span>
                  <span className="kpi-value">
                    {animThrottle != null ? `${Math.round(animThrottle)}` : (selectedRound.topology.full_throttle_pct ?? '-')}%
                  </span>
                  <div className="metric-bar-track" aria-hidden="true">
                    <div
                      className="metric-bar-fill"
                      style={{
                        transform: `scaleX(${Math.max(0, Math.min(1, fullThrottlePct / 100))})`,
                        background: 'var(--ice)',
                      }}
                    />
                  </div>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Aero Mode</span>
                      <strong>{year >= 2026 ? 'Active Aero' : 'Standard'}</strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Readiness Gate</span>
                  <span className="kpi-value kpi-value-sm">
                    <span className={statusBadgeClass(selectedRound.readiness.classification)}>
                      {selectedRound.readiness.classification}
                    </span>
                  </span>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Stage</span>
                      <strong>{STAGE_LABELS[defaultQuickStage] || defaultQuickStage}</strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Grid / Walk-Fwd</span>
                      <strong>
                        {selectedRound.readiness.expected_grid_size} ·{' '}
                        {selectedRound.readiness.can_walk_forward ? 'WF pass' : 'WF off'}
                      </strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Lap Record</span>
                  <span className="kpi-value kpi-value-md">
                    {selectedRound.topology.lap_record?.time ?? '-'}
                  </span>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Holder</span>
                      <strong>
                        {selectedRound.topology.lap_record?.driver
                          ? `${selectedRound.topology.lap_record.driver}${selectedRound.topology.lap_record.year ? ` (${selectedRound.topology.lap_record.year})` : ''}`
                          : 'Pending'}
                      </strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Pace / km</span>
                      <strong>{paceSecPerKm !== null ? `${paceSecPerKm} s/km` : '-'}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Track DNA 4-Axis Radar & Season Calendar Pace Spark Strip */}
          {rounds.length > 0 && (
            <div className="dash-dna-grid">
              <CircuitDnaRadar
                rounds={rounds}
                selectedRound={selectedRound}
                motionEnabled={motionEnabled}
              />
              <SeasonPaceSparkline
                year={year}
                rounds={rounds}
                selectedRound={selectedRound}
                onSelectRound={onSelectRound}
              />
            </div>
          )}

          {/* Readiness Audit Log */}
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <Activity size={13} color="var(--red-text)" aria-hidden="true" />
                Archive Readiness Check
              </div>
              <div className="readiness-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={statusBadgeClass(selectedRound.readiness.is_ready ? 'OK' : 'BLOCKED')}>
                  {selectedRound.readiness.is_ready ? 'READY' : 'Action required'}
                </span>
                <button
                  type="button"
                  className={`btn-markings ${showReadinessLog ? 'active' : ''}`}
                  aria-expanded={showReadinessLog}
                  aria-controls="readiness-audit-log"
                  onClick={() => setShowReadinessLog((v) => !v)}
                >
                  {showReadinessLog ? 'Hide log' : `Readiness log (${selectedRound.readiness.items.length})`}
                </button>
              </div>
            </div>
            {showReadinessLog && (
              <div id="readiness-audit-log" className="pred-detail-collapse">
                <div>
                  {selectedRound.readiness.items.length === 0 ? (
                    <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
                      No status messages.
                    </div>
                  ) : (
                    selectedRound.readiness.items.map((item, idx) => (
                      <div key={idx} className="audit-item">
                        {item.status === 'OK' || item.status === 'VALIDATED' ? (
                          <CheckCircle2 size={14} color="var(--green)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                        ) : item.status === 'WARN' || item.status === 'EXPERIMENTAL' || item.status === 'INFO' ? (
                          <AlertTriangle size={14} color="var(--amber)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                        ) : (
                          <ShieldAlert size={14} color="var(--red-text)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span className={statusBadgeClass(item.status)} style={{ alignSelf: 'flex-start' }}>
                            {item.status}
                          </span>
                          <span style={{ color: 'var(--text-secondary)', lineHeight: 1.4 }}>{item.message}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
