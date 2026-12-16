import type { NextRequest } from "next/server";
import { getRecentPayouts } from "@/lib/server/autosell";
import { jsonNoStore, tooManyRequests, upstreamErrorResponse } from "@/lib/server/http";
import { createMemoryLimiter, getClientIp } from "@/lib/server/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const limiter = createMemoryLimiter(120, 60 * 1000);

/** Recent real paid payouts — amounts and coins only. No usernames, IGNs or wallet addresses. */
export async function GET(request: NextRequest) {
  const limit = limiter.check(getClientIp(request));
  if (!limit.ok) {
    return tooManyRequests("Too many requests. Please slow down.", limit.retryAfter);
  }
  try {
    const payouts = await getRecentPayouts();
    return jsonNoStore({ ok: true, payouts, at: new Date().toISOString() });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not load recent payouts.");
  }
}
