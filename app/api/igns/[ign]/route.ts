import type { NextRequest } from "next/server";
import { isIgnOwnedByAccount, removeIgnMapping } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import { unlinkIgn } from "@/lib/server/autosell";
import { consumeRateLimit } from "@/lib/server/db";
import { clientError, jsonNoStore, tooManyRequests, upstreamErrorResponse } from "@/lib/server/http";
import { getClientIp, mutationGuard } from "@/lib/server/security";
import { isValidIgn, normalizeIgn } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DELETE_LIMIT = 15;
const DELETE_WINDOW_MS = 10 * 60 * 1000;

/**
 * DELETE /api/igns/[ign] — unlink an IGN from the signed-in account and from AutoSell.
 * Only the account that linked the IGN can remove it.
 */
export async function DELETE(request: NextRequest, context: { params: Promise<{ ign: string }> }) {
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

  try {
    const limit = await consumeRateLimit(
      "igns:delete",
      `${account.id}:${getClientIp(request)}`,
      DELETE_LIMIT,
      DELETE_WINDOW_MS,
    );
    if (!limit.ok) {
      return tooManyRequests("Too many username changes. Please wait a few minutes and try again.", limit.retryAfter);
    }

    if (!(await isIgnOwnedByAccount(account.id, ign))) {
      return clientError("not_linked", "That username is not linked to your account.", 404);
    }

    await unlinkIgn(ign);
    await removeIgnMapping(account.id, ign);
    return jsonNoStore({ ok: true, ign });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not unlink that username right now. Please try again.");
  }
}
