import type { NextRequest } from "next/server";
import { isIgnOwnedByAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import { updateIgnCoin } from "@/lib/server/autosell";
import { consumeRateLimit } from "@/lib/server/db";
import { clientError, jsonNoStore, readJsonObject, tooManyRequests, upstreamErrorResponse } from "@/lib/server/http";
import { getClientIp, mutationGuard } from "@/lib/server/security";
import { isValidIgn, normalizeIgn, parseCoin } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PUT /api/igns/[ign]/coin — sets the preferred payout coin for an IGN owned by this account. */
export async function PUT(request: NextRequest, context: { params: Promise<{ ign: string }> }) {
  const blocked = mutationGuard(request);
  if (blocked) return blocked;

  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }
  if (!account) return clientError("unauthorized", "Sign in to manage your linked usernames.", 401);

  const { ign: rawIgn } = await context.params;
  const ign = normalizeIgn(rawIgn);
  if (!isValidIgn(ign)) {
    return clientError("invalid_ign", "Enter a valid Minecraft username.", 400);
  }

  const body = await readJsonObject(request);
  const coin = parseCoin(body?.coin);
  if (!body || !coin) {
    return clientError("invalid_coin", "Coin must be either LTC or SOL.", 400);
  }

  try {
    const limit = await consumeRateLimit(
      "igns:coin",
      `${account.id}:${getClientIp(request)}`,
      30,
      10 * 60 * 1000,
    );
    if (!limit.ok) {
      return tooManyRequests("Too many username changes. Please wait a few minutes and try again.", limit.retryAfter);
    }
    if (!(await isIgnOwnedByAccount(account.id, ign))) {
      return clientError("not_linked", "That username is not linked to your account.", 404);
    }
    const data = await updateIgnCoin(ign, coin);
    const record = data !== null && typeof data === "object" ? (data as Record<string, unknown>) : {};
    if (record.ok === false) {
      return jsonNoStore(
        {
          ok: false,
          error: typeof record.error === "string" ? record.error : "update_failed",
          message: typeof record.message === "string" ? record.message : "Could not update the payout coin.",
        },
        409,
      );
    }
    return jsonNoStore({ ok: true, ign, coin });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not update your payout coin right now. Please try again.");
  }
}
