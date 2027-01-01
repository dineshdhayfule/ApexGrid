import { useCallback, useEffect, useRef, useState } from 'react';

export type CsvFeedbackState = 'idle' | 'copied' | 'downloaded' | 'error';
export type PngFeedbackState = 'idle' | 'copied' | 'error';

/**
 * Shared CSV/PNG export feedback state with automatic reset timers and unmount cleanup.
 */
export function useExportFeedback(resetMs = 2000) {
  const [csvFeedback, setCsvFeedback] = useState<CsvFeedbackState>('idle');
  const [pngFeedback, setPngFeedback] = useState<PngFeedbackState>('idle');
  const csvTimerRef = useRef<number | null>(null);
  const pngTimerRef = useRef<number | null>(null);

  const flashCsvFeedback = useCallback(
    (state: Exclude<CsvFeedbackState, 'idle'>) => {
      setCsvFeedback(state);
      if (csvTimerRef.current !== null) window.clearTimeout(csvTimerRef.current);
      csvTimerRef.current = window.setTimeout(() => setCsvFeedback('idle'), resetMs);
    },
    [resetMs],
  );

  const flashPngFeedback = useCallback(
    (state: Exclude<PngFeedbackState, 'idle'>) => {
      setPngFeedback(state);
      if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
      pngTimerRef.current = window.setTimeout(() => setPngFeedback('idle'), resetMs);
    },
    [resetMs],
  );

  useEffect(() => {
    return () => {
      if (csvTimerRef.current !== null) window.clearTimeout(csvTimerRef.current);
      if (pngTimerRef.current !== null) window.clearTimeout(pngTimerRef.current);
    };
  }, []);

  return {
    csvFeedback,
    setCsvFeedback,
    flashCsvFeedback,
    pngFeedback,
    setPngFeedback,
    flashPngFeedback,
    csvTimerRef,
    pngTimerRef,
  };
}
