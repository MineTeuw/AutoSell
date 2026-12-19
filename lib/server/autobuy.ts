import "server-only";

import { NextResponse } from "next/server";
import {
  cleanAutoBuyMessage,
  describeAutoBuyError,
  getAutoBuyErrorFallbackMessage,
  isAutoBuyTerminal,
} from "../autobuy";
import { AUTOBUY_API_BASE } from "../constants";
import { safeHttpsUrl } from "../format";
import type {
  AutoBuyCoin,
  AutoBuyDelivery,
  AutoBuyReceived,
  AutoBuyRefund,
  AutoBuyStatus,
  PublicAutoBuyOrder,
} from "../types";
import { jsonNoStore } from "./http";

const API_KEY_ENV = "AUTOBUY_API_KEY";
const REQUEST_TIMEOUT_MS = 12_000;
const STATUS_CACHE_MS = 3_000;
const ORDER_CACHE_MS = 3_000;
const TERMINAL_ORDER_CACHE_MS = 15_000;
const ORDER_ID_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;

type JsonRecord = Record<string, unknown>;

export class AutoBuyError extends Error {
  status: number;
  code: string;
  retryAfter: number | null;
  upstreamStatus: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { retryAfter?: number | null; upstreamStatus?: number | null } = {},
  ) {
    super(message);
    this.name = "AutoBuyError";
    this.status = status;
    this.code = code;
    this.retryAfter = options.retryAfter ?? null;
    this.upstreamStatus = options.upstreamStatus ?? null;
  }
}

function asRecord(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function cleanText(value: unknown, maxLength = 240): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.length <= maxLength ? cleaned : cleaned.slice(0, maxLength);
}

function safeCode(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().toLowerCase();
  return /^[a-z0-9_]{1,64}$/.test(trimmed) ? trimmed : fallback;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean" || typeof value === "object") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function nonNegativeNumberOrNull(value: unknown): number | null {
  const number = numberOrNull(value);
  return number !== null && number >= 0 ? number : null;
}

function integerOrNull(value: unknown): number | null {
  const number = numberOrNull(value);
  return number !== null && number >= 0 ? Math.trunc(number) : null;
}

function dateStringOrNull(value: unknown): string | null {
  const text = cleanText(value, 64);
  if (!text) return null;
  return Number.isFinite(Date.parse(text)) ? text : null;
}

function normalizeCoinKey(value: unknown): string | null {
  const text = cleanText(value, 60);
  if (!text || !/^[A-Za-z0-9:_-]+$/.test(text)) return null;
  return text;
}

function getApiKey(): string {
  const key = process.env[API_KEY_ENV]?.trim();
  if (!key) {
    throw new AutoBuyError(
      503,
      "autobuy_not_configured",
      "Quick Buy is not configured on the server yet. Please try again later.",
    );
  }
  return key;
}

export function isAutoBuyConfigured(): boolean {
  return Boolean(process.env[API_KEY_ENV]?.trim());
}

/** Optional server-side override (e.g. staging or local mock testing); never exposed to the browser. */
function getApiBase(): string {
  const override = process.env.AUTOBUY_API_BASE_URL?.trim();
  return override ? override.replace(/\/+$/, "") : AUTOBUY_API_BASE;
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return null;
}

/**
 * The ONLY place the AutoBuy API key is used. Runs on the server (route handlers).
 * The key is sent in the Authorization header and never placed in a URL, client code or log line.
 */
