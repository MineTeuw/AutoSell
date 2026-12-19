import { AUTOBUY_MAX_FIXED_AMOUNT } from "./constants";
import type { AutoBuyCoin, PublicAutoBuyOrder } from "./types";

export interface AutoBuyReasonMeta {
  label: string;
  title: string;
  detail: string;
}

/** AutoBuy /status selling:false reasons, with plain-English copy for buyers. */
export const AUTOBUY_REASON_META: Record<string, AutoBuyReasonMeta> = {
  autobuy_off: {
    label: "Switched off",
    title: "AutoBuy is switched off",
    detail: "Buying is disabled right now. Do not send crypto — check back again soon.",
  },
  not_set_up: {
    label: "Not set up",
    title: "AutoBuy is not set up yet",
    detail: "Buying is not available right now. Check back again soon.",
  },
  offline: {
    label: "Offline",
    title: "AutoBuy shop is offline",
    detail:
      "The AutoBuy delivery account is not in game right now, so coins cannot be delivered. Do not pay until it is back online.",
  },
  no_price: {
    label: "No price",
    title: "Live price is unavailable",
    detail: "AutoBuy cannot quote a price right now. Check back again soon.",
  },
  stock_unreadable: {
    label: "Stock unavailable",
    title: "Stock could not be checked",
    detail: "AutoBuy cannot read its stock right now. Check back again soon.",
  },
  out_of_stock: {
    label: "Out of stock",
    title: "Out of stock",
    detail: "AutoBuy has no DonutSMP coins available to deliver right now. Check back again soon.",
  },
  holds_full: {
    label: "Busy",
    title: "Too many open orders",
    detail: "AutoBuy is holding as many pending orders as it can right now. Wait a moment and check again.",
  },
  status_unavailable: {
    label: "Unavailable",
    title: "Live status unavailable",
    detail: "We cannot confirm that AutoBuy is selling right now. Wait for the live status to return.",
  },
};

export interface AutoBuyCopy {
  label: string;
  title: string;
  message: string;
}

function cleanMessage(value: unknown, maxLength = 220): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  return cleaned.length <= maxLength ? cleaned : `${cleaned.slice(0, maxLength - 1)}…`;
}

function titleCase(value: string): string {
  return value
    .replace(/[_:]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase())
    .trim();
}

export function isAutoBuyReason(code: string | null | undefined): boolean {
  return Boolean(code && Object.prototype.hasOwnProperty.call(AUTOBUY_REASON_META, code.toLowerCase()));
}

export function getAutoBuyReasonCopy(reason: string | null | undefined, apiMessage?: string | null): AutoBuyCopy {
  const key = (reason || "unavailable").toLowerCase();
  const api = cleanMessage(apiMessage);
  const meta = AUTOBUY_REASON_META[key];
  if (meta) {
    return { label: meta.label, title: meta.title, message: api ?? meta.detail };
  }
  return {
    label: titleCase(key) || "Unavailable",
    title: "Buying is paused",
    message: api ?? "AutoBuy is not selling right now. Check back again soon.",
  };
}

interface AutoBuyErrorMeta {
  title: string;
  detail: string;
}

