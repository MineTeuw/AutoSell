"use client";

import { useCallback, useEffect, useState } from "react";

/** Simple Retry-After cooldown: start(seconds) blocks actions until the countdown ends. */
export function useCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [until]);

  const start = useCallback((seconds: number) => {
    const current = Date.now();
    setNow(current);
    setUntil(current + Math.max(1, Math.ceil(seconds)) * 1000);
  }, []);

  const clear = useCallback(() => setUntil(0), []);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));

  return { active: remaining > 0, remaining, start, clear };
}
