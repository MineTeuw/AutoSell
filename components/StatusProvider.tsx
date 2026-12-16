"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiClientError, apiFetch } from "@/lib/client";
import type { PublicStatus } from "@/lib/types";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline";

export interface StatusRefreshResult {
  status: PublicStatus | null;
  error: string | null;
  retryAfter: number | null;
}

interface StatusContextValue {
  status: PublicStatus | null;
  connection: ConnectionState;
  error: string | null;
  lastUpdated: number | null;
  refreshStatus: (options?: { fresh?: boolean }) => Promise<StatusRefreshResult>;
}

const StatusContext = createContext<StatusContextValue>({
  status: null,
  connection: "connecting",
  error: null,
  lastUpdated: null,
  refreshStatus: async () => ({ status: null, error: "Status is not ready yet.", retryAfter: null }),
});

export function useStatus(): StatusContextValue {
  return useContext(StatusContext);
}

const POLL_MS = 15_000;

/**
 * Single source of live AutoSell status for the whole page.
 * Polls our server route (never the upstream API directly), backs off on failures,
 * respects 429 Retry-After, and refreshes when the tab becomes visible again.
 */
export function StatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  // Each completed refresh bumps the polling nonce so the next poll is rescheduled
  // with the delay returned by that refresh (15s when live, backoff/Retry-After on errors).
  const [pollPlan, setPollPlan] = useState<{ delayMs: number; nonce: number }>({ delayMs: POLL_MS, nonce: 0 });

  const statusRef = useRef<PublicStatus | null>(null);
  const lastUpdatedRef = useRef<number | null>(null);
  const failuresRef = useRef(0);
  const inFlightRef = useRef<Promise<StatusRefreshResult> | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(async (options: { fresh?: boolean } = {}): Promise<StatusRefreshResult> => {
    if (inFlightRef.current) return inFlightRef.current;

    const task = (async (): Promise<StatusRefreshResult> => {
      try {
        const data = await apiFetch<PublicStatus>(`/api/status${options.fresh ? "?fresh=1" : ""}`, {
          timeoutMs: 15_000,
        });
        failuresRef.current = 0;
        statusRef.current = data;
        lastUpdatedRef.current = Date.now();
        if (mountedRef.current) {
          setStatus(data);
          setLastUpdated(lastUpdatedRef.current);
          setConnection("live");
          setError(null);
          setPollPlan((previous) => ({ delayMs: POLL_MS, nonce: previous.nonce + 1 }));
        }
        return { status: data, error: null, retryAfter: null };
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "Could not reach AutoSell.";
        const retryAfter =
          caught instanceof ApiClientError && caught.retryAfter !== null ? Math.max(1, caught.retryAfter) : null;
        failuresRef.current += 1;
        const nextConnection: ConnectionState = failuresRef.current >= 2 ? "offline" : "reconnecting";
        const delayMs = retryAfter !== null ? retryAfter * 1000 : Math.min(15_000, 2_500 * failuresRef.current);
        if (mountedRef.current) {
          setConnection(nextConnection);
          setError(message);
          setPollPlan((previous) => ({ delayMs, nonce: previous.nonce + 1 }));
        }
        return { status: statusRef.current, error: message, retryAfter };
      } finally {
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = task;
    return task;
  }, []);

  // Initial load + refresh when the tab returns or the browser reconnects.
  useEffect(() => {
    mountedRef.current = true;
    void refresh();

    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      const last = lastUpdatedRef.current;
      if (last === null || Date.now() - last > 10_000) {
        void refresh();
      }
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

  // Schedule the next poll after each completed refresh.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (mountedRef.current) void refresh();
    }, Math.max(500, pollPlan.delayMs));
    return () => window.clearTimeout(timer);
  }, [pollPlan, refresh]);

  const value = useMemo<StatusContextValue>(
    () => ({ status, connection, error, lastUpdated, refreshStatus: refresh }),
    [status, connection, error, lastUpdated, refresh],
  );

  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}