/** Refused-buy error codes from POST /buy (plus safe local/server codes). */
export const AUTOBUY_ERROR_META: Record<string, AutoBuyErrorMeta> = {
  invalid_ign: {
    title: "That Minecraft username is not valid",
    detail: "Use 3–16 letters, numbers or underscores — no spaces or symbols.",
  },
  unknown_ign: {
    title: "Minecraft username not found",
    detail: "AutoBuy checks usernames in game and could not find that one. Double-check the exact spelling.",
  },
  ign_other_spelling: {
    title: "Use the exact spelling of that username",
    detail:
      "AutoBuy found the account under a different spelling or capitalization (for example .Name vs Name). Enter the exact DonutSMP name.",
  },
  coin_not_offered: {
    title: "That coin is not offered right now",
    detail: "Pick one of the coins shown in the live status and try again.",
  },
  invalid_amount: {
    title: "That fixed amount is not valid",
    detail: "Enter a positive amount in the selected coin, or leave the amount blank to pay any amount up to the invoice max.",
  },
  not_delivering: {
    title: "This coin is not delivering right now",
    detail: "AutoBuy is not delivering with this coin at the moment. Pick another coin or check back soon.",
  },
  rate_unavailable: {
    title: "Price is unavailable",
    detail: "AutoBuy could not quote a price for this order. Please try again in a moment.",
  },
  out_of_stock: {
    title: "Out of stock",
    detail: "AutoBuy has no DonutSMP coins available to deliver right now. Check back again soon.",
  },
  holds_full: {
    title: "Too many open orders",
    detail: "AutoBuy is holding as many pending orders as it can right now. Wait a moment and try again.",
  },
  stock_unreadable: {
    title: "Stock could not be checked",
    detail: "AutoBuy cannot read its stock right now. Please try again in a moment.",
  },
  ign_unchecked: {
    title: "Username could not be checked",
    detail: "AutoBuy could not verify that Minecraft username in game right now. Please try again.",
  },
  not_running: {
    title: "AutoBuy is not running",
    detail: "The AutoBuy delivery bot is not running right now. Do not pay — check back again soon.",
  },
  too_many_open: {
    title: "You have too many open invoices",
    detail: "Pay an open invoice or let it expire before creating another one.",
  },
  busy: {
    title: "AutoBuy is busy",
    detail: "One invoice is being created at a time. Wait a few seconds and try again — nothing was charged.",
  },
  rate_limited: {
    title: "Too many requests",
    detail: "AutoBuy's request limit was reached. Wait a moment and try again.",
  },
  invalid_coin: {
    title: "Choose a valid coin",
    detail: "Pick one of the coins shown in the live status.",
  },
  invalid_body: {
    title: "Order details are missing",
    detail: "Enter your Minecraft username and try again.",
  },
  autobuy_not_configured: {
    title: "Quick Buy is not configured",
    detail: "Quick Buy is not set up on the server yet. Please try again later.",
  },
  upstream_auth_failed: {
    title: "Quick Buy is temporarily unavailable",
    detail: "The server could not authenticate with AutoBuy. Please try again later.",
  },
  upstream_timeout: {
    title: "AutoBuy did not respond in time",
    detail: "Please try again in a moment.",
  },
  upstream_unreachable: {
    title: "Could not reach AutoBuy",
    detail: "Check your connection and try again.",
  },
  bad_upstream_response: {
    title: "AutoBuy returned an unreadable response",
    detail: "Please try again in a moment.",
  },
  api_disabled: {
    title: "Quick Buy is temporarily unavailable",
    detail: "AutoBuy is temporarily unavailable. Please try again later.",
  },
};

/** Friendly title + message for any AutoBuy refusal code (selling reasons included). */
export function describeAutoBuyError(code: string | null | undefined, fallbackMessage?: string | null): { title: string; message: string } {
  const key = (code || "").toLowerCase();
  const api = cleanMessage(fallbackMessage, 260);
  if (isAutoBuyReason(key)) {
    const copy = getAutoBuyReasonCopy(key, api);
    return { title: copy.title, message: copy.message };
  }
  const meta = AUTOBUY_ERROR_META[key];
  if (meta) return { title: meta.title, message: api ?? meta.detail };
  return {
    title: "Could not create your order",
    message: api ?? "AutoBuy could not create that order. Please try again.",
  };
}

/** Safe fallback message used server-side when AutoBuy refuses a request without useful text. */
export function getAutoBuyErrorFallbackMessage(code: string | null | undefined, status = 400): string {
  const key = (code || "").toLowerCase();
  if (isAutoBuyReason(key)) return getAutoBuyReasonCopy(key).message;
  const meta = AUTOBUY_ERROR_META[key];
  if (meta) return meta.detail;
  if (status === 503) return "AutoBuy is temporarily unavailable. Please try again later.";
  return "AutoBuy could not complete that request. Please try again.";
}

