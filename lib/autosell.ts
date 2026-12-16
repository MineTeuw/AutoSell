import { SUPPORTED_COINS } from "./constants";
import type { Coin, CoinStatus, PublicStatus, SaleStatus } from "./types";

export interface ReasonMeta {
  label: string;
  title: string;
  detail: string;
}

export const REASON_META: Record<string, ReasonMeta> = {
  offline: {
    label: "Offline",
    title: "Shop account is offline",
    detail:
      "The AutoSell shop account is not in game right now, so in-game payments cannot be seen. Do not pay until it is back online.",
  },
  full: {
    label: "Shop full",
    title: "Shop is at its holding limit",
    detail:
      "The shop is holding as much as it can right now. Wait a little and check again before sending a payment.",
  },
  out_of_stock: {
    label: "Out of stock",
    title: "Payout wallet is out of stock",
    detail:
      "This coin's payout wallet cannot cover the minimum sale right now. Try the other coin or check back soon.",
  },
  network_down: {
    label: "Network down",
    title: "Coin payouts are unavailable",
    detail:
      "This coin's payouts are not going out at the moment. Choose another coin or wait until the network is back.",
  },
  autosell_off: {
    label: "Switched off",
    title: "AutoSell is switched off",
    detail: "AutoSell is currently disabled. Do not send any payment — check back again soon.",
  },
  unavailable: {
    label: "Unavailable",
    title: "Sales are temporarily unavailable",
    detail: "AutoSell is not accepting payments for this option right now. Check back soon.",
  },
  status_unavailable: {
    label: "Unavailable",
    title: "Live status unavailable",
    detail:
      "We can't confirm that AutoSell is buying right now. Wait for the live connection to return before sending anything.",
  },
  coin_unavailable: {
    label: "Unavailable",
    title: "This coin is not available",
    detail: "AutoSell does not currently list this coin. Choose Litecoin or Solana.",
  },
  invalid_limits: {
    label: "Unavailable",
    title: "Sale limits are unavailable",
    detail: "AutoSell did not report usable sale limits. Wait a moment and try again.",
  },
};

export interface ReasonCopy {
  reason: string;
  label: string;
  title: string;
  message: string;
  apiMessage: string | null;
}

export function getReasonCopy(reason: string | null | undefined, apiMessage?: string | null): ReasonCopy {
  const key = (reason || "unavailable").toLowerCase();
  const meta = REASON_META[key];
  const cleanApiMessage = apiMessage?.trim() || null;
  if (meta) {
    return {
      reason: key,
      label: meta.label,
      title: meta.title,
      message: cleanApiMessage && cleanApiMessage.length <= 220 ? cleanApiMessage : meta.detail,
      apiMessage: cleanApiMessage,
    };
  }
  return {
    reason: key,
    label: key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    title: "Sales are paused",
    message: cleanApiMessage || REASON_META.unavailable.detail,
    apiMessage: cleanApiMessage,
  };
}

export function getCoinStatus(status: PublicStatus | null | undefined, coin: Coin): CoinStatus | null {
  if (!status) return null;
  return status.coins.find((c) => c.coin === coin) ?? null;
}

export function isShopBuying(status: PublicStatus | null | undefined): boolean {
  if (!status || status.buying !== true) return false;
  return status.coins.some((c) => c.buying === true);
}

export type SaleAvailability =
  | {
      ok: true;
      coin: Coin;
      coinStatus: CoinStatus;
      minRaw: number;
      maxRaw: number;
      feeUsd: number | null;
      priceUsd: number | null;
      rateUsdPerBillion: number;
      payTo: string | null;
    }
  | {
      ok: false;
      reason: string;
      label: string;
      title: string;
      message: string;
      apiMessage: string | null;
    };

