import type { NextRequest } from "next/server";
import { authenticateAccount, createSession } from "@/lib/server/auth";
import { consumeRateLimit } from "@/lib/server/db";
import { clientError, jsonNoStore, readJsonObject, tooManyRequests } from "@/lib/server/http";
import { getClientIp, mutationGuard } from "@/lib/server/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOGIN_LIMIT = 20;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = mutationGuard(request);
  if (blocked) return blocked;

  const ip = getClientIp(request);
  try {
    const limit = await consumeRateLimit("login:ip", ip, LOGIN_LIMIT, LOGIN_WINDOW_MS);
    if (!limit.ok) {
      return tooManyRequests("Too many sign-in attempts. Please wait a few minutes and try again.", limit.retryAfter);
    }
  } catch {
    return clientError("server_error", "Sign in is temporarily unavailable. Please try again.", 503);
  }

  const body = await readJsonObject(request);
  if (!body) return clientError("invalid_body", "Send a JSON object with a username and password.", 400);

  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username.trim() || !password) {
    return clientError("missing_fields", "Enter your username and password.", 400);
  }

  try {
    const result = await authenticateAccount(username, password);
    if (!result.ok || !result.account) {
      if (result.error === "account_locked" && result.retryAfter) {
        return tooManyRequests(
          result.message ?? "Too many sign-in attempts. Please wait a few minutes and try again.",
          result.retryAfter,
          "account_locked",
        );
      }
      return clientError("invalid_credentials", result.message ?? "Invalid username or password.", 401);
    }
    await createSession(result.account.id, request);
    return jsonNoStore({ ok: true, account: result.account });
  } catch (error) {
    console.error("[auth] login failed:", error instanceof Error ? error.message : "unknown");
    return clientError("server_error", "Could not sign in right now. Please try again.", 500);
  }
}
