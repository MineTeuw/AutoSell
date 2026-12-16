import "server-only";

import { createHash } from "node:crypto";
import type { NextResponse } from "next/server";
import { clientError } from "./http";

export const CSRF_HEADER = "x-requested-with";
export const CSRF_HEADER_VALUE = "enders-autosell";

/** Hashes the client IP so rate-limit rows and session metadata never store it in the clear. */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const candidate =
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    "unknown";
  return createHash("sha256").update(candidate).digest("hex").slice(0, 32);
}

/**
 * CSRF protection for every state-changing request.
 * 1. A custom header is required. Cross-site forms and simple requests cannot set it, and the
 *    app never enables CORS, so a browser preflight from another origin will not be allowed.
 * 2. When the browser sends Origin / Sec-Fetch-Site, they must match this site.
 */
export function mutationGuard(request: Request): NextResponse | null {
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return null;

  if (request.headers.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
    return clientError("csrf_failed", "This request could not be verified. Refresh the page and try again.", 403);
  }

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return clientError("csrf_failed", "Cross-site requests are not allowed.", 403);
  }

  const origin = request.headers.get("origin");
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      return clientError("csrf_failed", "Invalid request origin.", 403);
    }
    // Prefer the Host header the client actually connected to (works behind proxies and on
    // custom domains, where request.url may carry an internal hostname instead).
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = (forwardedHost || request.headers.get("host") || "").trim().toLowerCase();
    let requestHost: string;
    if (host) {
      requestHost = host;
    } else {
      try {
        requestHost = new URL(request.url).host.toLowerCase();
      } catch {
        return clientError("csrf_failed", "Invalid request origin.", 403);
      }
    }
    if (originHost !== requestHost) {
      return clientError("csrf_failed", "Cross-site requests are not allowed.", 403);
    }
  }

  return null;
}

/** Tiny in-memory limiter for hot unauthenticated endpoints (per server instance). */
export function createMemoryLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { windowStart: number; count: number }>();
  return {
    check(key: string): { ok: boolean; retryAfter: number } {
      const now = Date.now();
      const windowStart = Math.floor(now / windowMs) * windowMs;
      const existing = hits.get(key);
      const entry = existing && existing.windowStart === windowStart ? existing : { windowStart, count: 0 };
      entry.count += 1;
      hits.set(key, entry);
      if (hits.size > 5_000) {
        for (const [mapKey, value] of hits) {
          if (value.windowStart !== windowStart) hits.delete(mapKey);
        }
      }
      return {
        ok: entry.count <= limit,
        retryAfter: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
      };
    },
  };
}
