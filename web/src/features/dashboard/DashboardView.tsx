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
import { api } from '../../shared/api/api';
import { DEFAULT_PIT_LOSS_SEC, getCircuitMeta } from './circuitMeta';
import { CircuitBlueprint } from './CircuitBlueprint';
import { CustomSelect } from '../../shared/components/CustomSelect';
import { ErrorBanner } from '../../shared/components/ErrorBanner';
import { RoundStepper } from '../../shared/components/RoundStepper';
import { SeasonSelector } from '../../shared/components/SeasonSelector';
import { formatCompactModel, normalizePct, STAGE_LABELS } from '../../shared/utils/format';
import { useAnimatedNumber } from '../../shared/hooks/useAnimatedNumber';
import { useSpringArray } from '../../shared/hooks/useSpring';
import { useMotionEnabled } from '../../shared/hooks/TabVisibilityContext';
import { useInView } from '../../shared/hooks/useInView';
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
      { key: 'pre_fp1', label: 'PRE-FP1' },
      { key: 'after_fp1', label: 'FP1' },
    ];
  }
  if (s === 'fp2') return [{ key: 'after_fp2', label: 'FP2' }];
  if (s === 'fp3') return [{ key: 'after_fp3', label: 'FP3' }];
  if (s === 'sprint_qualifying' || s === 'sprint_shootout') {
    return [{ key: 'after_sprint_qualifying', label: 'SPRINT Q' }];
  }
  if (s === 'sprint_race' || s === 'sprint') {
    return [{ key: 'after_sprint_race', label: 'SPRINT' }];
  }
  if (s === 'qualifying') return [{ key: 'after_qualifying', label: 'QUALI' }];
  if (s === 'race') {
    return [
      { key: 'before_race', label: 'PRE-RACE' },
      { key: 'post_race', label: 'POST-RACE' },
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
  const [dnaHoverKey, setDnaHoverKey] = useState<string | null>(null);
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
  const { ref: dnaRef, inView: dnaInView } = useInView<SVGSVGElement>({ threshold: 0.15 });
  const { ref: sparkRef, inView: sparkInView } = useInView<HTMLDivElement>({ threshold: 0.15 });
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
  const p1WinPct = animP1Win != null ? `${animP1Win.toFixed(1)}%` : '—';
  const trackLenFormatted = useMemo(() => {
    if (animTrackLen == null) return selectedRound?.topology.track_length_km ?? '—';
    const rawStr = trackLenKm != null ? String(trackLenKm) : '';
    const decMatch = rawStr.split('.')[1];
    const decimals = decMatch ? Math.min(3, decMatch.length) : 2;
    return animTrackLen.toFixed(decimals);
  }, [animTrackLen, trackLenKm, selectedRound?.topology.track_length_km]);

  const dnaStats = useMemo(() => {
    const axes = [
      { key: 'full_throttle_pct' as const, label: 'THROTTLE', unit: '%' },
      { key: 'turns' as const, label: 'TURNS', unit: '' },
      { key: 'drs_zones' as const, label: 'DRS', unit: '' },
      { key: 'track_length_km' as const, label: 'LENGTH', unit: 'km' },
    ];
    return axes.map((ax) => {
      if (!selectedRound || rounds.length === 0) {
        return { ...ax, cur: 0, avg: 0, curN: 0.6, avgN: 0.6 };
      }
      const vals = rounds
        .map((r) => r.topology[ax.key])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      const min = vals.length ? Math.min(...vals) : 0;
      const max = vals.length ? Math.max(...vals) : 1;
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const cur = selectedRound.topology[ax.key] ?? avg;
      const norm = (v: number) => (max > min ? 0.2 + 0.8 * ((v - min) / (max - min)) : 0.6);
      return { ...ax, cur, avg, curN: norm(cur), avgN: norm(avg) };
    });
  }, [selectedRound, rounds]);
  const dnaTargets = useMemo(() => dnaStats.map((s) => s.curN), [dnaStats]);
  const animDnaRadii = useSpringArray(dnaTargets, { stiffness: 140, damping: 20, precision: 0.002, enabled: motionEnabled && dnaInView });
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
        : '—';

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
            <span className="badge badge-amber">SPRINT</span>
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
                      <Calendar size={11} color="var(--ice)" aria-hidden="true" />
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
                  INSPECT PREDICTION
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
                    ? 'IN PROGRESS'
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
                            LIVE
                          </span>
                        ) : isCompleted ? (
                          <span className="badge badge-green pitwall-status-badge">COMPLETED</span>
                        ) : (
                          <span className={`badge pitwall-status-badge ${isNext ? 'badge-ice' : 'badge-amber'}`}>
                            UPCOMING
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
                              {fmt.localHm} LOCAL{fmt.isDayShifted ? ` (${fmt.localDay})` : ''}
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
                              : '—';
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-live="polite" aria-busy="true">
          <div className="skeleton skeleton-card" style={{ height: 96 }} />
          <div className="grid-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-card" />
            ))}
          </div>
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
                  <Compass size={13} color="var(--ice)" style={{ flexShrink: 0 }} aria-hidden="true" />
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
                      <span className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)', minWidth: 28, textAlign: 'center' }}>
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
                      MARKINGS: {showMarkings ? 'ON' : 'OFF'}
                    </button>
                    {selectedRound.topology.first_gp_year && (
                      <span className="badge mono">FIRST GP {selectedRound.topology.first_gp_year}</span>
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
                      {animRaceDist !== null ? `${animRaceDist.toFixed(2)} km` : '—'}
                    </span>
                  </div>
                  <div className="panel-elevated track-info-cell">
                    <span className="kpi-label">Direction</span>
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
                      {circuitMeta?.direction ?? '—'}
                    </span>
                  </div>
                  <div className="panel-elevated track-info-cell" title="Total track elevation change (max minus min altitude)">
                    <span className="kpi-label">Elev. Δ</span>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--ice)' }}>
                      {animElevation != null ? `${Math.round(animElevation)} m` : '—'}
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
                    <Activity size={13} color="var(--ice)" aria-hidden="true" />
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
                        {p1Row ? p1Row.abbreviation : '—'}
                      </span>
                    </div>
                    <div className="panel-elevated track-info-cell">
                      <span className="kpi-label">Win Prob</span>
                      <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--ice)' }}>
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
                          : '—'}
                      </span>
                    </div>
                  </div>
                  )}
                </div>
              </div>

              <div className="dash-kpi-grid">
                <div className="kpi">
                  <span className="kpi-label">Circuit Type</span>
                  <span className="kpi-value kpi-value-md ice" style={{ textTransform: 'uppercase' }}>
                    {selectedRound.topology.circuit_type}
                  </span>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Downforce</span>
                      <strong>{selectedRound.topology.downforce_level ?? '—'}</strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Tyre Stress</span>
                      <strong>{selectedRound.topology.tyre_stress ?? '—'}</strong>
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
                      <strong>{selectedRound.topology.laps ?? '—'}</strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Avg Record Speed</span>
                      <strong>{avgRecordSpeedKmh !== null ? `${avgRecordSpeedKmh} km/h` : '—'}</strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Turns / DRS</span>
                  <span className="kpi-value">
                    {selectedRound.topology.turns ?? '—'}
                    <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>
                      {' / '}
                      {selectedRound.topology.drs_zones ?? '—'}
                    </span>
                  </span>
                  <div className="kpi-footer">
                    <div className="kpi-meta-row">
                      <span>Overtaking</span>
                      <strong>
                        {selectedRound.topology.overtaking_ease != null
                          ? `${selectedRound.topology.overtaking_ease.toFixed(2)} / 1.0`
                          : '—'}
                      </strong>
                    </div>
                    <div className="kpi-meta-row">
                      <span>Corner Density</span>
                      <strong>{cornerDensity !== null ? `${cornerDensity} turns/km` : '—'}</strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Full Throttle</span>
                  <span className="kpi-value">
                    {animThrottle != null ? `${Math.round(animThrottle)}` : (selectedRound.topology.full_throttle_pct ?? '—')}%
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
                      <span>Grid / Leakage</span>
                      <strong>
                        {selectedRound.readiness.expected_grid_size} ·{' '}
                        {selectedRound.readiness.can_walk_forward ? 'WF PASS' : 'WF OFF'}
                      </strong>
                    </div>
                  </div>
                </div>
                <div className="kpi">
                  <span className="kpi-label">Lap Record</span>
                  <span className="kpi-value kpi-value-md ice">
                    {selectedRound.topology.lap_record?.time ?? '—'}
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
                      <strong>{paceSecPerKm !== null ? `${paceSecPerKm} s/km` : '—'}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Track DNA 4-Axis Radar & Season Calendar Pace Spark Strip */}
          {rounds.length > 0 && (
            <div className="dash-dna-grid">
              <div className="panel">
                <div className="panel-header">
                  <div className="panel-title">
                    <Compass size={13} color="var(--ice)" aria-hidden="true" />
                    Track DNA Telemetry Profile
                  </div>
                  <div className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 10, color: 'var(--text-muted)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <i style={{ width: 8, height: 2, background: 'var(--ice)', display: 'inline-block' }} /> {selectedRound.track_key.toUpperCase()}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <i style={{ width: 8, height: 0, borderTop: '1.5px dashed var(--amber)', display: 'inline-block' }} /> AVG
                    </span>
                  </div>
                </div>
                <div className="panel-body chart-tooltip-host" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '10px 14px' }}>
                  {(() => {
                    const stats = dnaStats;
                    const W = 330;
                    const H = 172;
                    const cx = W / 2;
                    const cy = H / 2;
                    const R = 50;
                    const dirs = [
                      [0, -1],
                      [1, 0],
                      [0, 1],
                      [-1, 0],
                    ] as const;
                    const pt = (idx: number, ratio: number) =>
                      `${(cx + dirs[idx][0] * R * ratio).toFixed(1)},${(cy + dirs[idx][1] * R * ratio).toFixed(1)}`;
                    const curPoly = stats.map((_, i) => pt(i, animDnaRadii[i] ?? stats[i].curN)).join(' ');
                    const avgPoly = stats.map((_, i) => pt(i, stats[i].avgN)).join(' ');
                    const hoveredAxis = dnaHoverKey ? stats.find((st) => st.key === dnaHoverKey) ?? null : null;

                    return (
                      <>
                        {hoveredAxis && (
                          <div className="chart-tooltip mono" role="tooltip" style={{ right: 10, top: 8 }}>
                            <span>{hoveredAxis.label}</span>
                            <span className="chart-tooltip-sub">
                              {selectedRound.track_key.toUpperCase()} {hoveredAxis.cur}{hoveredAxis.unit} · AVG {hoveredAxis.avg.toFixed(1)}{hoveredAxis.unit}
                            </span>
                          </div>
                        )}
                        <svg
                          ref={dnaRef}
                          viewBox={`0 0 ${W} ${H}`}
                          style={{ width: '100%', maxWidth: 330, height: 'auto', display: 'block' }}
                          role="img"
                          aria-label={`4-axis track telemetry radar for ${selectedRound.display_name}`}
                          onMouseLeave={() => setDnaHoverKey(null)}
                        >
                          {[0.4, 0.7, 1].map((r) => (
                            <polygon
                              key={r}
                              points={dirs.map((_, i) => pt(i, r)).join(' ')}
                              fill="none"
                              stroke="var(--svg-grid)"
                              strokeWidth="1"
                            />
                          ))}
                          {dirs.map((d, i) => (
                            <line
                              key={i}
                              x1={cx}
                              y1={cy}
                              x2={cx + d[0] * R}
                              y2={cy + d[1] * R}
                              stroke={dnaHoverKey === stats[i].key ? 'var(--ice)' : 'var(--border)'}
                              strokeWidth={dnaHoverKey === stats[i].key ? '1.5' : '1'}
                            />
                          ))}
                          <polygon className="dna-radar-poly" points={avgPoly} fill="none" stroke="var(--amber)" strokeWidth="1.5" strokeDasharray="3 3" />
                          <polygon className="dna-radar-poly" points={curPoly} fill="var(--ice-dim)" stroke="var(--ice)" strokeWidth="2" />
                          {stats.map((st, i) => {
                            const lx = cx + dirs[i][0] * (R + 22);
                            const ly = cy + dirs[i][1] * (R + 14);
                            const rVal = animDnaRadii[i] ?? st.curN;
                            const px = cx + dirs[i][0] * R * rVal;
                            const py = cy + dirs[i][1] * R * rVal;
                            const anchor = dirs[i][0] > 0 ? 'start' : dirs[i][0] < 0 ? 'end' : 'middle';
                            const isHot = dnaHoverKey === st.key;
                            return (
                              <g
                                key={st.key}
                                className="dna-axis-hit svg-focus-target"
                                role="button"
                                tabIndex={0}
                                aria-label={`${st.label}: ${st.cur}${st.unit}, season average ${st.avg.toFixed(1)}${st.unit}`}
                                onMouseEnter={() => setDnaHoverKey(st.key)}
                                onFocus={() => setDnaHoverKey(st.key)}
                                onBlur={() => setDnaHoverKey(null)}
                              >
                                <circle cx={px} cy={py} r="10" fill="transparent" />
                                <circle
                                  cx={px}
                                  cy={py}
                                  r={isHot ? '4.5' : '2.8'}
                                  fill="var(--ice)"
                                  stroke="var(--bg)"
                                  strokeWidth="1"
                                />
                                <text
                                  x={lx}
                                  y={ly + (dirs[i][1] > 0 ? 4 : dirs[i][1] < 0 ? -2 : 3)}
                                  textAnchor={anchor}
                                  fill={isHot ? 'var(--ice)' : 'var(--svg-axis)'}
                                  fontFamily="var(--font-mono)"
                                  fontSize="10"
                                  fontWeight={isHot ? '700' : '400'}
                                  style={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {st.label} {st.cur}{st.unit}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </>
                    );
                  })()}
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <div className="panel-title">
                    <Activity size={13} color="var(--amber)" aria-hidden="true" />
                    Season Pace &amp; Overtaking Map ({rounds.length} Rounds)
                  </div>
                  <span className="badge mono">Bar = Throttle% · Dot = Overtake</span>
                </div>
                <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
                  <div ref={sparkRef} className="dash-spark-strip" role="group" aria-label="Season calendar full throttle and overtaking profile">
                    {rounds.map((r, rIdx) => {
                      const hasThr = r.topology.full_throttle_pct != null;
                      const hasOvt = r.topology.overtaking_ease != null;
                      const thr = r.topology.full_throttle_pct ?? 60;
                      const ovt = r.topology.overtaking_ease ?? 0.5;
                      const isActive = r.track_key === selectedRound.track_key;
                      return (
                        <button
                          key={r.track_key}
                          type="button"
                          className={`dash-spark-col ${isActive ? 'active' : ''}`}
                          aria-pressed={isActive}
                          title={`R${String(r.round_number).padStart(2, '0')} ${r.display_name}: ${hasThr ? `${thr}%` : `~${thr}% (est.)`} Full Throttle · Overtake ${hasOvt ? ovt.toFixed(2) : `~${ovt.toFixed(2)} (est.)`}`}
                          onClick={() => onSelectRound(r)}
                        >
                          <span
                            className="dash-spark-dot"
                            style={{
                              background: ovt >= 0.65 ? 'var(--ice)' : ovt <= 0.35 ? 'var(--red)' : 'var(--amber)',
                              opacity: isActive ? 1 : 0.75,
                            }}
                          />
                          <div className="dash-spark-track">
                            <div
                              key={`${year}-${r.track_key}`}
                              className={`dash-spark-bar${sparkInView ? ' spark-bar-rise' : ''}`}
                              style={{
                                height: `${Math.max(18, Math.min(100, thr))}%`,
                                background: isActive ? 'var(--ice)' : 'var(--surface-3)',
                                animationDelay: `${Math.min(rIdx, 12) * 45}ms`,
                              }}
                            />
                          </div>
                          <span className="dash-spark-lbl mono">
                            {String(r.round_number).padStart(2, '0')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 10, color: 'var(--text-muted)' }}>
                    <span>Active: <strong style={{ color: 'var(--ice)' }}>R{String(selectedRound.round_number).padStart(2, '0')} {selectedRound.track_key.toUpperCase()}</strong></span>
                    <span>Click any round bar to switch circuit</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Readiness Audit Log */}
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <Activity size={13} color="var(--red-text)" aria-hidden="true" />
                Readiness &amp; Leakage Audit
              </div>
              <div className="readiness-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={statusBadgeClass(selectedRound.readiness.is_ready ? 'OK' : 'BLOCKED')}>
                  {selectedRound.readiness.is_ready ? 'READY' : 'ACTION REQUIRED'}
                </span>
                <button
                  type="button"
                  className={`btn-markings ${showReadinessLog ? 'active' : ''}`}
                  aria-expanded={showReadinessLog}
                  aria-controls="readiness-audit-log"
                  onClick={() => setShowReadinessLog((v) => !v)}
                >
                  {showReadinessLog ? 'HIDE LOG' : `READINESS LOG (${selectedRound.readiness.items.length})`}
                </button>
              </div>
            </div>
            {showReadinessLog && (
              <div id="readiness-audit-log" className="pred-detail-collapse">
                <div>
                  {selectedRound.readiness.items.length === 0 ? (
                    <div className="panel-body" style={{ color: 'var(--text-muted)' }}>
                      No audit messages returned.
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