export async function autobuyRequest<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  if (!path.startsWith("/") || path.includes("//") || /\s/.test(path)) {
    throw new AutoBuyError(500, "bad_request_path", "Invalid API path.");
  }
  const apiKey = getApiKey();
  const method = options.method ?? "GET";
  const hasBody = options.body !== undefined;

  let response: Response;
  try {
    response = await fetch(`${getApiBase()}${path}`, {
      method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(options.body) : undefined,
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      throw new AutoBuyError(504, "upstream_timeout", "AutoBuy did not respond in time. Please try again.");
    }
    throw new AutoBuyError(502, "upstream_unreachable", "Could not reach AutoBuy right now. Check your connection and try again.");
  }

  const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  const record = asRecord(data);

  const throwRefusal = (status: number, upstreamStatus: number): never => {
    const code = safeCode(record.error, status === 503 ? "api_disabled" : "upstream_error");
    const upstreamMessage = cleanAutoBuyMessage(record.message, 260);
    const fallback = getAutoBuyErrorFallbackMessage(code, status === 503 ? 503 : 409);
    throw new AutoBuyError(status, code, upstreamMessage ?? fallback, { retryAfter, upstreamStatus });
  };

  if (!response.ok) {
    if (response.status === 429) {
      const bodyRetry = numberOrNull(record.retryAfter);
      const seconds = retryAfter ?? (bodyRetry !== null ? Math.max(1, Math.ceil(bodyRetry)) : 30);
      throw new AutoBuyError(
        429,
        "rate_limited",
        cleanAutoBuyMessage(record.message, 260) ??
          `AutoBuy's request limit was reached. Wait ${seconds} seconds and try again.`,
        { retryAfter: seconds, upstreamStatus: 429 },
      );
    }
    if (response.status === 401 || response.status === 403) {
      // Never relay upstream authentication details to the browser.
      throw new AutoBuyError(
        502,
        "upstream_auth_failed",
        "AutoBuy rejected the server credentials. Please try again later.",
        { upstreamStatus: response.status },
      );
    }
    if (response.status === 400 || response.status === 404 || response.status === 409 || response.status === 503) {
      return throwRefusal(response.status, response.status);
    }
    throw new AutoBuyError(
      502,
      "upstream_error",
      "AutoBuy could not complete that request. Please try again.",
      { retryAfter, upstreamStatus: response.status },
    );
  }

  if (record.ok === false) {
    // A refusal delivered with HTTP 200 — still treat it as a refused request, never as success.
    const code = safeCode(record.error, "refused");
    const message = cleanAutoBuyMessage(record.message, 260) ?? describeAutoBuyError(code).message;
    throw new AutoBuyError(409, code, message, { upstreamStatus: response.status });
  }

  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new AutoBuyError(502, "bad_upstream_response", "AutoBuy returned an unreadable response. Please try again.");
  }
  return data as T;
}

