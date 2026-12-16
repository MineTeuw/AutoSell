import type { Coin } from "./types";

/** Minecraft Java usernames: 3–16 characters, letters, numbers and underscores. */
export const IGN_REGEX = /^[A-Za-z0-9_]{3,16}$/;

export function normalizeIgn(value: string): string {
  return value.trim();
}

export function isValidIgn(value: string): boolean {
  return IGN_REGEX.test(normalizeIgn(value));
}

export function ignError(value: string): string | null {
  const ign = normalizeIgn(value);
  if (!ign) return "Enter your Minecraft username.";
  if (ign.length < 3) return "Minecraft usernames are at least 3 characters long.";
  if (ign.length > 16) return "Minecraft usernames are at most 16 characters long.";
  if (!IGN_REGEX.test(ign)) return "Use only letters, numbers and underscores — no spaces.";
  return null;
}

export function parseCoin(value: unknown): Coin | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  if (upper === "LTC" || upper === "SOL") return upper;
  return null;
}

export function normalizeCoinString(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}
