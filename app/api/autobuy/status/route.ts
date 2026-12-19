import type { NextRequest } from "next/server";
import { getAutoBuyStatus } from "@/lib/server/autobuy";
import { autobuyErrorResponse } from "@/lib/server/autobuy";
import { jsonNoStore, tooManyRequests } from "@/lib/server/http";
import { createMemoryLimiter, getClientIp } from "@/lib/server/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Protects the shared upstream AutoBuy limit (~120 calls/min) together with the 3s server cache.
const limiter = createMemoryLimiter(90, 60 * 1000);

/** GET /api/autobuy/status — sanitized live AutoBuy selling status. Never includes the API key. */
export async function GET(request: NextRequest) {
  const limit = limiter.check(getClientIp(request));
  if (!limit.ok) {
    return tooManyRequests("Too many Quick Buy status requests. Please slow down.", limit.retryAfter);
  }

  try {
    const status = await getAutoBuyStatus();
    return jsonNoStore(status);
  } catch (error) {
    return autobuyErrorResponse(error, "Could not load the live Quick Buy status.");
  }
}
