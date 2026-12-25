import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Décompte court avant d'autoriser une nouvelle tentative IA après un échec.
 * Désactive les actions pendant le délai et expose les secondes restantes.
 */
export function useRetryCooldown(durationMs = 10_000) {
  const [remainingMs, setRemainingMs] = useState(0);
  const deadlineRef = useRef(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimer = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const clear = useCallback(() => {
    stopTimer();
    deadlineRef.current = 0;
    setRemainingMs(0);
  }, [stopTimer]);

  const start = useCallback(
    (ms: number = durationMs) => {
      stopTimer();
      const safeMs = Math.max(0, Math.round(ms));
      if (safeMs <= 0) {
        deadlineRef.current = 0;
        setRemainingMs(0);
        return;
      }
      deadlineRef.current = Date.now() + safeMs;
      setRemainingMs(safeMs);
      intervalRef.current = setInterval(() => {
        const left = deadlineRef.current - Date.now();
        if (left <= 0) {
          stopTimer();
          deadlineRef.current = 0;
          setRemainingMs(0);
        } else {
          setRemainingMs(left);
        }
      }, 200);
    },
    [durationMs, stopTimer],
  );

  useEffect(() => {
    return () => stopTimer();
  }, [stopTimer]);

  return useMemo(
    () => ({
      active: remainingMs > 0,
      remainingSeconds: Math.ceil(remainingMs / 1000),
      start,
      clear,
    }),
    [remainingMs, start, clear],
  );
}
