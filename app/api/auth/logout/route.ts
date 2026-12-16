import type { NextRequest } from "next/server";
import { destroyCurrentSession } from "@/lib/server/auth";
import { clientError, jsonNoStore } from "@/lib/server/http";
import { mutationGuard } from "@/lib/server/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const blocked = mutationGuard(request);
  if (blocked) return blocked;
  try {
    await destroyCurrentSession();
    return jsonNoStore({ ok: true });
  } catch {
    return clientError("server_error", "Could not sign out right now. Please try again.", 500);
  }
}
