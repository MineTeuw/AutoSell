import type { NextRequest } from "next/server";
import { getSaleAvailability } from "@/lib/autosell";
import { addressesEqual, validateWalletAddress } from "@/lib/addresses";
import { parseAmountInput } from "@/lib/amount";
import { formatRawCompact } from "@/lib/format";
import { parseRegistrationOutcome } from "@/lib/verification";
import type { Coin, PaymentVerificationInfo } from "@/lib/types";
import {
  getActiveClaim,
  getMappingByIgn,
  linkIgnToAccount,
  listLinkedIgnsForAccount,
  lookupIgnForAccount,
  saveClaim,
} from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import { getLatestSaleId, getPublicStatus, lookupIgn, registerIgns } from "@/lib/server/autosell";
import { consumeRateLimit } from "@/lib/server/db";
import { clientError, jsonNoStore, readJsonObject, tooManyRequests, upstreamErrorResponse } from "@/lib/server/http";
import { getClientIp, mutationGuard } from "@/lib/server/security";
import { isValidIgn, normalizeIgn, parseCoin } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IGN_WRITE_LIMIT = 15;
const IGN_WRITE_WINDOW_MS = 10 * 60 * 1000;
const IGN_LOOKUP_LIMIT = 40;
const IGN_LOOKUP_WINDOW_MS = 60 * 1000;
const PAYMENT_CLAIM_TTL_MS = 30 * 60 * 1000;

/** GET /api/igns — list the signed-in account's linked IGNs. */
async function listIgns(accountId: string) {
  try {
    const igns = await listLinkedIgnsForAccount(accountId);
    return jsonNoStore({ ok: true, igns, at: new Date().toISOString() });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not load your linked usernames right now. Please try again.");
  }
}

export async function GET(request: NextRequest) {
  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }
  if (!account) return clientError("unauthorized", "Sign in to manage your linked usernames.", 401);

  const rawIgn = request.nextUrl.searchParams.get("ign");
  if (rawIgn === null) return listIgns(account.id);

  const ign = normalizeIgn(rawIgn);
  if (!isValidIgn(ign)) {
    return clientError("invalid_ign", "Enter a valid Minecraft username (3–16 letters, numbers or underscores).", 400);
  }

  try {
    const limit = await consumeRateLimit(
      "igns:lookup",
      `${account.id}:${getClientIp(request)}`,
      IGN_LOOKUP_LIMIT,
      IGN_LOOKUP_WINDOW_MS,
    );
    if (!limit.ok) {
      return tooManyRequests("Too many username checks. Please wait a moment and try again.", limit.retryAfter);
    }
    const result = await lookupIgnForAccount(account.id, ign);
    return jsonNoStore({
      ok: true,
      registered: result.lookup.registered,
      record: result.lookup.record,
      pending: result.lookup.pending,
      claimPending: Boolean(result.claim) || result.claimMatched,
      linkedNow: result.linkedNow,
      at: new Date().toISOString(),
    });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not check that username right now. Please try again.");
  }
}

