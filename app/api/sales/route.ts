import type { NextRequest } from "next/server";
import { getAccountIgnLowerNames } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import { getRecentSales, getSalesByIgn, pollSalesSince } from "@/lib/server/autosell";
import { clientError, jsonNoStore, upstreamErrorResponse } from "@/lib/server/http";
import { isValidIgn, normalizeIgn, parseCoin } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/sales — private sales data for the signed-in account only.
 *   ?ign=Name&since=<id>  → live tracker polling for one linked IGN (filtered server-side)
 *   ?ign=Name             → one linked IGN's sales history
 *   ?limit=20             → recent sales across all linked IGNs
 * Unlinked IGNs are never returned, and `since` without `ign` is rejected.
 */
export async function GET(request: NextRequest) {
  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }
  if (!account) return clientError("unauthorized", "Sign in to view your transactions.", 401);

  const params = request.nextUrl.searchParams;
  const rawIgn = params.get("ign");
  const rawSince = params.get("since");
  const rawLimit = params.get("limit");
  const rawCoin = params.get("coin");

  const coin = rawCoin ? parseCoin(rawCoin) : null;
  if (rawCoin && !coin) {
    return clientError("invalid_coin", "Coin must be either LTC or SOL.", 400);
  }

  try {
    const owned = new Set(await getAccountIgnLowerNames(account.id));

    if (rawIgn !== null) {
      const ign = normalizeIgn(rawIgn);
      if (!isValidIgn(ign)) {
        return clientError("invalid_ign", "Enter a valid Minecraft username (3–16 letters, numbers or underscores).", 400);
      }
      if (!owned.has(ign.toLowerCase())) {
        return clientError("not_linked", "That username is not linked to your account.", 404);
      }

      if (rawSince !== null) {
        if (!/^\d+$/.test(rawSince)) {
          return clientError("invalid_since", "The since value must be a positive sale ID.", 400);
        }
        const since = Number(rawSince);
        if (!Number.isSafeInteger(since) || since < 0) {
          return clientError("invalid_since", "The since value must be a positive sale ID.", 400);
        }
        const result = await pollSalesSince(ign, since);
        const sales = coin ? result.sales.filter((sale) => sale.coin.toUpperCase() === coin) : result.sales;
        return jsonNoStore({ ...result, sales });
      }

      let limit = 25;
      if (rawLimit !== null) {
        if (!/^\d+$/.test(rawLimit)) {
          return clientError("invalid_limit", "Limit must be a number between 1 and 50.", 400);
        }
        limit = Math.min(50, Math.max(1, Number(rawLimit)));
      }
      const result = await getSalesByIgn(ign, limit);
      const sales = coin ? result.sales.filter((sale) => sale.coin.toUpperCase() === coin) : result.sales;
      return jsonNoStore({ ok: true, sales });
    }

    if (rawSince !== null) {
      return clientError("ign_required", "An IGN is required when tracking sales with since.", 400);
    }

    let limit = 20;
    if (rawLimit !== null) {
      if (!/^\d+$/.test(rawLimit)) {
        return clientError("invalid_limit", "Limit must be a number between 1 and 50.", 400);
      }
      limit = Math.min(50, Math.max(1, Number(rawLimit)));
    }
    if (owned.size === 0) return jsonNoStore({ ok: true, sales: [] });

    const recent = await getRecentSales(50);
    const sales = recent.sales
      .filter((sale) => owned.has(sale.ign.toLowerCase()))
      .filter((sale) => (coin ? sale.coin.toUpperCase() === coin : true))
      .slice(0, limit);
    return jsonNoStore({ ok: true, sales });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not load your transactions right now. Please try again.");
  }
}
