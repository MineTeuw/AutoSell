"use client";

import { useEffect, useState } from "react";

/**
 * Returns a clock that re-renders periodically. Pass `active=false` to pause ticking.
 * The initial value is 0 so server and client markup match; callers fall back to a
 * deterministic timestamp (e.g. the order's createdAt) until the first tick arrives.
 */
export function useNow(intervalMs = 1000, active = true): number {
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!active) return;
    // Tick asynchronously after mount so the effect only updates state from timer callbacks.
    const initial = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [intervalMs, active]);

  return now;
}
