import type { NextRequest } from "next/server";
import { createAccount, createSession } from "@/lib/server/auth";
import { consumeRateLimit } from "@/lib/server/db";
import { clientError, jsonNoStore, readJsonObject, tooManyRequests } from "@/lib/server/http";
import { getClientIp, mutationGuard } from "@/lib/server/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIGNUP_LIMIT = 8;
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = mutationGuard(request);
  if (blocked) return blocked;

  const ip = getClientIp(request);
  try {
    const limit = await consumeRateLimit("signup:ip", ip, SIGNUP_LIMIT, SIGNUP_WINDOW_MS);
    if (!limit.ok) {
      return tooManyRequests("Too many accounts were created from this connection. Please try again later.", limit.retryAfter);
    }
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }

  const body = await readJsonObject(request);
  if (!body) return clientError("invalid_body", "Send a JSON object with a username and password.", 400);

  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username.trim() || !password) {
    return clientError("missing_fields", "Enter a username and password.", 400);
  }

  try {
    const result = await createAccount(username, password);
    if (!result.ok || !result.account) {
      const status = result.error === "username_taken" ? 409 : 400;
      return clientError(result.error ?? "signup_failed", result.message ?? "Could not create that account.", status);
    }
    await createSession(result.account.id, request);
    return jsonNoStore({ ok: true, account: result.account }, 201);
  } catch (error) {
    console.error("[auth] signup failed:", error instanceof Error ? error.message : "unknown");
    return clientError("server_error", "Could not create your account right now. Please try again.", 500);
  }
}
