import "server-only";

import { AUTOSELL_API_BASE, COIN_META, SUPPORTED_COINS } from "../constants";
import { safeHttpsUrl } from "../format";
import type {
  ActivityPayout,
  Coin,
  CoinStatus,
  IgnAddresses,
  IgnLookupResponse,
  LinkedIgn,
  PendingVerification,
  PublicSale,
  PublicStatus,
  SalesResponse,
} from "../types";

const API_KEY_ENV = "AUTOSELL_API_KEY";
const REQUEST_TIMEOUT_MS = 12_000;
const STATUS_CACHE_MS = 3_000;
const ACTIVITY_CACHE_MS = 15_000;

type JsonRecord = Record<string, unknown>;

export class UpstreamError extends Error {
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
    this.name = "UpstreamError";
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

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function integerOrZero(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function normalizeCoin(value: unknown): Coin | null {
  if (typeof value !== "string") return null;
  const upper = value.toUpperCase();
  return upper === "LTC" || upper === "SOL" ? upper : null;
}

function getApiKey(): string {
  const key = process.env[API_KEY_ENV]?.trim();
  if (!key) {
    throw new UpstreamError(
      503,
      "server_not_configured",
      "AutoSell is not configured on the server yet. Add the AUTOSELL_API_KEY environment variable and try again.",
    );
  }
  return key;
}

export function isAutosellConfigured(): boolean {
  return Boolean(process.env[API_KEY_ENV]?.trim());
}

/** Optional server-side override (e.g. for staging or local mock testing); never exposed to the browser. */
function getApiBase(): string {
  const override = process.env.AUTOSELL_API_BASE_URL?.trim();
  return override ? override.replace(/\/+$/, "") : AUTOSELL_API_BASE;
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
 * The ONLY place the AutoSell API key is used. Runs on the server (route handlers).
 * The key is sent in the Authorization header and never placed in a URL or log line.
 */
export async function autosellRequest<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown } = {},
): Promise<T> {
  if (!path.startsWith("/")) {
    throw new UpstreamError(500, "bad_request_path", "Invalid API path.");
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
      throw new UpstreamError(504, "upstream_timeout", "AutoSell did not respond in time. Please try again.");
    }
    throw new UpstreamError(
      502,
      "upstream_unreachable",
      "Could not reach AutoSell right now. Check your connection and try again.",
    );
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

  if (!response.ok) {
    if (response.status === 429) {
      const bodyRetry = numberOrNull(record.retryAfter);
      throw new UpstreamError(
        429,
        "rate_limited",
        stringOrNull(record.message) ??
          `AutoSell's request limit was reached. Wait ${retryAfter ?? 30} seconds and try again.`,
        { retryAfter: retryAfter ?? (bodyRetry !== null ? Math.ceil(bodyRetry) : 30), upstreamStatus: 429 },
      );
    }
    if (response.status === 401 || response.status === 403) {
      // Never relay upstream authentication details to the browser.
      throw new UpstreamError(
        502,
        "upstream_auth_failed",
        "AutoSell rejected the server credentials. Please try again later.",
        { upstreamStatus: response.status },
      );
    }

    const allowedStatuses = new Set([400, 404, 409, 503]);
    const clientStatus = allowedStatuses.has(response.status) ? response.status : 502;
    const code = stringOrNull(record.error) ?? (response.status === 503 ? "api_disabled" : "upstream_error");
    const fallback =
      clientStatus === 503
        ? "AutoSell is temporarily switched off. Please try again later."
        : "AutoSell could not complete that request. Please try again.";
    throw new UpstreamError(clientStatus, code, stringOrNull(record.message) ?? fallback, {
      retryAfter,
      upstreamStatus: response.status,
    });
  }

  if (data === null || typeof data !== "object") {
    throw new UpstreamError(502, "bad_upstream_response", "AutoSell returned an unreadable response. Please try again.");
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

let statusCache: { data: PublicStatus; expiresAt: number } | null = null;
let statusInFlight: Promise<PublicStatus> | null = null;

export function sanitizeStatus(rawInput: unknown): PublicStatus {
  const raw = asRecord(rawInput);
  const rawCoins = asArray(raw.coins).map(asRecord);

  const coins: CoinStatus[] = [];
  for (const coin of SUPPORTED_COINS) {
    const rawCoin = rawCoins.find((entry) => normalizeCoin(entry.coin) === coin);
    if (!rawCoin) continue;

    const balance = numberOrNull(rawCoin.balance);
    const balanceUsd = numberOrNull(rawCoin.balanceUsd);
    // Indicative USD coin price derived only from AutoSell's own live treasury figures.
    const priceUsd =
      balance !== null && balance > 0 && balanceUsd !== null && balanceUsd > 0 ? balanceUsd / balance : null;

    coins.push({
      coin,
      name: stringOrNull(rawCoin.name) ?? COIN_META[coin].name,
      buying: rawCoin.buying === true,
      reason: stringOrNull(rawCoin.reason),
      message: stringOrNull(rawCoin.message),
      minRaw: integerOrZero(rawCoin.minRaw),
      maxRaw: integerOrZero(rawCoin.maxRaw),
      minText: stringOrNull(rawCoin.minText),
      maxText: stringOrNull(rawCoin.maxText),
      feeUsd: numberOrNull(rawCoin.feeUsd),
      priceUsd,
    });
  }

  const rate = numberOrNull(raw.rateUsdPerBillion);
  return {
    ok: true,
    buying: raw.buying === true,
    reason: stringOrNull(raw.reason),
    message: stringOrNull(raw.message),
    payTo: stringOrNull(raw.payTo),
    rateUsdPerBillion: rate !== null && rate >= 0 ? rate : 0,
    rateText: stringOrNull(raw.rateText),
    minRaw: integerOrZero(raw.minRaw),
    maxRaw: integerOrZero(raw.maxRaw),
    minText: stringOrNull(raw.minText),
    maxText: stringOrNull(raw.maxText),
    overMaxAction: stringOrNull(raw.overMaxAction),
    coins,
    at: stringOrNull(raw.at),
    fetchedAt: new Date().toISOString(),
  };
}

/** Public, sanitized status. Cached for 3 seconds to protect the shared upstream rate limit. */
export async function getPublicStatus(options: { fresh?: boolean } = {}): Promise<PublicStatus> {
  const now = Date.now();
  if (!options.fresh && statusCache && statusCache.expiresAt > now) {
    return statusCache.data;
  }
  if (!options.fresh && statusInFlight) {
    return statusInFlight;
  }

  const request = (async () => {
    const raw = await autosellRequest<unknown>("/status");
    const data = sanitizeStatus(raw);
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
// IGNs
// ---------------------------------------------------------------------------

function sanitizeAddresses(raw: unknown, payoutAddress: string, coin: Coin): IgnAddresses {
  const source = asRecord(raw);
  const addresses: IgnAddresses = {};
  for (const supported of SUPPORTED_COINS) {
    const value =
      stringOrNull(source[supported]) ??
      stringOrNull(source[supported.toLowerCase()]) ??
      stringOrNull(source[`${supported.toLowerCase()}Address`]);
    if (value) addresses[supported] = value;
  }
  if (!addresses[coin] && payoutAddress) addresses[coin] = payoutAddress;
  return addresses;
}

export function sanitizeIgnRecord(rawInput: unknown): LinkedIgn | null {
  const raw = asRecord(rawInput);
  const ign = stringOrNull(raw.ign);
  if (!ign) return null;
  const coin = normalizeCoin(raw.coin) ?? "LTC";
  const payoutAddress = stringOrNull(raw.payoutAddress) ?? "";
  return {
    ign,
    coin,
    payoutAddress,
    addresses: sanitizeAddresses(raw.addresses, payoutAddress, coin),
    proven: raw.proven === true,
    linkedAt: stringOrNull(raw.linkedAt),
  };
}

function sanitizePending(rawInput: unknown): PendingVerification | null {
  const raw = asRecord(rawInput);
  const ign = stringOrNull(raw.ign);
  const code = typeof raw.code === "number" ? String(raw.code) : stringOrNull(raw.code);
  if (!ign || !code) return null;
  return {
    ign,
    code,
    payTo: stringOrNull(raw.payTo),
    coin: stringOrNull(raw.coin),
    expiresAt: stringOrNull(raw.expiresAt),
  };
}

function isExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const time = Date.parse(expiresAt);
  return Number.isFinite(time) && time <= Date.now();
}

/**
 * Fetches the upstream IGN list server-side and returns ONLY the record for the requested IGN.
 * Other players' IGNs and payout addresses are never sent to the browser.
 */
export async function lookupIgn(ign: string): Promise<IgnLookupResponse> {
  const raw = await autosellRequest<unknown>("/igns");
  const data = asRecord(raw);
  const lower = ign.toLowerCase();

  const records = asArray(data.igns)
    .map(sanitizeIgnRecord)
    .filter((record): record is LinkedIgn => record !== null && record.ign.toLowerCase() === lower);

  const pendingRecords = asArray(data.pending)
    .map(sanitizePending)
    .filter(
      (pending): pending is PendingVerification =>
        pending !== null && pending.ign.toLowerCase() === lower && !isExpired(pending.expiresAt),
    );

  const record = records[0] ?? null;
  return {
    ok: true,
    registered: record !== null,
    record,
    pending: pendingRecords[0] ?? null,
    at: new Date().toISOString(),
  };
}

/** Server-only helper: all linked IGN records from AutoSell, filtered per account by the caller. */
export async function getAllLinkedIgns(): Promise<LinkedIgn[]> {
  const raw = await autosellRequest<unknown>("/igns");
  const data = asRecord(raw);
  return asArray(data.igns)
    .map(sanitizeIgnRecord)
    .filter((record): record is LinkedIgn => record !== null);
}

export async function registerIgns(payload: unknown): Promise<unknown> {
  return autosellRequest<unknown>("/igns", { method: "POST", body: payload });
}

export async function updateIgnCoin(ign: string, coin: Coin): Promise<unknown> {
  return autosellRequest<unknown>(`/igns/${encodeURIComponent(ign)}/coin`, {
    method: "PUT",
    body: { coin: coin.toLowerCase() },
  });
}

export async function unlinkIgn(ign: string): Promise<unknown> {
  return autosellRequest<unknown>(`/igns/${encodeURIComponent(ign)}`, { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Sales
// ---------------------------------------------------------------------------

export function maskPayoutAddress(address: string | null): string | null {
  if (!address) return null;
  if (address.length <= 10) return `${address.slice(0, 2)}…${address.slice(-2)}`;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Removes payout addresses and any non-HTTPS explorer URLs before data leaves the server. */
export function sanitizeSale(rawInput: unknown): PublicSale | null {
  const raw = asRecord(rawInput);
  const id = Number(raw.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const ign = stringOrNull(raw.ign);
  if (!ign) return null;

  const amountRaw = numberOrNull(raw.amountRaw);
  const statusRaw = stringOrNull(raw.statusRaw) ?? stringOrNull(raw.status);
  const status = stringOrNull(raw.status) ?? "processing";
  const coin = stringOrNull(raw.coin)?.toUpperCase() ?? "LTC";

  return {
    id,
    ign,
    amountRaw: amountRaw !== null && amountRaw > 0 ? Math.floor(amountRaw) : 0,
    amountText: stringOrNull(raw.amountText),
    usd: numberOrNull(raw.usd),
    rateUsdPerBillion: numberOrNull(raw.rateUsdPerBillion),
    status,
    statusRaw,
    message: stringOrNull(raw.message),
    coin,
    cryptoAmount: numberOrNull(raw.cryptoAmount),
    payoutAddressMasked: maskPayoutAddress(stringOrNull(raw.payoutAddress)),
    txHash: stringOrNull(raw.txHash),
    txUrl: safeHttpsUrl(raw.txUrl),
    createdAt: stringOrNull(raw.createdAt),
    updatedAt: stringOrNull(raw.updatedAt),
  };
}

function sanitizeSaleList(rawInput: unknown): PublicSale[] {
  return asArray(rawInput)
    .map(sanitizeSale)
    .filter((sale): sale is PublicSale => sale !== null);
}

/** Sales history for one IGN. Only call from account-gated routes after verifying ownership. */
export async function getSalesByIgn(ign: string, limit = 25): Promise<SalesResponse> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const raw = await autosellRequest<unknown>(`/sales?ign=${encodeURIComponent(ign)}&limit=${safeLimit}`);
  const data = asRecord(raw);
  const lower = ign.toLowerCase();
  const sales = sanitizeSaleList(data.sales).filter((sale) => sale.ign.toLowerCase() === lower);
  return { ok: true, sales };
}

/**
 * Sales for one IGN with an id greater than `sinceId`. Used to verify that a payment was made
 * from an IGN after a linking request was started. Server-only.
 */
export async function getSalesByIgnSince(ign: string, sinceId: number, limit = 50): Promise<PublicSale[]> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const safeSince = Number.isFinite(sinceId) && sinceId > 0 ? Math.floor(sinceId) : 0;
  const lower = ign.toLowerCase();

  const fetchSales = async (query: string): Promise<{ all: PublicSale[]; matched: PublicSale[] }> => {
    const raw = await autosellRequest<unknown>(`/sales?${query}`);
    const data = asRecord(raw);
    const all = sanitizeSaleList(data.sales);
    const matched = all
      .filter((sale) => sale.ign.toLowerCase() === lower && sale.id > safeSince)
      .sort((a, b) => a.id - b.id);
    return { all, matched };
  };

  // Prefer the per-IGN query. Only fall back to the global `since` feed when that query failed
  // or returned other players' sales (i.e. the upstream ignored the `ign` filter).
  let primaryError: unknown = null;
  try {
    const primary = await fetchSales(`ign=${encodeURIComponent(ign)}&limit=${safeLimit}`);
    if (primary.matched.length > 0) return primary.matched;
    if (primary.all.length === 0) return [];
  } catch (error) {
    primaryError = error;
  }

  try {
    const fallback = await fetchSales(`since=${safeSince}&limit=${safeLimit}`);
    return fallback.matched;
  } catch (fallbackError) {
    if (primaryError) throw primaryError;
    void fallbackError;
    return [];
  }
}

/**
 * Tracking poll used by the browser. The upstream `since` feed contains every player's sales,
 * so the server filters it to the requested IGN before returning anything.
 */
export async function pollSalesSince(ign: string, since: number): Promise<SalesResponse> {
  const raw = await autosellRequest<unknown>(since > 0 ? `/sales?since=${since}` : "/sales?limit=50");
  const data = asRecord(raw);
  const rawList = asArray(data.sales).map(asRecord);
  const ids = rawList
    .map((entry) => Number(entry.id))
    .filter((id): id is number => Number.isSafeInteger(id) && id > 0);
  const latestId = ids.reduce((max, id) => Math.max(max, id), since > 0 ? since : 0);

  const lower = ign.toLowerCase();
  const sales = rawList
    .filter((entry) => {
      const entryId = Number(entry.id);
      if (since > 0 && (!Number.isFinite(entryId) || entryId <= since)) return false;
      return typeof entry.ign === "string" && entry.ign.toLowerCase() === lower;
    })
    .map(sanitizeSale)
    .filter((sale): sale is PublicSale => sale !== null)
    .sort((a, b) => a.id - b.id);

  return { ok: true, sales, latestId };
}

/** Recent sales across the shop, sanitized. Used only when no IGN is supplied. */
export async function getRecentSales(limit = 20): Promise<SalesResponse> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const raw = await autosellRequest<unknown>(`/sales?limit=${safeLimit}`);
  const data = asRecord(raw);
  return { ok: true, sales: sanitizeSaleList(data.sales).slice(0, safeLimit) };
}

export async function getSaleById(id: number): Promise<PublicSale> {
  const raw = await autosellRequest<unknown>(`/sales/${id}`);
  const data = asRecord(raw);
  const saleRaw = data.sale ?? asArray(data.sales)[0] ?? null;
  const sale = sanitizeSale(saleRaw);
  if (!sale) {
    throw new UpstreamError(404, "sale_not_found", "That transaction could not be found.");
  }
  return sale;
}

export async function getLatestSaleId(): Promise<number> {
  const raw = await autosellRequest<unknown>("/sales?limit=1");
  const data = asRecord(raw);
  const first = asRecord(asArray(data.sales)[0]);
  const id = Number(first.id);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

// ---------------------------------------------------------------------------
// Public recent activity (for the homepage visual)
// ---------------------------------------------------------------------------

let activityCache: { data: ActivityPayout[]; expiresAt: number } | null = null;

export async function getRecentPayouts(): Promise<ActivityPayout[]> {
  if (activityCache && activityCache.expiresAt > Date.now()) return activityCache.data;
  const raw = await autosellRequest<unknown>("/sales?limit=50");
  const data = asRecord(raw);
  const payouts: ActivityPayout[] = [];
  for (const entry of asArray(data.sales).map(asRecord)) {
    if (payouts.length >= 6) break;
    if (stringOrNull(entry.status) !== "paid") continue;
    const id = Number(entry.id);
    const coin = stringOrNull(entry.coin)?.toUpperCase();
    if (!Number.isSafeInteger(id) || !coin) continue;
    payouts.push({
      id,
      coin,
      amountRaw: integerOrZero(entry.amountRaw),
      usd: numberOrNull(entry.usd),
      cryptoAmount: numberOrNull(entry.cryptoAmount),
      createdAt: stringOrNull(entry.createdAt),
    });
  }
  activityCache = { data: payouts, expiresAt: Date.now() + ACTIVITY_CACHE_MS };
  return payouts;
}
