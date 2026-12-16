"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError, apiFetch } from "@/lib/client";
import { isTerminalSaleStatus } from "@/lib/autosell";
import {
  NON_TERMINAL_POLL_WINDOW_MS,
  POLL_INTERVAL_MS,
  TRACKED_ORDER_MAX_AGE_MS,
  TRACKED_ORDER_STORAGE_KEY,
  UNMATCHED_POLL_WINDOW_MS,
} from "@/lib/constants";
import type { Coin, PublicSale, SalesResponse, TrackedOrder } from "@/lib/types";

const MAX_STORED_ORDERS = 10;
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Defensive parse of localStorage so corrupted/old data can never crash the page. */
function parseStoredOrder(value: unknown): TrackedOrder | null {
  if (!isRecord(value)) return null;
  const coin = value.coin === "LTC" || value.coin === "SOL" ? (value.coin as Coin) : null;
  const amountRaw = Number(value.amountRaw);
  const createdAt = typeof value.createdAt === "string" ? value.createdAt : "";
  const createdAtMs = Date.parse(createdAt);
  if (
    typeof value.id !== "string" ||
    !value.id ||
    typeof value.ign !== "string" ||
    !value.ign ||
    !coin ||
    !Number.isFinite(amountRaw) ||
    amountRaw <= 0 ||
    !Number.isFinite(createdAtMs)
  ) {
    return null;
  }
  if (Date.now() - createdAtMs > TRACKED_ORDER_MAX_AGE_MS) return null;

  const sale = isRecord(value.sale) && typeof value.sale.id === "number" ? (value.sale as unknown as PublicSale) : null;
  const saleId = Number.isFinite(Number(value.saleId)) && Number(value.saleId) > 0 ? Number(value.saleId) : sale?.id ?? null;
  const planRaw = isRecord(value.plan) ? value.plan : null;
  const planParts = planRaw && Array.isArray(planRaw.parts) ? planRaw.parts.map(Number).filter((n) => Number.isFinite(n) && n > 0) : null;
  const plan =
    planRaw && planParts && planParts.length > 0 && typeof planRaw.groupId === "string"
      ? {
          groupId: planRaw.groupId,
          totalRaw: Number(planRaw.totalRaw) || planParts.reduce((sum, n) => sum + n, 0),
          parts: planParts,
          index: Math.max(0, Math.min(planParts.length - 1, Number(planRaw.index) || 0)),
        }
      : null;

  const baseline = Number.isFinite(Number(value.baselineLastSaleId)) ? Math.max(0, Number(value.baselineLastSaleId)) : 0;
  const cursor = Number.isFinite(Number(value.cursor)) ? Math.max(0, Number(value.cursor)) : baseline;
  const lastPolledAt = Number.isFinite(Number(value.lastPolledAt)) ? Number(value.lastPolledAt) : null;

  return {
    id: String(value.id),
    createdAt,
    ign: String(value.ign),
    coin,
    amountRaw: Math.trunc(amountRaw),
    payoutAddress: typeof value.payoutAddress === "string" ? value.payoutAddress : "",
    payTo: typeof value.payTo === "string" ? value.payTo : "",
    command: typeof value.command === "string" ? value.command : "",
    rawCommand: typeof value.rawCommand === "string" ? value.rawCommand : "",
    validForSec: Math.max(60, Number(value.validForSec) || 600),
    expiresAt: Number.isFinite(Number(value.expiresAt)) ? Number(value.expiresAt) : createdAtMs + 600_000,
    baselineLastSaleId: baseline,
    cursor,
    saleId,
    sale,
    plan,
    lastPolledAt,
    pollError: typeof value.pollError === "string" ? value.pollError : null,
  };
}

function loadStoredOrders(storageKey: string): TrackedOrder[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(parseStoredOrder)
      .filter((order): order is TrackedOrder => order !== null)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, MAX_STORED_ORDERS);
  } catch {
    return [];
  }
}

function createdAtMs(order: TrackedOrder): number {
  return Date.parse(order.createdAt) || 0;
}

export function isOrderAutoActive(order: TrackedOrder, now: number): boolean {
  const age = now - createdAtMs(order);
  if (!order.saleId) return age < UNMATCHED_POLL_WINDOW_MS;
  if (isTerminalSaleStatus(order.sale?.status)) return false;
  return age < NON_TERMINAL_POLL_WINDOW_MS;
}

export function isOrderFinished(order: TrackedOrder): boolean {
  return isTerminalSaleStatus(order.sale?.status);
}

function matchesOrder(order: TrackedOrder, sale: PublicSale): boolean {
  if (sale.ign.toLowerCase() !== order.ign.toLowerCase()) return false;
  if (sale.coin.toUpperCase() !== order.coin) return false;
  if (sale.amountRaw !== order.amountRaw) return false;
  if (sale.createdAt) {
    const saleTime = Date.parse(sale.createdAt);
    if (Number.isFinite(saleTime) && saleTime < createdAtMs(order) - CLOCK_SKEW_TOLERANCE_MS) return false;
  }
  return true;
}

export interface TrackedOrdersApi {
  orders: TrackedOrder[];
  loaded: boolean;
  addOrder: (order: TrackedOrder) => void;
  removeOrder: (id: string) => void;
  refreshOrder: (id: string) => Promise<void>;
  refreshing: Record<string, boolean>;
}

