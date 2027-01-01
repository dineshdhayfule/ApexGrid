import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../shared/api/mappers';
import { STAGE_LABELS, isPredictionStage, resolveStartingGrid } from '../../shared/utils/format';
import { DEFAULT_STANDARD_STAGES } from './predictionHelpers';
import type {
  PredictionResultPayload,
  PredictionStage,
  RoundSummary,
} from '../../shared/api/types';

interface UsePredictionDataOptions {
  year: number;
  selectedRound: RoundSummary | null;
  initialStage?: PredictionStage;
  showStageDelta: boolean;
  motionEnabled: boolean;
  onStageChange?: (stage: PredictionStage) => void;
  onRoundSwitch?: () => void;
}

export function usePredictionData({
  year,
  selectedRound,
  initialStage,
  showStageDelta,
  motionEnabled,
  onStageChange,
  onRoundSwitch,
}: UsePredictionDataOptions) {
  const [stage, setStage] = useState<PredictionStage>(initialStage || 'post_race');
  const [result, setResult] = useState<PredictionResultPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [prevStageRows, setPrevStageRows] = useState<Map<string, number>>(new Map());
  const [prevStageError, setPrevStageError] = useState<string | null>(null);
  const [changedDeltas, setChangedDeltas] = useState<Set<string>>(() => new Set());
  const [changedStageRows, setChangedStageRows] = useState<Set<string>>(() => new Set());

  const hasMountedRowsRef = useRef(false);
  const prevInitialStageRef = useRef<PredictionStage | undefined>(initialStage);
  const prevRoundKeyRef = useRef<string | null>(null);
  const prevDeltasRef = useRef<Map<string, number | null>>(new Map());
  const prevPredPosRef = useRef<Map<string, number | null>>(new Map());
  const deltaTimerRef = useRef<number | null>(null);
  const onRoundSwitchRef = useRef(onRoundSwitch);
  onRoundSwitchRef.current = onRoundSwitch;

  useEffect(() => {
    return () => {
      if (deltaTimerRef.current !== null) window.clearTimeout(deltaTimerRef.current);
    };
  }, []);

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
    return keys.filter(isPredictionStage).map((k) => ({
      key: k,
      label: STAGE_LABELS[k] || k,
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
      onRoundSwitchRef.current?.();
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
      prevPredPosRef.current = new Map();
      setChangedDeltas(new Set());
      setChangedStageRows(new Set());
    }
    setLoading(true);
    setError(null);
    setResult((prev) => (prev && prev.year !== year ? null : prev));
    api
      .prediction(year, selectedRound.track_key, effectiveStage, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const nextDeltas = new Map<string, number | null>();
        const nextPredPos = new Map<string, number | null>();
        const changed = new Set<string>();
        const stageChanged = new Set<string>();
        res?.rows.forEach((r) => {
          const gridVal = resolveStartingGrid(r);
          const predPos = r.predicted_position;
          const d = gridVal != null && predPos != null ? gridVal - predPos : null;
          nextDeltas.set(r.abbreviation, d);
          nextPredPos.set(r.abbreviation, predPos ?? null);
          if (
            isSameRound &&
            prevDeltasRef.current.size > 0 &&
            prevDeltasRef.current.has(r.abbreviation) &&
            prevDeltasRef.current.get(r.abbreviation) !== d
          ) {
            changed.add(r.abbreviation);
          }
          if (
            isSameRound &&
            motionEnabled &&
            prevPredPosRef.current.size > 0 &&
            prevPredPosRef.current.has(r.abbreviation) &&
            prevPredPosRef.current.get(r.abbreviation) !== (predPos ?? null)
          ) {
            stageChanged.add(r.abbreviation);
          }
        });
        prevDeltasRef.current = nextDeltas;
        prevPredPosRef.current = nextPredPos;
        setChangedDeltas(changed);
        setChangedStageRows(stageChanged);
        if (changed.size > 0 || stageChanged.size > 0) {
          if (deltaTimerRef.current !== null) window.clearTimeout(deltaTimerRef.current);
          deltaTimerRef.current = window.setTimeout(() => {
            setChangedDeltas(new Set());
            setChangedStageRows(new Set());
            deltaTimerRef.current = null;
          }, 700);
        }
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
  }, [year, selectedRound, effectiveStage, retryNonce, motionEnabled]);

  useEffect(() => {
    if (result && !hasMountedRowsRef.current) {
      hasMountedRowsRef.current = true;
    }
  }, [result]);

  useEffect(() => {
    if (!showStageDelta || !selectedRound || !previousStageKey) {
      setPrevStageRows(new Map());
      setPrevStageError(null);
      return;
    }
    const controller = new AbortController();
    setPrevStageError(null);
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
      .catch((err) => {
        if (!controller.signal.aborted && !(err instanceof DOMException && err.name === 'AbortError')) {
          setPrevStageRows(new Map());
          setPrevStageError(
            err instanceof Error && err.message
              ? `Prior stage snapshot unavailable (${err.message}).`
              : 'Prior stage snapshot unavailable for delta comparison.',
          );
        }
      });
    return () => controller.abort();
  }, [showStageDelta, selectedRound, previousStageKey, year]);

  return {
    stage,
    setStage,
    availableStages,
    effectiveStage,
    previousStageKey,
    result,
    loading,
    error,
    retry: () => setRetryNonce((n) => n + 1),
    prevStageRows,
    prevStageError,
    changedDeltas,
    changedStageRows,
    hasMountedRows: hasMountedRowsRef.current,
  };
}
