import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { AUTOBUY_BUYER_COOKIE } from "../constants";
import { kvGet, kvSet } from "./db";

/**
 * AutoBuy order ownership records.
 *
 * AutoBuy lets the holder of the API key read ANY order by ID, so the website must never
 * proxy an order unless the requester created it:
 *  - signed-in visitors own their orders through their account ID;
 *  - signed-out visitors get an httpOnly random buyer token (only its SHA-256 hash is stored).
 *
 * Only the order ID is stored — never the API key, addresses or payment details.
 */

const OWNER_PREFIX = "eas:autobuy:order:";
const OWNER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BUYER_COOKIE_MAX_AGE_S = 30 * 24 * 60 * 60;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export interface AutoBuyOrderOwnerRecord {
  accountId: string | null;
  buyerHash: string | null;
  ign: string;
  createdAt: string;
}

function ownerKey(orderId: string): string {
  return `${OWNER_PREFIX}${orderId}`;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function buyerCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: BUYER_COOKIE_MAX_AGE_S,
  };
}

/** Reads the anonymous buyer cookie (if any). Never creates one. */
export async function readBuyerToken(): Promise<string | null> {
  try {
    const jar = await cookies();
    const value = jar.get(AUTOBUY_BUYER_COOKIE)?.value;
    return value && TOKEN_PATTERN.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** Reads the anonymous buyer cookie, creating a fresh httpOnly token when missing. */
export async function getOrCreateBuyerToken(): Promise<string> {
  const existing = await readBuyerToken();
  if (existing) return existing;

  const token = randomBytes(32).toString("base64url");
  const jar = await cookies();
  jar.set(AUTOBUY_BUYER_COOKIE, token, buyerCookieOptions());
  return token;
}

export function buyerTokenHash(token: string): string {
  return hashToken(token);
}

export async function bindAutoBuyOrderOwner(
  orderId: string,
  owner: { accountId: string | null; buyerHash: string | null; ign: string },
): Promise<void> {
  const record: AutoBuyOrderOwnerRecord = {
    accountId: owner.accountId,
    buyerHash: owner.buyerHash,
    ign: owner.ign,
    createdAt: new Date().toISOString(),
  };
  await kvSet(ownerKey(orderId), record, { px: OWNER_TTL_MS });
}

export interface AutoBuyOrderAccess {
  allowed: boolean;
  /** Stable, non-reversible key for per-owner rate limiting. Null when access is denied. */
  rateKey: string | null;
}

/**
 * Checks whether the current visitor owns an AutoBuy order.
 * A signed-in visitor may read their account's orders; an anonymous visitor may read the
 * orders created with their httpOnly buyer cookie. Everything else is denied without
 * contacting AutoBuy, so a guessed order ID reveals nothing.
 */
export async function checkAutoBuyOrderAccess(
  orderId: string,
  accountId: string | null,
): Promise<AutoBuyOrderAccess> {
  const record = await kvGet<AutoBuyOrderOwnerRecord>(ownerKey(orderId));
  if (!record) return { allowed: false, rateKey: null };

  if (accountId && record.accountId && record.accountId === accountId) {
    return { allowed: true, rateKey: `account:${accountId}` };
  }

  const buyerToken = await readBuyerToken();
  if (buyerToken && record.buyerHash) {
    const hash = hashToken(buyerToken);
    if (hash === record.buyerHash) {
      return { allowed: true, rateKey: `buyer:${hash.slice(0, 24)}` };
    }
  }

  return { allowed: false, rateKey: null };
}