/**
 * Persists tracked orders in this browser's localStorage, scoped per account, and
 * automatically follows each sale: polls `GET /api/sales?since=…&ign=…` while waiting for
 * a payment, then polls `GET /api/sales/{id}` until AutoSell reports a final state.
 * Nothing is simulated — every update comes from the real API.
 */
export function useTrackedOrders(scope?: string | null): TrackedOrdersApi {
  const [orders, setOrders] = useState<TrackedOrder[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState<Record<string, boolean>>({});
  // Orders are stored per account so two accounts sharing a browser never see each other's orders.
  const storageKey = scope ? `${TRACKED_ORDER_STORAGE_KEY}.${scope}` : TRACKED_ORDER_STORAGE_KEY;

  const ordersRef = useRef<TrackedOrder[]>([]);
  const inFlightRef = useRef<Set<string>>(new Set());
  const pollingLoopRef = useRef(false);
  const loadedRef = useRef(false);

  const commit = useCallback((updater: (previous: TrackedOrder[]) => TrackedOrder[]) => {
    setOrders((previous) => {
      const next = updater(previous).slice(0, MAX_STORED_ORDERS);
      ordersRef.current = next;
      return next;
    });
  }, []);

  // Load once on mount (localStorage is not available during SSR).
  useEffect(() => {
    const stored = loadStoredOrders(storageKey);
    ordersRef.current = stored;
    loadedRef.current = true;
    setOrders(stored);
    setLoaded(true);
  }, [storageKey]);

  // Persist changes.
  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(orders.slice(0, MAX_STORED_ORDERS)));
    } catch {
      // Storage can be full or blocked (private mode). Tracking still works for this tab.
    }
  }, [orders, loaded, storageKey]);

  const addOrder = useCallback(
    (order: TrackedOrder) => {
      commit((previous) => [order, ...previous.filter((item) => item.id !== order.id)]);
    },
    [commit],
  );

  const removeOrder = useCallback(
    (id: string) => {
      commit((previous) => previous.filter((item) => item.id !== id));
    },
    [commit],
  );

  const patchOrder = useCallback(
    (id: string, patch: Partial<TrackedOrder>) => {
      commit((previous) => previous.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    },
    [commit],
  );

  const pollOrder = useCallback(
    async (order: TrackedOrder): Promise<void> => {
      if (!order.id || inFlightRef.current.has(order.id)) return;
      inFlightRef.current.add(order.id);
      const polledAt = Date.now();

      try {
        if (!order.saleId) {
          const since = order.cursor || order.baselineLastSaleId || 0;
          const response = await apiFetch<SalesResponse>(
            `/api/sales?ign=${encodeURIComponent(order.ign)}&coin=${order.coin}&since=${since}`,
            { timeoutMs: 15_000 },
          );
          const latestId = Math.max(
            since,
            Number(response.latestId) || 0,
            ...response.sales.map((sale) => sale.id),
          );
          const match = response.sales
            .filter((sale) => matchesOrder(order, sale))
            .sort((a, b) => a.id - b.id)[0];
          if (match) {
            patchOrder(order.id, {
              cursor: latestId,
              saleId: match.id,
              sale: match,
              lastPolledAt: polledAt,
              pollError: null,
            });
          } else {
            patchOrder(order.id, {
              cursor: latestId,
              lastPolledAt: polledAt,
              pollError: null,
            });
          }
        } else {
          const response = await apiFetch<{ ok: true; sale: PublicSale }>(`/api/sales/${order.saleId}`, {
            timeoutMs: 15_000,
          });
          patchOrder(order.id, {
            sale: response.sale,
            lastPolledAt: polledAt,
            pollError: null,
          });
        }
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "Could not refresh this order.";
        const retryAfter =
          caught instanceof ApiClientError && caught.retryAfter !== null ? Math.max(1, caught.retryAfter) : null;
        patchOrder(order.id, {
          lastPolledAt: retryAfter ? polledAt + retryAfter * 1000 : polledAt,
          pollError: message,
        });
      } finally {
        inFlightRef.current.delete(order.id);
      }
    },
    [patchOrder],
  );

  const pollOrderRef = useRef(pollOrder);
  useEffect(() => {
    pollOrderRef.current = pollOrder;
  }, [pollOrder]);

  // Auto polling loop. Runs an immediate pass after loading so restored orders update quickly.
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;

    const tick = async () => {
      if (cancelled || pollingLoopRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      const due = ordersRef.current.filter(
        (order) =>
          !inFlightRef.current.has(order.id) &&
          isOrderAutoActive(order, now) &&
          (!order.lastPolledAt || now - order.lastPolledAt >= POLL_INTERVAL_MS),
      );
      if (due.length === 0) return;

      pollingLoopRef.current = true;
      try {
        await Promise.allSettled(due.slice(0, 4).map((order) => pollOrderRef.current(order)));
      } finally {
        pollingLoopRef.current = false;
      }
    };

    void tick();
    const interval = window.setInterval(() => {
      void tick();
    }, 1_500);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loaded]);

  const refreshOrder = useCallback(
    async (id: string) => {
      const order = ordersRef.current.find((item) => item.id === id);
      if (!order) return;
      setRefreshing((current) => ({ ...current, [id]: true }));
      try {
        await pollOrder(order);
      } finally {
        setRefreshing((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
      }
    },
    [pollOrder],
  );

  return { orders, loaded, addOrder, removeOrder, refreshOrder, refreshing };
}
