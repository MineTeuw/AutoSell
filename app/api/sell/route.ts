import type { NextRequest } from "next/server";
import { getSaleAvailability } from "@/lib/autosell";
import type { Coin, SellBlocked, SellInstructionResponse } from "@/lib/types";
import { isIgnOwnedByAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import {
  autosellRequest,
  getLatestSaleId,
  getPublicStatus,
  UpstreamError,
} from "@/lib/server/autosell";
import { consumeRateLimit } from "@/lib/server/db";
import {
  clientError,
  jsonNoStore,
  readJsonObject,
  tooManyRequests,
  upstreamErrorResponse,
} from "@/lib/server/http";
import { getClientIp, mutationGuard } from "@/lib/server/security";
import { isValidIgn, normalizeIgn, parseCoin } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CachedResult {
  expiresAt: number;
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

const IDEMPOTENCY_TTL_MS = 20_000;
const idempotencyCache = new Map<string, CachedResult>();
const idempotencyInFlight = new Map<string, Promise<CachedResult>>();

function pruneCache(now: number): void {
  for (const [key, entry] of idempotencyCache) {
    if (entry.expiresAt <= now) idempotencyCache.delete(key);
  }
  // Hard cap so a burst of unique keys cannot grow memory without bound.
  while (idempotencyCache.size > 250) {
    const oldest = idempotencyCache.keys().next().value;
    if (oldest === undefined) break;
    idempotencyCache.delete(oldest);
  }
}

function recordOrNull(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function cleanString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * Always performs a fresh GET /status first, refuses to continue when buying is false,
 * then calls POST /sell. A command/payTo is only returned when AutoSell explicitly says buying:true.
 */
async function createSellInstruction(ign: string, coin: Coin): Promise<CachedResult> {
  const status = await getPublicStatus({ fresh: true });
  const availability = getSaleAvailability(status, coin);

  if (!availability.ok) {
    const body: SellBlocked = {
      ok: false,
      buying: false,
      error: "not_buying",
      reason: availability.reason,
      message: availability.message,
    };
    return { expiresAt: 0, status: 409, body, headers: {} };
  }

  let rawResponse: unknown;
  try {
    rawResponse = await autosellRequest<unknown>("/sell", {
      method: "POST",
      body: { ign, coin: coin.toLowerCase() },
    });
  } catch (error) {
    // Preserve the upstream's refusal/error details (e.g. not_yours) in a safe shape.
    if (error instanceof UpstreamError) throw error;
    throw new UpstreamError(502, "sell_failed", "AutoSell could not create a payment instruction. Please try again.");
  }

  const raw = recordOrNull(rawResponse) ?? {};

  if (raw.buying !== true) {
    const body: SellBlocked = {
      ok: true,
      buying: false,
      reason: cleanString(raw.reason) ?? (raw.ok === false ? cleanString(raw.error) ?? "unavailable" : null),
      message:
        cleanString(raw.message) ??
        "AutoSell is not buying right now. Do not send a payment — please check back shortly.",
    };
    return { expiresAt: 0, status: 200, body, headers: {} };
  }

  const payTo = cleanString(raw.payTo);
  const command = cleanString(raw.command);
  const payoutAddress = cleanString(raw.payoutAddress);
  const minRaw = finiteNumber(raw.minRaw) ?? availability.minRaw;
  const maxRaw = finiteNumber(raw.maxRaw) ?? availability.maxRaw;

  if (
    !payTo ||
    !command ||
    !payoutAddress ||
    !Number.isFinite(minRaw) ||
    !Number.isFinite(maxRaw) ||
    minRaw <= 0 ||
    maxRaw < minRaw ||
    !Number.isSafeInteger(Math.trunc(minRaw)) ||
    !Number.isSafeInteger(Math.trunc(maxRaw))
  ) {
    return {
      expiresAt: 0,
      status: 502,
      body: {
        ok: false,
        buying: false,
        error: "invalid_instruction",
        reason: "unavailable",
        message: "AutoSell did not return a usable payment instruction. Do not pay — please try again.",
      },
      headers: {},
    };
  }

  const validForSecRaw = finiteNumber(raw.validForSec);
  const validForSec = validForSecRaw !== null && validForSecRaw > 0 ? Math.floor(validForSecRaw) : 600;

  // Baseline newest sale ID so the tracker only considers sales created after this instruction.
  // A failure here never blocks a valid instruction; the tracker falls back to a recent-sales scan.
  let baselineLastSaleId = 0;
  try {
    baselineLastSaleId = await getLatestSaleId();
  } catch {
    baselineLastSaleId = 0;
  }

  const body: SellInstructionResponse = {
    ok: true,
    buying: true,
    payTo,
    command,
    minRaw: Math.trunc(minRaw),
    maxRaw: Math.trunc(maxRaw),
    maxWhy: cleanString(raw.maxWhy),
    overMaxAction: cleanString(raw.overMaxAction) ?? status.overMaxAction ?? null,
    coin,
    payoutAddress,
    rateUsdPerBillion: finiteNumber(raw.rateUsdPerBillion) ?? availability.rateUsdPerBillion,
    feeUsd: finiteNumber(raw.feeUsd) ?? availability.feeUsd ?? null,
    validForSec,
    message: cleanString(raw.message),
    baselineLastSaleId,
    receivedAt: new Date().toISOString(),
  };
  return { expiresAt: 0, status: 200, body, headers: {} };
}

export async function POST(request: NextRequest) {
  const blocked = mutationGuard(request);
  if (blocked) return blocked;

  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }
  if (!account) return clientError("unauthorized", "Sign in to start a sale.", 401);

  const body = await readJsonObject(request);
  if (!body) {
    return clientError("invalid_body", "Send a JSON object with your IGN and coin.", 400);
  }

  const ign = normalizeIgn(typeof body.ign === "string" ? body.ign : "");
  const coin = parseCoin(body.coin);

  if (!isValidIgn(ign)) {
    return clientError("invalid_ign", "Enter a valid Minecraft username before selling.", 400);
  }
  if (!coin) {
    return clientError("invalid_coin", "Choose either Litecoin (LTC) or Solana (SOL).", 400);
  }

  try {
    const limit = await consumeRateLimit(
      "sell:account",
      `${account.id}:${getClientIp(request)}`,
      20,
      60 * 1000,
    );
    if (!limit.ok) {
      return tooManyRequests("You are starting sales too quickly. Please wait a moment and try again.", limit.retryAfter);
    }
    if (!(await isIgnOwnedByAccount(account.id, ign))) {
      return clientError("not_linked", "That username is not linked to your account.", 404);
    }
  } catch {
    return clientError("server_error", "Selling is temporarily unavailable. Please try again.", 503);
  }

  const rawKey = request.headers.get("idempotency-key")?.trim().slice(0, 100) ?? "";
  const cacheKey = rawKey ? `${account.id}:${rawKey}:${ign.toLowerCase()}:${coin}` : null;
  const now = Date.now();

  if (cacheKey) {
    pruneCache(now);
    const cached = idempotencyCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return jsonNoStore(cached.body, cached.status, { ...cached.headers, "Idempotency-Replayed": "true" });
    }
    const pending = idempotencyInFlight.get(cacheKey);
    if (pending) {
      try {
        const result = await pending;
        return jsonNoStore(result.body, result.status, { ...result.headers, "Idempotency-Replayed": "true" });
      } catch (error) {
        return upstreamErrorResponse(error, "Could not create a payment instruction right now.");
      }
    }
  }

  const run = (async (): Promise<CachedResult> => {
    const result = await createSellInstruction(ign, coin);
    // Only successful instructions and explicit buying:false refusals are cached briefly.
    if (result.status === 200 || result.status === 409) {
      result.expiresAt = Date.now() + IDEMPOTENCY_TTL_MS;
    }
    return result;
  })();

  if (cacheKey) {
    idempotencyInFlight.set(cacheKey, run);
    run
      .finally(() => {
        if (idempotencyInFlight.get(cacheKey) === run) idempotencyInFlight.delete(cacheKey);
      })
      .catch(() => {
        // Handled by the awaiting request below.
      });
  }

  try {
    const result = await run;
    if (cacheKey && (result.status === 200 || result.status === 409)) {
      idempotencyCache.set(cacheKey, result);
      pruneCache(Date.now());
    }
    return jsonNoStore(result.body, result.status, result.headers);
  } catch (error) {
    return upstreamErrorResponse(error, "Could not create a payment instruction right now. Please try again.");
  }
}
