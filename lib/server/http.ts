import "server-only";

import { NextResponse } from "next/server";
import { UpstreamError } from "./autosell";

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
} as const;

export function jsonNoStore<T>(
  body: T,
  status = 200,
  headers: Record<string, string> = {},
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...headers },
  });
}

export function clientError(code: string, message: string, status = 400, extra: Record<string, unknown> = {}): NextResponse {
  return jsonNoStore({ ok: false, error: code, message, ...extra }, status);
}

export function tooManyRequests(message: string, retryAfter: number, code = "rate_limited"): NextResponse {
  const seconds = Math.max(1, Math.ceil(retryAfter));
  return jsonNoStore(
    { ok: false, error: code, message, retryAfter: seconds },
    429,
    { "Retry-After": String(seconds) },
  );
}

/** Converts an upstream failure into a safe browser response — never leaks credentials or internals. */
export function upstreamErrorResponse(error: unknown, fallbackMessage = "Something went wrong. Please try again."): NextResponse {
  if (error instanceof UpstreamError) {
    const passThrough = new Set([400, 404, 409, 429, 502, 503, 504]);
    const status = passThrough.has(error.status) ? error.status : 502;
    const headers: Record<string, string> = {};
    if (error.retryAfter !== null) {
      headers["Retry-After"] = String(Math.max(0, Math.ceil(error.retryAfter)));
    }
    return jsonNoStore(
      {
        ok: false,
        error: error.code,
        message: error.message,
        ...(error.retryAfter !== null ? { retryAfter: error.retryAfter } : {}),
      },
      status,
      headers,
    );
  }
  console.error("[autosell] unexpected server error:", error instanceof Error ? error.message : "unknown");
  return jsonNoStore({ ok: false, error: "server_error", message: fallbackMessage }, 500);
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;
    if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}