export function cleanAutoBuyMessage(value: unknown, maxLength = 220): string | null {
  return cleanMessage(value, maxLength);
}

// ---------------------------------------------------------------------------
// Order status presentation
// ---------------------------------------------------------------------------

export type AutoBuyTone = "info" | "success" | "warning" | "danger" | "neutral";

export interface AutoBuyStatusMeta {
  label: string;
  tone: AutoBuyTone;
  title: string;
  detail: string;
}

export const AUTOBUY_ORDER_STATUS_META: Record<string, AutoBuyStatusMeta> = {
  awaiting_payment: {
    label: "Awaiting payment",
    tone: "info",
    title: "Waiting for your crypto payment",
    detail:
      "Send crypto to the invoice address (or open the payment page) before the invoice expires. This page updates automatically.",
  },
  confirming: {
    label: "Confirming payment",
    tone: "info",
    title: "Payment detected — confirming on the network",
    detail: "AutoBuy has seen your payment and is waiting for network confirmations. Keep this page open.",
  },
  delivering: {
    label: "Delivering in game",
    tone: "info",
    title: "Payment confirmed — delivering your coins",
    detail: "AutoBuy is sending the DonutSMP coins to your IGN in game. Keep this page open for the final result.",
  },
  completed: {
    label: "Delivered",
    tone: "success",
    title: "Coins delivered",
    detail: "The DonutSMP coins were delivered in game to your IGN.",
  },
  held: {
    label: "Held for review",
    tone: "warning",
    title: "Order is being checked",
    detail:
      "AutoBuy has your payment and a person is reviewing it (or a refund is due). Your payment is safe — keep this page open for updates.",
  },
  expired: {
    label: "Expired",
    tone: "warning",
    title: "Invoice expired",
    detail: "No payment was seen before the invoice expired. Do not pay this invoice — start a new order if you still want coins.",
  },
  failed: {
    label: "Failed",
    tone: "danger",
    title: "Invoice could not be created",
    detail: "Nothing was charged for this order. You can start a new order and try again.",
  },
  cancelled: {
    label: "Cancelled",
    tone: "neutral",
    title: "Order cancelled",
    detail: "This order was cancelled — do not pay it. Start a new order if you still want coins.",
  },
};

const TERMINAL_ORDER_STATUSES = new Set(["completed", "expired", "failed", "cancelled"]);

export function isAutoBuyTerminal(status: string | null | undefined): boolean {
  return Boolean(status && TERMINAL_ORDER_STATUSES.has(status.toLowerCase()));
}

export function getAutoBuyOrderStatusMeta(status: string | null | undefined): AutoBuyStatusMeta {
  const key = (status || "").toLowerCase();
  const meta = AUTOBUY_ORDER_STATUS_META[key];
  if (meta) return meta;
  return {
    label: key ? titleCase(key) : "Pending",
    tone: "neutral",
    title: "Order update",
    detail: "AutoBuy reported a new status for this order. Details below update automatically.",
  };
}

export interface AutoBuyTimelineStep {
  key: string;
  label: string;
  hint: string | null;
  state: "done" | "active" | "pending" | "alert" | "skipped";
}

