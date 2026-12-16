import type { RegistrationOutcome, VerificationInfo } from "./types";

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function normalizeExpiry(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) {
    const time = Date.parse(value);
    if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const ms = value < 10_000_000_000 ? value * 1000 : value;
    return new Date(ms).toISOString();
  }
  return null;
}

/** Accepts either the docs' `{code,payTo,command,expiresInSec}` or an already-wrapped object. */
export function normalizeVerification(raw: unknown): VerificationInfo | null {
  const outer = asRecord(raw);
  const inner = outer.verification !== undefined ? asRecord(outer.verification) : outer;
  if (!inner || Object.keys(inner).length === 0) return null;

  const code =
    typeof inner.code === "string" || typeof inner.code === "number" ? String(inner.code).trim() : "";
  const payTo = typeof inner.payTo === "string" && inner.payTo.trim() ? inner.payTo.trim() : null;
  let command = typeof inner.command === "string" ? inner.command.trim() : "";
  if (!command && payTo && code) command = `/pay ${payTo} ${code}`;
  if (!command || !code) return null;

  const parsedSec = Number(inner.expiresInSec);
  const expiresInSec = Number.isFinite(parsedSec) && parsedSec > 0 ? Math.floor(parsedSec) : 1800;

  return {
    code,
    payTo,
    command,
    expiresInSec,
    expiresAt: normalizeExpiry(inner.expiresAt),
  };
}

/**
 * The API can return registration results in a few shapes (top-level or inside `results`).
 * This normalizes them so the UI can react safely. A "registered" outcome is ALWAYS followed
 * by a fresh GET /igns lookup that confirms the desired wallet address before selling.
 */
export function parseRegistrationOutcome(payload: unknown, targetIgn: string): RegistrationOutcome {
  const top = asRecord(payload);
  const results = Array.isArray(top.results) ? top.results.map(asRecord) : [];

  const findCandidate = (): Record<string, unknown> => {
    if (results.length === 0) return top;
    const matching = results.find(
      (r) => typeof r.ign === "string" && r.ign.toLowerCase() === targetIgn.toLowerCase(),
    );
    return matching ?? results[0] ?? top;
  };

  const candidate = findCandidate();

  // Verification can be top-level or nested in the matching result.
  const verificationCandidates: unknown[] = [
    top.status === "verification_required" ? top : null,
    top.verification ?? null,
    candidate.status === "verification_required" ? candidate : null,
    candidate.verification ?? null,
  ];
  for (const value of verificationCandidates) {
    if (!value) continue;
    const verification = normalizeVerification(value);
    if (verification) return { kind: "verification_required", verification };
  }

  const topError = typeof top.error === "string" ? top.error : null;
  const candidateError = typeof candidate.error === "string" ? candidate.error : null;
  const anyResultError = results.find((r) => r.status === "error" || r.error);
  if (candidate.status === "error" || candidateError || top.ok === false || (!candidate.status && anyResultError)) {
    const err = anyResultError ?? candidate;
    const code = String(err.error ?? topError ?? "registration_failed");
    const message = String(
      err.message ??
        top.message ??
        "AutoSell could not link that IGN and wallet. Check the details and try again.",
    );
    return { kind: "error", code, message };
  }

  if (
    candidate.status === "registered" ||
    candidate.status === "already_registered" ||
    candidate.status === "updated" ||
    candidate.status === "linked" ||
    (typeof candidate.status === "string" && candidate.status.length > 0) ||
    top.ok === true
  ) {
    return { kind: "registered", ign: targetIgn };
  }

  return {
    kind: "error",
    code: "unexpected_response",
    message:
      typeof top.message === "string" && top.message
        ? top.message
        : "AutoSell returned an unexpected response. Check your IGN in step 3 and try again.",
  };
}
