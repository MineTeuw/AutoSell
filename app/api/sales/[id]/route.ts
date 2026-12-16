import type { NextRequest } from "next/server";
import { isIgnOwnedByAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import { getSaleById } from "@/lib/server/autosell";
import { clientError, jsonNoStore, upstreamErrorResponse } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/sales/[id] — one sale, only if it belongs to an IGN linked to the signed-in account. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }
  if (!account) return clientError("unauthorized", "Sign in to view your transactions.", 401);

  const { id: rawId } = await context.params;
  if (!/^\d+$/.test(rawId)) {
    return clientError("invalid_id", "Sale ID must be a number.", 400);
  }
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return clientError("invalid_id", "Sale ID must be a positive number.", 400);
  }

  try {
    const sale = await getSaleById(id);
    if (!(await isIgnOwnedByAccount(account.id, sale.ign))) {
      // Do not reveal whether a sale exists for someone else.
      return clientError("not_found", "That transaction could not be found.", 404);
    }
    return jsonNoStore({ ok: true, sale });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not load that transaction right now. Please try again.");
  }
}