/** Converts an AutoBuy failure into a safe browser response — never leaks credentials or internals. */
export function autobuyErrorResponse(
  error: unknown,
  fallbackMessage = "Something went wrong. Please try again.",
): NextResponse {
  if (error instanceof AutoBuyError) {
    const passThrough = new Set([400, 404, 409, 429, 503, 504]);
    const status = passThrough.has(error.status) ? error.status : 502;
    const headers: Record<string, string> = {};
    if (error.retryAfter !== null) {
      headers["Retry-After"] = String(Math.max(0, Math.ceil(error.retryAfter)));
    }
    return jsonNoStore(
      {
        ok: false,
        error: error.code,
        message: error.message,
        ...(error.retryAfter !== null ? { retryAfter: error.retryAfter } : {}),
      },
      status,
      headers,
    );
  }
  console.error("[autobuy] unexpected server error:", error instanceof Error ? error.message : "unknown");
  return jsonNoStore({ ok: false, error: "server_error", message: fallbackMessage }, 500);
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

function sanitizeCoin(rawInput: unknown): AutoBuyCoin | null {
  const raw = asRecord(rawInput);
  const key = normalizeCoinKey(raw.key) ?? normalizeCoinKey(raw.coin);
  const coin = normalizeCoinKey(raw.coin) ?? key;
  if (!key || !coin) return null;
  return {
    coin,
    key,
    name: cleanText(raw.name, 80) ?? coin,
    network: cleanText(raw.network, 80),
    online: typeof raw.online === "boolean" ? raw.online : null,
    note: cleanText(raw.note, 300),
  };
}

export function sanitizeAutoBuyStatus(rawInput: unknown): AutoBuyStatus {
  const raw = asRecord(rawInput);
  const coins: AutoBuyCoin[] = [];
  for (const entry of asArray(raw.coins)) {
    const coin = sanitizeCoin(entry);
    if (!coin) continue;
    if (coins.some((existing) => existing.key.toLowerCase() === coin.key.toLowerCase())) continue;
    coins.push(coin);
  }

  return {
    ok: true,
    selling: raw.selling === true,
    reason: cleanText(raw.reason, 64),
    message: cleanText(raw.message, 260),
    rateUsdPerBillion: nonNegativeNumberOrNull(raw.rateUsdPerBillion),
    rateText: cleanText(raw.rateText, 80),
    stockRaw: integerOrNull(raw.stockRaw),
    stockText: cleanText(raw.stockText, 60),
    maxPerInvoiceRaw: integerOrNull(raw.maxPerInvoiceRaw),
    maxPerInvoiceText: cleanText(raw.maxPerInvoiceText, 60),
    minPaymentUsd: nonNegativeNumberOrNull(raw.minPaymentUsd),
    overMax: cleanText(raw.overMax, 80),
    defaultCoin: cleanText(raw.defaultCoin, 60),
    coins,
    note: cleanText(raw.note, 300),
    at: dateStringOrNull(raw.at),
    fetchedAt: new Date().toISOString(),
  };
}

let statusCache: { data: AutoBuyStatus; expiresAt: number } | null = null;
let statusInFlight: Promise<AutoBuyStatus> | null = null;

/** Sanitized live AutoBuy status. Cached for 3 seconds to protect the shared upstream rate limit. */
export async function getAutoBuyStatus(options: { fresh?: boolean } = {}): Promise<AutoBuyStatus> {
  const now = Date.now();
  if (!options.fresh && statusCache && statusCache.expiresAt > now) {
    return statusCache.data;
  }
  if (!options.fresh && statusInFlight) {
    return statusInFlight;
  }

  const request = (async () => {
    const raw = await autobuyRequest<unknown>("/status");
    const data = sanitizeAutoBuyStatus(raw);
    statusCache = { data, expiresAt: Date.now() + STATUS_CACHE_MS };
    return data;
  })();

  if (!options.fresh) {
    statusInFlight = request;
    request
      .finally(() => {
        if (statusInFlight === request) statusInFlight = null;
      })
      .catch(() => {
        // The rejection is still delivered to the caller; this just prevents an unhandled rejection.
      });
  }
  return request;
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

function sanitizeReceived(rawInput: unknown): AutoBuyReceived {
  const raw = asRecord(rawInput);
  return {
    amount: nonNegativeNumberOrNull(raw.amount),
    usd: nonNegativeNumberOrNull(raw.usd),
    confirmations: integerOrNull(raw.confirmations),
    confirmationsRequired: integerOrNull(raw.confirmationsRequired),
    txHash: cleanText(raw.txHash, 200),
    txUrl: safeHttpsUrl(raw.txUrl),
  };
}

function sanitizeDelivery(rawInput: unknown): AutoBuyDelivery {
  const raw = asRecord(rawInput);
  return {
    expectedRaw: integerOrNull(raw.expectedRaw),
    deliveredRaw: integerOrNull(raw.deliveredRaw),
    owedRaw: integerOrNull(raw.owedRaw),
    deliveredText: cleanText(raw.deliveredText, 80),
  };
}

function sanitizeRefund(rawInput: unknown): AutoBuyRefund | null {
  if (rawInput === null || rawInput === undefined) return null;
  if (typeof rawInput !== "object" || Array.isArray(rawInput)) return null;
  const raw = asRecord(rawInput);
  if (Object.keys(raw).length === 0) return null;
  return {
    state: cleanText(raw.state, 60),
    dueUsd: nonNegativeNumberOrNull(raw.dueUsd),
    dueAmount: nonNegativeNumberOrNull(raw.dueAmount),
    refundedAt: dateStringOrNull(raw.refundedAt),
  };
}

/** Keeps only known, browser-safe order fields. Unknown upstream fields are never forwarded. */
export function sanitizeAutoBuyOrder(rawInput: unknown): PublicAutoBuyOrder | null {
  const raw = asRecord(rawInput);
  const id = cleanText(raw.id, 120);
  if (!id || !ORDER_ID_PATTERN.test(id)) return null;
  const status = cleanText(raw.status, 40)?.toLowerCase();
  if (!status) return null;

  const anyCoin = raw.anyCoin === true;
  const coin = normalizeCoinKey(raw.coin) ?? (anyCoin ? "any" : null);
  if (!coin) return null;
  const amount = nonNegativeNumberOrNull(raw.amount);

  return {
    id,
    ign: cleanText(raw.ign, 32) ?? "",
    status,
    statusRaw: cleanText(raw.statusRaw, 80),
    message: cleanText(raw.message, 300),
    coin,
    anyCoin: anyCoin || coin.toLowerCase() === "any",
    address: cleanText(raw.address, 200),
    amount: amount !== null && amount > 0 ? amount : null,
    invoiceUrl: safeHttpsUrl(raw.invoiceUrl),
    maxRaw: integerOrNull(raw.maxRaw),
    maxText: cleanText(raw.maxText, 60),
    maxUsd: nonNegativeNumberOrNull(raw.maxUsd),
    rateUsdPerBillion: nonNegativeNumberOrNull(raw.rateUsdPerBillion),
    expiresAt: dateStringOrNull(raw.expiresAt),
    received: sanitizeReceived(raw.received),
    delivery: sanitizeDelivery(raw.delivery),
    refund: sanitizeRefund(raw.refund),
    createdAt: dateStringOrNull(raw.createdAt),
    paidAt: dateStringOrNull(raw.paidAt),
    completedAt: dateStringOrNull(raw.completedAt),
    updatedAt: dateStringOrNull(raw.updatedAt),
  };
}

interface OrderCacheEntry {
  data: PublicAutoBuyOrder;
  expiresAt: number;
}

const orderCache = new Map<string, OrderCacheEntry>();
const orderInFlight = new Map<string, Promise<PublicAutoBuyOrder>>();

function pruneOrderCache(now: number): void {
  for (const [key, entry] of orderCache) {
    if (entry.expiresAt <= now) orderCache.delete(key);
  }
  while (orderCache.size > 400) {
    const oldest = orderCache.keys().next().value;
    if (oldest === undefined) break;
    orderCache.delete(oldest);
  }
}

export function isValidAutoBuyOrderId(id: string): boolean {
  return ORDER_ID_PATTERN.test(id);
}

/** Fetches one order from AutoBuy. Only call after verifying the requester owns the order. */
export async function getAutoBuyOrder(id: string, options: { fresh?: boolean } = {}): Promise<PublicAutoBuyOrder> {
  if (!isValidAutoBuyOrderId(id)) {
    throw new AutoBuyError(404, "order_not_found", "That order could not be found.");
  }
  const now = Date.now();
  if (!options.fresh) {
    pruneOrderCache(now);
    const cached = orderCache.get(id);
    if (cached && cached.expiresAt > now) return cached.data;
    const pending = orderInFlight.get(id);
    if (pending) return pending;
  }

  const request = (async () => {
    const raw = await autobuyRequest<unknown>(`/orders/${encodeURIComponent(id)}`);
    const record = asRecord(raw);
    const orderRaw = record.order !== undefined ? asRecord(record.order) : asRecord(asArray(record.orders)[0]);
    const order = sanitizeAutoBuyOrder(orderRaw);
    if (!order || order.id !== id) {
      throw new AutoBuyError(502, "bad_upstream_response", "AutoBuy returned an unreadable order. Please try again.");
    }
    const ttl = isAutoBuyTerminal(order.status) ? TERMINAL_ORDER_CACHE_MS : ORDER_CACHE_MS;
    orderCache.set(id, { data: order, expiresAt: Date.now() + ttl });
    pruneOrderCache(Date.now());
    return order;
  })();

  orderInFlight.set(id, request);
  request
    .finally(() => {
      if (orderInFlight.get(id) === request) orderInFlight.delete(id);
    })
    .catch(() => {
      // The rejection is still delivered to the caller; this just prevents an unhandled rejection.
    });
  return request;
}

export interface CreateAutoBuyOrderInput {
  ign: string;
  coin?: string;
  amount?: number;
}

/** Creates a real AutoBuy invoice. The caller must check a fresh status first. */
export async function createAutoBuyOrder(input: CreateAutoBuyOrderInput): Promise<PublicAutoBuyOrder> {
  const payload: Record<string, unknown> = { ign: input.ign };
  if (input.coin !== undefined) payload.coin = input.coin;
  if (input.amount !== undefined) payload.amount = input.amount;

  const raw = await autobuyRequest<unknown>("/buy", { method: "POST", body: payload });
  const record = asRecord(raw);
  if (record.ok !== true) {
    throw new AutoBuyError(502, "bad_upstream_response", "AutoBuy did not confirm the invoice. Please try again.");
  }
  const orderRaw = asRecord(record.order);
  const order = sanitizeAutoBuyOrder(orderRaw);
  if (!order) {
    throw new AutoBuyError(502, "bad_upstream_response", "AutoBuy did not return a usable invoice. Please try again.");
  }
  return order;
}
