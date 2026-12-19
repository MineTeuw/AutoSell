"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError, apiFetch } from "@/lib/client";
import { AUTOBUY_STATUS_POLL_MS } from "@/lib/constants";
import type { AutoBuyStatus } from "@/lib/types";

export interface AutoBuyStatusError {
  code: string;
  message: string;
  retryAfter: number | null;
}

export interface AutoBuyStatusApi {
  /** Last successful status (kept for context only; never trust it while `error` is set). */
  status: AutoBuyStatus | null;
  error: AutoBuyStatusError | null;
  initialLoading: boolean;
  refreshing: boolean;
  lastUpdated: number | null;
  refresh: (options?: { manual?: boolean }) => Promise<void>;
}

/**
 * Polls our same-origin /api/autobuy/status proxy (never AutoBuy directly).
 * Pauses/backs off on errors and respects Retry-After from 429 responses.
 */
export function useAutoBuyStatus(): AutoBuyStatusApi {
  const [status, setStatus] = useState<AutoBuyStatus | null>(null);
  const [error, setError] = useState<AutoBuyStatusError | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [pollPlan, setPollPlan] = useState<{ delayMs: number; nonce: number } | null>(null);

  const mountedRef = useRef(true);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const failuresRef = useRef(0);
  const lastAttemptRef = useRef<number | null>(null);

  const refresh = useCallback((options: { manual?: boolean } = {}): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current;
    if (options.manual) setRefreshing(true);
    lastAttemptRef.current = Date.now();

    const run = (async () => {
      try {
        const data = await apiFetch<AutoBuyStatus>("/api/autobuy/status", { timeoutMs: 15_000 });
        if (!mountedRef.current) return;
        if (!data || data.ok !== true) {
          throw new ApiClientError(502, "bad_response", "Quick Buy returned an unreadable status.");
        }
        failuresRef.current = 0;
        setStatus(data);
        setError(null);
        setLastUpdated(Date.now());
        setPollPlan((previous) => ({ delayMs: AUTOBUY_STATUS_POLL_MS, nonce: (previous?.nonce ?? 0) + 1 }));
      } catch (caught) {
        if (!mountedRef.current) return;
        const apiError = caught instanceof ApiClientError ? caught : null;
        const retryAfter = apiError?.retryAfter ?? null;
        const message = caught instanceof Error ? caught.message : "Could not load the live Quick Buy status.";
        failuresRef.current += 1;
        setError({ code: apiError?.code ?? "network_error", message, retryAfter });
        const delayMs =
          retryAfter !== null
            ? Math.max(1_000, retryAfter * 1000)
            : Math.min(15_000, 2_500 * failuresRef.current);
        setPollPlan((previous) => ({ delayMs, nonce: (previous?.nonce ?? 0) + 1 }));
      } finally {
        if (mountedRef.current) {
          setInitialLoading(false);
          setRefreshing(false);
        }
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();

    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const last = lastAttemptRef.current;
      if (last === null || Date.now() - last > 10_000) void refresh();
    };
    const onOnline = () => {
      void refresh();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [refresh]);

  useEffect(() => {
    if (!pollPlan) return;
    const timer = window.setTimeout(() => {
      if (mountedRef.current) void refresh();
    }, Math.max(1_000, pollPlan.delayMs));
    return () => window.clearTimeout(timer);
  }, [pollPlan, refresh]);

  return { status, error, initialLoading, refreshing, lastUpdated, refresh };
}
