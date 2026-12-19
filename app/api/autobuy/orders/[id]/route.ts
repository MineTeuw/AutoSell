import type { NextRequest } from "next/server";
import { getAutoBuyOrder, isValidAutoBuyOrderId } from "@/lib/server/autobuy";
import { autobuyErrorResponse } from "@/lib/server/autobuy";
import { checkAutoBuyOrderAccess } from "@/lib/server/autobuy-owners";
import { getCurrentAccount } from "@/lib/server/auth";
import { consumeRateLimit } from "@/lib/server/db";
import { clientError, jsonNoStore, tooManyRequests } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notFound() {
  // Same response for a missing order and someone else's order — never reveals existence.
  return clientError("order_not_found", "That order could not be found.", 404);
}

/**
 * GET /api/autobuy/orders/[id] — poll one AutoBuy invoice.
 * Only the account or anonymous buyer token that created the order may read it.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!id || !isValidAutoBuyOrderId(id)) return notFound();

  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }

  let access;
  try {
    access = await checkAutoBuyOrderAccess(id, account?.id ?? null);
  } catch {
    return clientError("server_error", "Quick Buy is temporarily unavailable. Please try again.", 503);
  }
  if (!access.allowed || !access.rateKey) return notFound();

  try {
    const limit = await consumeRateLimit("autobuy:order", access.rateKey, 120, 60_000);
    if (!limit.ok) {
      return tooManyRequests("You are checking this order too quickly. Please wait a moment.", limit.retryAfter);
    }
  } catch {
    return clientError("server_error", "Quick Buy is temporarily unavailable. Please try again.", 503);
  }

  try {
    const order = await getAutoBuyOrder(id);
    return jsonNoStore({ ok: true, order, serverNow: new Date().toISOString() });
  } catch (error) {
    return autobuyErrorResponse(error, "Could not check that order right now. Please try again.");
  }
}
