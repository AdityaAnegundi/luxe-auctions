import { useEffect, useState } from "react";

/**
 * Returns remaining milliseconds against an authoritative server clock offset
 * so countdown timers never drift across client timezones or skewed clocks.
 */
export function useCountdown(endsAtIso: string | null, serverOffsetMs = 0, intervalMs = 250): number {
  const [remainingMs, setRemainingMs] = useState<number>(() => {
    if (!endsAtIso) return 0;
    return Math.max(0, Date.parse(endsAtIso) - (Date.now() + serverOffsetMs));
  });

  useEffect(() => {
    if (!endsAtIso) {
      setRemainingMs(0);
      return;
    }
    const target = Date.parse(endsAtIso);
    const compute = () => setRemainingMs(Math.max(0, target - (Date.now() + serverOffsetMs)));
    compute();
    const timer = window.setInterval(compute, intervalMs);
    return () => window.clearInterval(timer);
  }, [endsAtIso, serverOffsetMs, intervalMs]);

  return remainingMs;
}