/** POST /api/igns — link or update an IGN's payout wallets through AutoSell. */
export async function POST(request: NextRequest) {
  const blocked = mutationGuard(request);
  if (blocked) return blocked;

  let account;
  try {
    account = await getCurrentAccount();
  } catch {
    return clientError("server_error", "Accounts are temporarily unavailable. Please try again.", 503);
  }
  if (!account) return clientError("unauthorized", "Sign in to manage your linked usernames.", 401);

  const ip = getClientIp(request);
  try {
    const limit = await consumeRateLimit("igns:write", `${account.id}:${ip}`, IGN_WRITE_LIMIT, IGN_WRITE_WINDOW_MS);
    if (!limit.ok) {
      return tooManyRequests("Too many username changes. Please wait a few minutes and try again.", limit.retryAfter);
    }
  } catch {
    return clientError("server_error", "Usernames are temporarily unavailable. Please try again.", 503);
  }

  const body = await readJsonObject(request);
  if (!body) return clientError("invalid_body", "Send a JSON object with your IGN and payout address.", 400);

  const ign = normalizeIgn(typeof body.ign === "string" ? body.ign : "");
  if (!isValidIgn(ign)) {
    return clientError("invalid_ign", "Enter a valid Minecraft username (3–16 letters, numbers or underscores).", 400);
  }

  const addresses: Partial<Record<Coin, string>> = {};
  for (const coin of ["LTC", "SOL"] as const) {
    const key = coin === "LTC" ? "ltc" : "sol";
    const rawAddress = body[key];
    if (rawAddress === undefined || rawAddress === null || rawAddress === "") continue;
    if (typeof rawAddress !== "string") {
      return clientError("invalid_address", `Enter a valid ${coin} wallet address.`, 400);
    }
    const validation = await validateWalletAddress(coin, rawAddress);
    if (!validation.valid) {
      return clientError("invalid_address", validation.error ?? `Enter a valid ${coin} wallet address.`, 400);
    }
    addresses[coin] = validation.normalized;
  }
  if (!addresses.LTC && !addresses.SOL) {
    return clientError("no_address", "Add a Litecoin (LTC) or Solana (SOL) payout address.", 400);
  }

  let coin: Coin | null = null;
  if (body.coin !== undefined) {
    coin = parseCoin(body.coin);
    if (!coin) return clientError("invalid_coin", "Coin must be either LTC or SOL.", 400);
  } else {
    coin = addresses.LTC ? "LTC" : "SOL";
  }
  const selectedAddress = addresses[coin];
  if (!selectedAddress) {
    return clientError(
      "missing_coin_address",
      `Add a ${coin === "LTC" ? "Litecoin (LTC)" : "Solana (SOL)"} address for the coin you selected.`,
      400,
    );
  }

  try {
    const existingMapping = await getMappingByIgn(ign);
    if (existingMapping && existingMapping.accountId !== account.id) {
      return clientError("ign_taken", "That username is already linked to another account.", 409);
    }
    const isOwnedEdit = existingMapping !== null && existingMapping.accountId === account.id;

    // Linking a NEW username always requires an in-game payment first. Only start the flow while
    // AutoSell is actually buying the chosen coin, so the payment instruction is valid and safe.
    let paymentQuote: { payTo: string; amountRaw: number } | null = null;
    if (!isOwnedEdit) {
      const status = await getPublicStatus({ fresh: true });
      const availability = getSaleAvailability(status, coin);
      if (!availability.ok) {
        return jsonNoStore(
          {
            ok: false,
            error: "not_buying",
            buying: false,
            reason: availability.reason,
            message: `Linking a new username requires a payment from it first, and AutoSell isn't buying ${coin} right now. ${availability.message}`,
          },
          409,
        );
      }
      const payTo = availability.payTo?.trim() || status.payTo?.trim() || "";
      if (!payTo) {
        return clientError(
          "payment_unavailable",
          "AutoSell didn't return a payment address, so linking is temporarily unavailable. Please try again shortly.",
          502,
        );
      }

      // The user chooses how much to sell as their linking payment. Validate it against the
      // live limits from the fresh status check; omitted amounts fall back to the minimum.
      const minRaw = Math.max(1, Math.floor(availability.minRaw));
      const maxRaw = Math.max(minRaw, Math.floor(availability.maxRaw));
      let amountRaw = minRaw;
      const rawAmount = body.amount;
      if (rawAmount !== undefined && rawAmount !== null && rawAmount !== "") {
        if (typeof rawAmount === "number") {
          if (!Number.isSafeInteger(rawAmount) || rawAmount <= 0) {
            return clientError("invalid_amount", "Enter a valid whole number of coins for the linking payment.", 400);
          }
          amountRaw = rawAmount;
        } else if (typeof rawAmount === "string") {
          const parsed = parseAmountInput(rawAmount);
          if (!parsed.ok) {
            return clientError(
              "invalid_amount",
              rawAmount.trim()
                ? parsed.error
                : "Enter how many DonutSMP coins you want to pay to link your account.",
              400,
            );
          }
          amountRaw = parsed.raw;
        } else {
          return clientError("invalid_amount", "Enter a valid whole number of coins for the linking payment.", 400);
        }
      }
      if (amountRaw < minRaw) {
        return clientError(
          "amount_below_minimum",
          `Linking payment must be at least the live minimum of ${formatRawCompact(minRaw)} coins.`,
          400,
          { minRaw, maxRaw },
        );
      }
      if (amountRaw > maxRaw) {
        return clientError(
          "amount_above_maximum",
          `Linking payment can be at most the live per-payment maximum of ${formatRawCompact(maxRaw)} coins.`,
          400,
          { minRaw, maxRaw },
        );
      }
      paymentQuote = { payTo, amountRaw };
    }

    const payload: Record<string, string> = { ign, coin: coin.toLowerCase() };
    if (addresses.LTC) payload.ltc = addresses.LTC;
    if (addresses.SOL) payload.sol = addresses.SOL;

    const rawResponse = await registerIgns(payload);
    const outcome = parseRegistrationOutcome(rawResponse, ign);

    if (outcome.kind === "error") {
      return clientError(outcome.code, outcome.message, 400);
    }

    if (outcome.kind === "verification_required") {
      const info = outcome.verification;
      const parsed = info.expiresAt ? Date.parse(info.expiresAt) : NaN;
      const expiresAt =
        Number.isFinite(parsed) && parsed > Date.now()
          ? new Date(parsed).toISOString()
          : new Date(Date.now() + info.expiresInSec * 1000).toISOString();
      await saveClaim({
        accountId: account.id,
        ign,
        coin,
        address: selectedAddress,
        mode: "upstream_code",
        expiresAt,
      });
      return jsonNoStore({ ok: true, status: "verification_required", verification: info });
    }

    // Upstream said registered. Never trust it blindly: confirm the wallet first.
    const fresh = await lookupIgn(ign);
    const confirmed = fresh.record
      ? addressesEqual(coin, fresh.record.addresses?.[coin] ?? fresh.record.payoutAddress, selectedAddress)
      : false;
    if (!fresh.record || !confirmed) {
      // A pending verification might still be required; surface the code when available.
      const pendingCode = fresh.pending?.code ?? "";
      if (pendingCode && fresh.pending?.payTo) {
        const parsed = fresh.pending.expiresAt ? Date.parse(fresh.pending.expiresAt) : NaN;
        const expiresAt =
          Number.isFinite(parsed) && parsed > Date.now()
            ? new Date(parsed).toISOString()
            : new Date(Date.now() + PAYMENT_CLAIM_TTL_MS).toISOString();
        await saveClaim({
          accountId: account.id,
          ign,
          coin,
          address: selectedAddress,
          mode: "upstream_code",
          expiresAt,
        });
        return jsonNoStore({
          ok: true,
          status: "verification_required",
          verification: {
            code: pendingCode,
            payTo: fresh.pending.payTo,
            command: `/pay ${fresh.pending.payTo} ${pendingCode}`,
            expiresInSec: Math.max(60, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000)),
            expiresAt,
          },
        });
      }
      return clientError(
        "not_confirmed",
        "AutoSell accepted the request, but the wallet isn't confirmed yet. Please try again.",
        409,
      );
    }

    // Updating wallets for a username this account already owns needs no extra payment.
    if (isOwnedEdit) {
      const linked = await linkIgnToAccount(account.id, fresh.record.ign);
      if (!linked.ok) {
        return clientError("ign_taken", "That username is already linked to another account.", 409);
      }
      return jsonNoStore({ ok: true, status: "registered", ign: fresh.record.ign, record: fresh.record });
    }

    // New link: AutoSell has saved the wallet, but the username is NOT linked to this account yet.
    // The account must make an in-game payment from the username first.
    if (!paymentQuote) {
      return clientError("payment_unavailable", "Linking requires an in-game payment. Please try again.", 503);
    }
    const latestSaleId = await getLatestSaleId();
    const previousClaim = await getActiveClaim(account.id, ign);
    let baselineSaleId = latestSaleId;
    if (
      previousClaim &&
      previousClaim.mode === "payment" &&
      previousClaim.coin === coin &&
      addressesEqual(coin, previousClaim.address, selectedAddress) &&
      typeof previousClaim.baselineSaleId === "number"
    ) {
      // Re-submitting the same request keeps the earlier baseline so an already-sent payment still counts.
      baselineSaleId = Math.min(previousClaim.baselineSaleId, latestSaleId);
    }

    const now = Date.now();
    const expiresAt = new Date(now + PAYMENT_CLAIM_TTL_MS).toISOString();
    await saveClaim({
      accountId: account.id,
      ign: fresh.record.ign,
      coin,
      address: selectedAddress,
      mode: "payment",
      expiresAt,
      baselineSaleId,
    });

    const payment: PaymentVerificationInfo = {
      ign: fresh.record.ign,
      coin,
      payTo: paymentQuote.payTo,
      amountRaw: paymentQuote.amountRaw,
      command: `/pay ${paymentQuote.payTo} ${paymentQuote.amountRaw}`,
      expiresInSec: Math.round(PAYMENT_CLAIM_TTL_MS / 1000),
      expiresAt,
    };
    return jsonNoStore({ ok: true, status: "payment_required", payment });
  } catch (error) {
    return upstreamErrorResponse(error, "Could not link that username right now. Please try again.");
  }
}