/** Combines global and per-coin status into the limits and block reason for a coin. */
export function getSaleAvailability(
  status: PublicStatus | null | undefined,
  coin: Coin | null | undefined,
): SaleAvailability {
  if (!status) {
    const copy = getReasonCopy("status_unavailable");
    return { ok: false, ...copy };
  }
  if (status.buying !== true) {
    const copy = getReasonCopy(status.reason, status.message);
    return { ok: false, ...copy };
  }
  if (!coin) {
    const copy = getReasonCopy("coin_unavailable");
    return { ok: false, ...copy };
  }
  const cs = getCoinStatus(status, coin);
  if (!cs) {
    const copy = getReasonCopy("coin_unavailable");
    return { ok: false, ...copy };
  }
  if (cs.buying !== true) {
    const copy = getReasonCopy(cs.reason ?? status.reason, cs.message ?? status.message);
    return { ok: false, ...copy };
  }

  const globalMin = Number(status.minRaw);
  const globalMax = Number(status.maxRaw);
  const coinMin = Number.isFinite(cs.minRaw) && cs.minRaw > 0 ? Number(cs.minRaw) : globalMin;
  const coinMax = Number.isFinite(cs.maxRaw) && cs.maxRaw > 0 ? Number(cs.maxRaw) : globalMax;
  const minRaw = Math.max(Number.isFinite(globalMin) ? globalMin : 0, Number.isFinite(coinMin) ? coinMin : 0);
  const maxRaw = Math.min(
    Number.isFinite(globalMax) ? globalMax : Number.POSITIVE_INFINITY,
    Number.isFinite(coinMax) ? coinMax : Number.POSITIVE_INFINITY,
  );
  const rate = Number(status.rateUsdPerBillion);

  if (!Number.isFinite(minRaw) || !Number.isFinite(maxRaw) || minRaw <= 0 || maxRaw < minRaw || !Number.isFinite(rate)) {
    const copy = getReasonCopy("invalid_limits", status.message);
    return { ok: false, ...copy };
  }

  return {
    ok: true,
    coin,
    coinStatus: cs,
    minRaw,
    maxRaw,
    feeUsd: cs.feeUsd,
    priceUsd: cs.priceUsd,
    rateUsdPerBillion: rate,
    payTo: status.payTo,
  };
}

/** Per-coin limits for display; does not require the coin to be buying. */
export function getEffectiveCoinLimits(status: PublicStatus, coin: Coin): { minRaw: number; maxRaw: number } {
  const cs = getCoinStatus(status, coin);
  const globalMin = Number.isFinite(status.minRaw) && status.minRaw > 0 ? status.minRaw : 0;
  const globalMax = Number.isFinite(status.maxRaw) && status.maxRaw > 0 ? status.maxRaw : 0;
  const coinMin = cs && Number.isFinite(cs.minRaw) && cs.minRaw > 0 ? cs.minRaw : globalMin;
  const coinMax = cs && Number.isFinite(cs.maxRaw) && cs.maxRaw > 0 ? cs.maxRaw : globalMax;
  const maxRaw = Math.min(globalMax || Number.POSITIVE_INFINITY, coinMax || Number.POSITIVE_INFINITY);
  return {
    minRaw: Math.max(globalMin, coinMin),
    maxRaw: Number.isFinite(maxRaw) ? maxRaw : 0,
  };
}

export function supportedCoins(status: PublicStatus | null | undefined): CoinStatus[] {
  if (!status) return [];
  return SUPPORTED_COINS.map((coin) => status.coins.find((c) => c.coin === coin)).filter(
    (c): c is CoinStatus => Boolean(c),
  );
}

export interface SaleStatusMeta {
  label: string;
  tone: "info" | "success" | "warning" | "danger" | "neutral";
  title: string;
  detail: string;
}

