import { MAX_INSTALLMENTS } from "./constants";

export type ParseAmountResult =
  | { ok: true; raw: number }
  | { ok: false; error: string };

const SUFFIX_EXPONENTS: Record<string, number> = {
  "": 0,
  k: 3,
  m: 6,
  b: 9,
  t: 12,
};

/**
 * Parses DonutSMP money from friendly input: "100000000", "150,000,000", "150m", "1.5b".
 * Returns whole coins (amountRaw). Never uses floating point math.
 */
export function parseAmountInput(input: string): ParseAmountResult {
  const cleaned = input.trim().toLowerCase().replace(/[,\s_]/g, "");
  if (!cleaned) return { ok: false, error: "Enter how many DonutSMP coins you want to sell." };

  const match = /^(\d*)(?:\.(\d+))?(k|m|b|t)?$/.exec(cleaned);
  if (!match || (!match[1] && !match[2])) {
    return { ok: false, error: "Enter a whole number of coins, like 150000000 or 150m." };
  }

  const wholePart = match[1] || "0";
  const fractionPart = match[2] || "";
  const suffix = match[3] || "";
  const exponent = SUFFIX_EXPONENTS[suffix];
  // 10^exponent coins per whole suffix unit. Without a suffix, decimals are not whole coins.
  const decimalsAllowed = exponent;
  const usableFraction = fractionPart.slice(0, decimalsAllowed);
  const leftoverFraction = fractionPart.slice(decimalsAllowed);
  if (/[1-9]/.test(leftoverFraction)) {
    return {
      ok: false,
      error:
        decimalsAllowed === 0
          ? "DonutSMP coins are whole numbers. Try 100 or 100.5m instead."
          : "That amount has too many decimal places to be a whole number of coins.",
    };
  }

  if (wholePart.length > 18) {
    return { ok: false, error: "That amount is too large. Enter a smaller amount." };
  }

  try {
    const multiplier = 10n ** BigInt(exponent);
    const paddedFraction = usableFraction.padEnd(decimalsAllowed, "0");
    const rawBig =
      BigInt(wholePart || "0") * multiplier + (decimalsAllowed > 0 ? BigInt(paddedFraction || "0") : 0n);

    if (rawBig <= 0n) {
      return { ok: false, error: "Enter an amount greater than zero." };
    }
    if (rawBig > BigInt(Number.MAX_SAFE_INTEGER)) {
      return { ok: false, error: "That amount is too large. Enter a smaller amount." };
    }
    return { ok: true, raw: Number(rawBig) };
  } catch {
    return { ok: false, error: "Enter a whole number of coins, like 150000000 or 150m." };
  }
}

export type SplitResult =
  | { ok: true; needed: boolean; parts: number[] }
  | { ok: false; error: string };

/**
 * Splits a total above the per-payment max into the fewest possible valid payments,
 * each between minRaw and maxRaw. Parts are as even as possible and largest first.
 */
export function splitIntoPayments(totalRaw: number, minRaw: number, maxRaw: number): SplitResult {
  if (!Number.isFinite(totalRaw) || totalRaw <= 0) {
    return { ok: false, error: "Enter an amount greater than zero." };
  }
  if (totalRaw <= maxRaw) {
    if (totalRaw < minRaw) {
      return { ok: false, error: "This amount is below the minimum sale." };
    }
    return { ok: true, needed: false, parts: [totalRaw] };
  }

  const count = Math.ceil(totalRaw / maxRaw);
  if (count > MAX_INSTALLMENTS) {
    return {
      ok: false,
      error: `That total would need more than ${MAX_INSTALLMENTS} payments. Enter a smaller amount.`,
    };
  }
  const base = Math.floor(totalRaw / count);
  const remainder = totalRaw % count;
  if (base < minRaw) {
    return {
      ok: false,
      error:
        "This total cannot be split into valid payments with the current limits. Try a slightly different amount.",
    };
  }
  const parts = Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
  return { ok: true, needed: true, parts };
}

export interface PayoutEstimate {
  usdValue: number | null;
  feeUsd: number;
  netUsd: number | null;
  cryptoAmount: number | null;
  coinPriceUsd: number | null;
}

/**
 * Indicative only: uses the live USD-per-billion rate and the coin's indicative USD price
 * derived from AutoSell's own treasury data. The final crypto amount is set by AutoSell at payout.
 */
export function estimatePayout(
  rateUsdPerBillion: number | null | undefined,
  feeUsd: number | null | undefined,
  coinPriceUsd: number | null | undefined,
  amountRaw: number,
): PayoutEstimate {
  const fee = typeof feeUsd === "number" && Number.isFinite(feeUsd) ? feeUsd : 0;
  const validRate =
    typeof rateUsdPerBillion === "number" && Number.isFinite(rateUsdPerBillion) ? rateUsdPerBillion : null;
  const usdValue = validRate === null ? null : (amountRaw / 1e9) * validRate;
  const netUsd = usdValue === null ? null : Math.max(0, usdValue - fee);
  const price =
    typeof coinPriceUsd === "number" && Number.isFinite(coinPriceUsd) && coinPriceUsd > 0 ? coinPriceUsd : null;
  const cryptoAmount = netUsd !== null && price !== null ? netUsd / price : null;
  return { usdValue, feeUsd: fee, netUsd, cryptoAmount, coinPriceUsd: price };
}

/** Replaces the API's <amount> placeholder (if present) with the player's whole-coin amount. */
export function resolvePaymentCommand(
  rawCommand: string,
  payTo: string,
  amountRaw: number,
): { command: string; amountRaw: number; substituted: boolean } {
  const sub = /<amount>/i;
  if (sub.test(rawCommand)) {
    return {
      command: rawCommand.replace(sub, String(amountRaw)),
      amountRaw,
      substituted: true,
    };
  }
  // If AutoSell ever returns a concrete command, show it verbatim and trust its amount.
  const match = /\/pay\s+\S+\s+(\d+)\s*$/i.exec(rawCommand.trim());
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return { command: rawCommand.trim(), amountRaw: parsed, substituted: false };
    }
  }
  const fallback = `/pay ${payTo} ${amountRaw}`;
  return { command: rawCommand.trim() || fallback, amountRaw, substituted: false };
}
