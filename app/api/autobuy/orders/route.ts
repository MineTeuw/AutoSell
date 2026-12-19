import type { NextRequest } from "next/server";
import { describeAutoBuyError, getAutoBuyReasonCopy } from "@/lib/autobuy";
import { AUTOBUY_MAX_FIXED_AMOUNT } from "@/lib/constants";
import { getCurrentAccount } from "@/lib/server/auth";
import {
  autobuyErrorResponse,
  createAutoBuyOrder,
  getAutoBuyStatus,
  type CreateAutoBuyOrderInput,
} from "@/lib/server/autobuy";
import {
  bindAutoBuyOrderOwner,
  buyerTokenHash,
  getOrCreateBuyerToken,
} from "@/lib/server/autobuy-owners";
import { consumeRateLimit } from "@/lib/server/db";
import {
  clientError,
  jsonNoStore,
  readJsonObject,
  tooManyRequests,
} from "@/lib/server/http";
import { getClientIp, mutationGuard } from "@/lib/server/security";
import { isValidIgn, normalizeIgn } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COIN_KEY_PATTERN = /^[A-Za-z0-9:_-]{1,60}$/;

interface ParsedBody {
  ign: string;
  coin: string | undefined;
  amount: number | undefined;
}

function parseCreateBody(body: Record<string, unknown>):
  | { ok: true; value: ParsedBody }
  | { ok: false; next: ReturnType<typeof clientError> } {
  const ign = normalizeIgn(typeof body.ign === "string" ? body.ign : "");
  if (!isValidIgn(ign)) {
    return {
      ok: false,
      next: clientError(
        "invalid_ign",
        "Enter a valid Minecraft username (3–16 letters, numbers or underscores).",
        400,
      ),
    };
  }

  let coin: string | undefined;
  if (body.coin !== undefined && body.coin !== null && body.coin !== "") {
    if (typeof body.coin !== "string") {
      return { ok: false, next: clientError("invalid_coin", "Choose a valid payment coin.", 400) };
    }
    const trimmed = body.coin.trim();
    if (!COIN_KEY_PATTERN.test(trimmed)) {
      return { ok: false, next: clientError("invalid_coin", "Choose a valid payment coin.", 400) };
    }
    coin = trimmed;
  }

  let amount: number | undefined;
  if (body.amount !== undefined && body.amount !== null && body.amount !== "") {
    const parsed = typeof body.amount === "number" ? body.amount : typeof body.amount === "string" ? Number(body.amount) : NaN;
    if (
      !Number.isFinite(parsed) ||
      parsed <= 0 ||
      parsed > AUTOBUY_MAX_FIXED_AMOUNT ||
      (typeof body.amount === "string" && body.amount.trim() === "")
    ) {
      return {
        ok: false,
        next: clientError(
          "invalid_amount",
          "Enter a positive fixed amount in the selected coin, or leave the amount blank.",
          400,
        ),
      };
    }
    if (typeof body.amount === "string" && !/^\d+(?:\.\d{1,8})?$/.test(body.amount.trim())) {
      return { ok: false, next: clientError("invalid_amount", "Enter a valid fixed amount.", 400) };
    }
    if (String(body.amount).includes(".") && (String(body.amount).split(".")[1] ?? "").length > 8) {
      return { ok: false, next: clientError("invalid_amount", "Use at most 8 decimal places.", 400) };
    }
    amount = parsed;
  }

  return { ok: true, value: { ign, coin, amount } };
}

function resolveRequestedCoin(
  requested: string | undefined,
  statusCoins: Array<{ coin: string; key: string }>,
  defaultCoin: string | null,
): { ok: true; coin: string | undefined } | { ok: false } {
  const target = requested ?? defaultCoin ?? undefined;
  if (!target) {
    // Let AutoBuy apply its own default when status did not list a usable coin.
    return { ok: true, coin: undefined };
  }
  const match = statusCoins.find(
    (entry) =>
      entry.key.toLowerCase() === target.toLowerCase() || entry.coin.toLowerCase() === target.toLowerCase(),
  );
  if (match) return { ok: true, coin: match.key };
  if (statusCoins.length === 0 && requested) {
    // No coin list was reported; pass the requested coin through to AutoBuy for its own validation.
    return { ok: true, coin: requested };
  }
  return { ok: false };
}

