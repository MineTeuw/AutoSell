import "server-only";

import { addressesEqual } from "../addresses";
import type { Coin, LinkedIgn } from "../types";
import { kvDel, kvGet, kvSAdd, kvSMembers, kvSRem, kvSet } from "./db";
import { getAllLinkedIgns, getSalesByIgnSince, lookupIgn } from "./autosell";

export type ClaimMode = "upstream_code" | "payment";

export interface IgnClaim {
  accountId: string;
  ign: string;
  ignLower: string;
  coin: Coin;
  address: string;
  createdAt: string;
  expiresAt: string;
  /**
   * upstream_code: AutoSell required its own verification payment code (IGN already known upstream).
   * payment: fresh registration on AutoSell; the account must make a payment from the IGN first.
   */
  mode: ClaimMode;
  /** Only for payment claims: every sale id above this baseline counts as the linking payment. */
  baselineSaleId?: number | null;
}

export interface IgnMapping {
  accountId: string;
  ign: string;
  ignLower: string;
  createdAt: string;
}

const ignKey = (ignLower: string) => `eas:ign:${ignLower}`;
const accountIgnsKey = (accountId: string) => `eas:account:igns:${accountId}`;
const claimKey = (accountId: string, ignLower: string) => `eas:claim:${accountId}:${ignLower}`;

export async function getMappingByIgn(ign: string): Promise<IgnMapping | null> {
  const mapping = await kvGet<IgnMapping>(ignKey(ign.toLowerCase()));
  if (!mapping || typeof mapping.accountId !== "string") return null;
  return mapping;
}

export async function isIgnOwnedByAccount(accountId: string, ign: string): Promise<boolean> {
  const mapping = await getMappingByIgn(ign);
  return mapping !== null && mapping.accountId === accountId;
}

export async function getAccountIgnLowerNames(accountId: string): Promise<string[]> {
  return kvSMembers(accountIgnsKey(accountId));
}

/** Lists the account's linked IGNs with their live wallet records from AutoSell. */
export async function listLinkedIgnsForAccount(accountId: string): Promise<LinkedIgn[]> {
  const names = await getAccountIgnLowerNames(accountId);
  if (names.length === 0) return [];
  const owned = new Set(names);
  const all = await getAllLinkedIgns();
  return all
    .filter((record) => owned.has(record.ign.toLowerCase()))
    .sort((a, b) => a.ign.localeCompare(b.ign));
}

export async function getActiveClaim(accountId: string, ign: string): Promise<IgnClaim | null> {
  const ignLower = ign.toLowerCase();
  const key = claimKey(accountId, ignLower);
  const claim = await kvGet<IgnClaim>(key);
  if (!claim) return null;
  const expiresAt = String(claim.expiresAt ?? "");
  if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()) {
    await kvDel(key);
    return null;
  }
  return {
    accountId,
    ign: String(claim.ign ?? ign),
    ignLower,
    coin: String(claim.coin).toUpperCase() === "SOL" ? "SOL" : "LTC",
    address: String(claim.address),
    createdAt: String(claim.createdAt),
    expiresAt,
    mode: claim.mode === "payment" ? "payment" : "upstream_code",
    baselineSaleId:
      typeof claim.baselineSaleId === "number" && Number.isFinite(claim.baselineSaleId)
        ? Math.max(0, Math.floor(claim.baselineSaleId))
        : null,
  };
}

export interface SaveClaimInput {
  accountId: string;
  ign: string;
  coin: Coin;
  address: string;
  mode: ClaimMode;
  expiresAt: string;
  baselineSaleId?: number | null;
}

export async function saveClaim(input: SaveClaimInput): Promise<IgnClaim> {
  const now = Date.now();
  const expiresMs = Date.parse(input.expiresAt);
  const ttlMs = Number.isFinite(expiresMs) ? expiresMs - now : 30 * 60 * 1000;
  const ignLower = input.ign.toLowerCase();
  const claim: IgnClaim = {
    accountId: input.accountId,
    ign: input.ign,
    ignLower,
    coin: input.coin,
    address: input.address,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + Math.max(60_000, ttlMs)).toISOString(),
    mode: input.mode,
    baselineSaleId:
      input.mode === "payment"
        ? Math.max(0, Math.floor(Number(input.baselineSaleId) || 0))
        : null,
  };
  await kvSet(claimKey(input.accountId, ignLower), claim, { px: Math.max(60_000, ttlMs) });
  return claim;
}

export async function deleteClaim(accountId: string, ign: string): Promise<void> {
  await kvDel(claimKey(accountId, ign.toLowerCase()));
}

/**
 * Creates the account ↔ IGN mapping. Returns "conflict" when another account already owns the IGN.
 * Linking is idempotent for the same account.
 */