/** Visual progression for an AutoBuy order. Unknown statuses stay honest (no fake progress). */
export function buildAutoBuyTimeline(order: PublicAutoBuyOrder): AutoBuyTimelineStep[] {
  const status = (order.status || "").toLowerCase();
  const known = Boolean(AUTOBUY_ORDER_STATUS_META[status]);
  const paidSeen = ["confirming", "delivering", "held", "completed"].includes(status);
  const confirmed = ["delivering", "held", "completed"].includes(status);
  const delivered = status === "completed";
  const stopped = ["expired", "failed", "cancelled"].includes(status);

  let confirmationHint: string | null = null;
  if (status === "confirming") {
    const have = order.received.confirmations;
    const need = order.received.confirmationsRequired;
    if (have !== null && need !== null) confirmationHint = `${have} of ${need} confirmations`;
    else if (have !== null) confirmationHint = `${have} confirmation${have === 1 ? "" : "s"} so far`;
  }
  if (status === "delivering" && order.message) confirmationHint = order.message;
  if (status === "held" && order.message) confirmationHint = order.message;

  let deliveredHint: string | null = null;
  if (delivered) {
    deliveredHint =
      order.delivery.deliveredText ??
      (order.delivery.deliveredRaw !== null ? `${order.delivery.deliveredRaw.toLocaleString("en-US")} coins delivered` : null);
  } else if (status === "delivering") {
    deliveredHint = "Sending coins in game…";
  } else if (status === "held") {
    deliveredHint = order.refund ? "Refund due — see order details" : "Under review";
  } else if (status === "awaiting_payment") {
    deliveredHint = order.maxText ? `Up to ${order.maxText} coins for this invoice` : null;
  }

  const steps: AutoBuyTimelineStep[] = [
    {
      key: "invoice",
      label: "Invoice created",
      hint: order.id ? `Order ${order.id}` : null,
      state: status === "failed" ? "alert" : "done",
    },
    {
      key: "payment",
      label: "Payment detected",
      hint:
        status === "awaiting_payment"
          ? "Waiting for your crypto payment"
          : stopped
            ? status === "expired"
              ? "Invoice expired before payment"
              : "No payment taken"
            : order.received.usd !== null
              ? `Received ${formatUsdInline(order.received.usd)}`
              : null,
      state: stopped
        ? "skipped"
        : paidSeen
          ? "done"
          : status === "awaiting_payment"
            ? "active"
            : "pending",
    },
    {
      key: "confirming",
      label: "Network confirmed",
      hint: confirmationHint,
      state: stopped
        ? "skipped"
        : confirmed
          ? status === "held"
            ? "alert"
            : "done"
          : status === "confirming"
            ? "active"
            : "pending",
    },
    {
      key: "delivered",
      label: "Delivered in game",
      hint: deliveredHint,
      state: stopped
        ? "skipped"
        : delivered
          ? "done"
          : status === "delivering"
            ? "active"
            : status === "held"
              ? "alert"
              : "pending",
    },
  ];
  return steps.map((step) =>
    !known && step.key === "invoice"
      ? { ...step, state: "active" as const, hint: "Checking live order status…" }
      : step,
  );
}

function formatUsdInline(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

// ---------------------------------------------------------------------------
// Formatting / validation helpers
// ---------------------------------------------------------------------------

export function getAutoBuyCoinDisplay(
  order: Pick<PublicAutoBuyOrder, "coin" | "anyCoin">,
  coins: AutoBuyCoin[],
): { name: string; network: string | null; isAny: boolean } {
  const isAny = order.anyCoin || order.coin.toLowerCase() === "any";
  if (isAny) return { name: "Any supported crypto", network: null, isAny: true };
  const lower = order.coin.toLowerCase();
  const match = coins.find((coin) => coin.key.toLowerCase() === lower || coin.coin.toLowerCase() === lower);
  if (match) return { name: match.name, network: match.network, isAny: false };
  return { name: order.coin.toUpperCase(), network: null, isAny: false };
}

export type BuyAmountParse = { ok: true; value: number | null } | { ok: false; error: string };

/** Parses the optional fixed-invoice-amount field. Blank means "any amount up to the max". */
export function parseBuyAmountInput(input: string): BuyAmountParse {
  const raw = input.trim();
  if (!raw) return { ok: true, value: null };
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(raw)) {
    return { ok: false, error: "Enter a positive number, like 0.25." };
  }
  const decimals = raw.includes(".") ? raw.split(".")[1].length : 0;
  if (decimals > 8) return { ok: false, error: "Use at most 8 decimal places." };
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, error: "Amount must be greater than 0." };
  }
  if (value > AUTOBUY_MAX_FIXED_AMOUNT) {
    return { ok: false, error: "That amount is too large." };
  }
  return { ok: true, value };
}