/**
 * POST /api/autobuy/orders — create a real AutoBuy invoice after a FRESH /status check.
 * The API key never leaves the server; only known, sanitized order fields are returned.
 */
export async function POST(request: NextRequest) {
  const blocked = mutationGuard(request);
  if (blocked) return blocked;

  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }

  const body = await readJsonObject(request);
  if (!body) {
    return clientError("invalid_body", "Send a JSON object with your Minecraft username.", 400);
  }

  const parsed = parseCreateBody(body);
  if (!parsed.ok) return parsed.next;

  const ip = getClientIp(request);
  const rateKey = account ? `account:${account.id}` : `ip:${ip}`;

  try {
    const limit = await consumeRateLimit("autobuy:create", rateKey, 10, 60_000);
    if (!limit.ok) {
      return tooManyRequests(
        "You are creating Quick Buy orders too quickly. Please wait a moment and try again.",
        limit.retryAfter,
      );
    }
  } catch {
    return clientError("server_error", "Quick Buy is temporarily unavailable. Please try again.", 503);
  }

  let status;
  try {
    // Always fetch a fresh status before creating an invoice and never buy while selling is false.
    status = await getAutoBuyStatus({ fresh: true });
  } catch (error) {
    return autobuyErrorResponse(error, "Could not check the live Quick Buy status.");
  }

  if (!status.selling) {
    const reason = status.reason ?? "unavailable";
    const copy = getAutoBuyReasonCopy(reason, status.message);
    return jsonNoStore(
      {
        ok: false,
        error: reason,
        reason,
        selling: false,
        message: copy.message,
      },
      409,
    );
  }

  const coinChoice = resolveRequestedCoin(parsed.value.coin, status.coins, status.defaultCoin);
  if (!coinChoice.ok) {
    return clientError("coin_not_offered", describeAutoBuyError("coin_not_offered").message, 400);
  }
  let resolvedCoin: { coin: string; key: string; online?: boolean | null } | undefined;
  if (coinChoice.coin !== undefined) {
    resolvedCoin = status.coins.find((entry) => entry.key.toLowerCase() === coinChoice.coin!.toLowerCase());
    if (resolvedCoin?.online === false) {
      return clientError(
        "not_delivering",
        describeAutoBuyError("not_delivering").message,
        400,
      );
    }
  }
  if (parsed.value.amount !== undefined && coinChoice.coin !== undefined) {
    const resolvedIsAny =
      coinChoice.coin.toLowerCase() === "any" || resolvedCoin?.coin.toLowerCase() === "any";
    if (resolvedIsAny) {
      return clientError(
        "invalid_amount",
        "A fixed crypto amount can only be used with a specific coin — leave the amount blank when paying with any coin.",
        400,
      );
    }
  }

  let owner: { accountId: string | null; buyerHash: string | null };
  if (account) {
    owner = { accountId: account.id, buyerHash: null };
  } else {
    try {
      const buyerToken = await getOrCreateBuyerToken();
      owner = { accountId: null, buyerHash: buyerTokenHash(buyerToken) };
    } catch {
      return clientError("server_error", "Quick Buy is temporarily unavailable. Please try again.", 503);
    }
  }

  const input: CreateAutoBuyOrderInput = { ign: parsed.value.ign };
  if (coinChoice.coin !== undefined) input.coin = coinChoice.coin;
  if (parsed.value.amount !== undefined) input.amount = parsed.value.amount;

  try {
    const order = await createAutoBuyOrder(input);
    try {
      await bindAutoBuyOrderOwner(order.id, {
        accountId: owner.accountId,
        buyerHash: owner.buyerHash,
        ign: parsed.value.ign,
      });
    } catch (error) {
      // The invoice exists upstream; log only a generic message (never keys or buyer tokens).
      console.error(
        "[autobuy] failed to record order ownership:",
        error instanceof Error ? error.message : "unknown",
      );
    }
    return jsonNoStore({ ok: true, order, serverNow: new Date().toISOString() });
  } catch (error) {
    return autobuyErrorResponse(error, "Could not create your Quick Buy order. Please try again.");
  }
}