export const SALE_STATUS_META: Record<string, SaleStatusMeta> = {
  processing: {
    label: "Processing",
    tone: "info",
    title: "Payout is processing",
    detail:
      "Your in-game payment was detected and the crypto payout is being processed. No transaction hash exists yet — this updates automatically.",
  },
  paid: {
    label: "Paid",
    tone: "success",
    title: "Crypto sent",
    detail: "Your crypto payout was sent to your wallet. Open the blockchain explorer link to confirm it on-chain.",
  },
  held: {
    label: "Held for review",
    tone: "warning",
    title: "Payment is being held",
    detail:
      "AutoSell has your payment but it needs staff review before a payout is sent. For example, a payment above Max Pay can be held. Nothing is lost — keep this page open for updates.",
  },
  unregistered: {
    label: "Unregistered IGN",
    tone: "danger",
    title: "Payment was not linked to a registered IGN",
    detail:
      "This payment could not be matched to a linked IGN, so it is not paid out automatically. Check that you paid from your registered account, then contact support on Discord with your IGN and payment details.",
  },
  below_minimum: {
    label: "Below minimum",
    tone: "danger",
    title: "Payment is below the minimum",
    detail:
      "The amount received was lower than AutoSell's minimum sale amount, so it cannot be paid out as a normal sale. It may be refunded — watch this status for updates.",
  },
  refunding: {
    label: "Refunding",
    tone: "warning",
    title: "Refund in progress",
    detail:
      "This payment is not being paid out in crypto. AutoSell is returning the in-game money to your IGN instead. Watch this status for the final result.",
  },
  refunded: {
    label: "Refunded",
    tone: "neutral",
    title: "In-game payment refunded",
    detail:
      "AutoSell returned this payment to your in-game balance. No crypto was sent for this transaction, so there is no blockchain transaction to show.",
  },
  rejected: {
    label: "Rejected",
    tone: "danger",
    title: "Payment was rejected",
    detail:
      "AutoSell did not accept this payment, so no crypto was sent. Read the AutoSell message below. If you need help, open a ticket in our Discord community with your IGN and sale ID.",
  },
  duplicate: {
    label: "Duplicate",
    tone: "warning",
    title: "Possible duplicate payment",
    detail:
      "AutoSell flagged this payment as a duplicate of another payment, so it is not paid a second time. If you believe this is a mistake, contact support on Discord with your IGN and the sale ID.",
  },
};

export type LiveTone = "live" | "paused" | "connecting" | "warning" | "offline";

export interface LiveSummary {
  tone: LiveTone;
  /** Short label for the navbar status pill. */
  label: string;
  /** Human sentence for the hero live indicator. */
  sentence: string;
}

/** Single mapping from connection + live status to consistent UI copy. Never claims buying when offline. */
export function getLiveSummary(connection: string, status: PublicStatus | null | undefined): LiveSummary {
  if (connection === "live" && status) {
    if (isShopBuying(status)) {
      return { tone: "live", label: "Live · Buying", sentence: "AutoSell is buying right now" };
    }
    const copy = getReasonCopy(status.reason, status.message);
    return {
      tone: "paused",
      label: `Live · ${copy.label}`,
      sentence: `AutoSell is not buying right now · ${copy.title}`,
    };
  }
  if (connection === "connecting") {
    return { tone: "connecting", label: "Connecting…", sentence: "Checking AutoSell's live status…" };
  }
  if (connection === "reconnecting") {
    return { tone: "warning", label: "Reconnecting", sentence: "Reconnecting to AutoSell's live status…" };
  }
  return { tone: "offline", label: "Offline", sentence: "Live connection to AutoSell is offline" };
}

export function getSaleStatusMeta(status: SaleStatus | null | undefined): SaleStatusMeta {
  if (!status) {
    return {
      label: "Waiting for payment",
      tone: "info",
      title: "Waiting for your in-game payment",
      detail: "We're watching for your payment from the registered IGN. This page updates automatically.",
    };
  }
  const meta = SALE_STATUS_META[status];
  if (meta) return meta;
  return {
    label: status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    tone: "neutral",
    title: "Transaction update",
    detail: "AutoSell reported a new status for this transaction. Check the API message below for details.",
  };
}

export function isTerminalSaleStatus(status: SaleStatus | null | undefined): boolean {
  return status === "paid" || status === "refunded" || status === "rejected" || status === "duplicate";
}
