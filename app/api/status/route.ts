import type { NextRequest } from "next/server";
import { getCurrentAccount } from "@/lib/server/auth";
import { getPublicStatus } from "@/lib/server/autosell";
import { clientError, jsonNoStore, tooManyRequests, upstreamErrorResponse } from "@/lib/server/http";
import { createMemoryLimiter, getClientIp } from "@/lib/server/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const limiter = createMemoryLimiter(240, 60 * 1000);

export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  const limit = limiter.check(ip);
  if (!limit.ok) {
    return tooManyRequests("Too many status requests. Please slow down.", limit.retryAfter);
  }

  const fresh = request.nextUrl.searchParams.get("fresh") === "1";
  if (fresh) {
    // Only signed-in sellers may force a fresh upstream status check.
    let account = null;
    try {
      account = await getCurrentAccount();
    } catch {
      return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
    }
    if (!account) return clientError("unauthorized", "Sign in to refresh live rates.", 401);
  }

  try {
    const status = await getPublicStatus({ fresh });
    return jsonNoStore(status);
  } catch (error) {
    return upstreamErrorResponse(error, "Could not load the live AutoSell status.");
  }
}