export async function linkIgnToAccount(
  accountId: string,
  ign: string,
): Promise<{ ok: true } | { ok: false; reason: "conflict" }> {
  const ignLower = ign.toLowerCase();
  const key = ignKey(ignLower);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const mapping: IgnMapping = {
      accountId,
      ign,
      ignLower,
      createdAt: new Date().toISOString(),
    };
    // SET NX makes the IGN claim atomic across concurrent requests / serverless instances.
    const created = await kvSet(key, mapping, { nx: true });
    if (created) {
      await kvSAdd(accountIgnsKey(accountId), ignLower);
      await deleteClaim(accountId, ign);
      return { ok: true };
    }
    const existing = await getMappingByIgn(ign);
    if (existing) {
      if (existing.accountId !== accountId) return { ok: false, reason: "conflict" };
      await kvSAdd(accountIgnsKey(accountId), ignLower);
      await deleteClaim(accountId, ign);
      return { ok: true };
    }
    // The key disappeared between SET NX and GET (e.g. concurrent unlink); try once more.
  }
  return { ok: false, reason: "conflict" };
}

export async function removeIgnMapping(accountId: string, ign: string): Promise<void> {
  const ignLower = ign.toLowerCase();
  const existing = await getMappingByIgn(ign);
  if (existing && existing.accountId === accountId) {
    await kvDel(ignKey(ignLower));
  }
  await kvSRem(accountIgnsKey(accountId), ignLower);
  await deleteClaim(accountId, ign);
}

const HIDDEN_LOOKUP = {
  ok: true as const,
  registered: false,
  record: null,
  pending: null,
};

function walletMatchesClaim(claim: IgnClaim, record: LinkedIgn | null | undefined): boolean {
  if (!record) return false;
  const wallet = record.addresses?.[claim.coin] ?? record.payoutAddress ?? null;
  return addressesEqual(claim.coin, wallet, claim.address);
}

/**
 * For payment claims: did at least one payment (sale) from this IGN arrive after the linking request?
 */
async function hasPaymentSince(ign: string, baselineSaleId: number): Promise<boolean> {
  const since = Math.max(0, Math.floor(baselineSaleId));
  const sales = await getSalesByIgnSince(ign, since, 25);
  return sales.some((sale) => sale.id > since && sale.amountRaw > 0);
}

/**
 * Looks up an IGN for the current account.
 * - If the account owns it, returns the full wallet record.
 * - If a claim exists, links the IGN only once its condition is met:
 *     · upstream_code: AutoSell now shows the claimed wallet after the verification code payment.
 *     · payment: a payment from this IGN was seen AND AutoSell still shows the claimed wallet.
 * - Otherwise hides wallet addresses and only reports the (non-sensitive) state.
 */
export async function lookupIgnForAccount(
  accountId: string,
  ign: string,
): Promise<{
  lookup: Awaited<ReturnType<typeof lookupIgn>>;
  claim: IgnClaim | null;
  claimMatched: boolean;
  linkedNow: boolean;
}> {
  const mapping = await getMappingByIgn(ign);
  const owned = mapping !== null && mapping.accountId === accountId;
  const claim = await getActiveClaim(accountId, ign);

  if (owned) {
    const lookup = await lookupIgn(ign);
    if (claim && walletMatchesClaim(claim, lookup.record)) {
      // A wallet edit that needed a code payment just landed upstream.
      await deleteClaim(accountId, ign);
    }
    return { lookup, claim: null, claimMatched: true, linkedNow: false };
  }

  if (!claim) {
    const lookup = await lookupIgn(ign);
    return {
      lookup: { ...lookup, record: null, pending: null },
      claim: null,
      claimMatched: false,
      linkedNow: false,
    };
  }

  if (claim.mode === "payment") {
    const paid = await hasPaymentSince(ign, claim.baselineSaleId ?? 0);
    if (!paid) {
      // Nothing to confirm yet — skip the upstream /igns call so polling stays light.
      return {
        lookup: { ...HIDDEN_LOOKUP, at: new Date().toISOString() },
        claim,
        claimMatched: false,
        linkedNow: false,
      };
    }
    const lookup = await lookupIgn(ign);
    if (walletMatchesClaim(claim, lookup.record) && lookup.record) {
      const linked = await linkIgnToAccount(accountId, lookup.record.ign);
      if (linked.ok) {
        return { lookup, claim: null, claimMatched: true, linkedNow: true };
      }
    }
    // Payment seen but the upstream wallet no longer matches (or another account won the link).
    return {
      lookup: { ...lookup, record: null, pending: lookup.pending },
      claim,
      claimMatched: false,
      linkedNow: false,
    };
  }

  // Claim mode "upstream_code"
  const lookup = await lookupIgn(ign);
  if (lookup.record && walletMatchesClaim(claim, lookup.record)) {
    const linked = await linkIgnToAccount(accountId, lookup.record.ign);
    if (linked.ok) {
      return { lookup, claim: null, claimMatched: true, linkedNow: true };
    }
  }
  return {
    lookup: { ...lookup, record: null, pending: lookup.pending },
    claim,
    claimMatched: false,
    linkedNow: false,
  };
}
