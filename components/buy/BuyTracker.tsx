"use client";

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  X,
} from "lucide-react";
import { useState } from "react";
import { useNow } from "@/hooks/useNow";
import {
  buildAutoBuyTimeline,
  getAutoBuyCoinDisplay,
  getAutoBuyOrderStatusMeta,
  isAutoBuyTerminal,
  type AutoBuyStatusMeta,
} from "@/lib/autobuy";
import { copyText } from "@/lib/clipboard";
import { AUTOBUY_ORDER_POLL_MS, DISCORD_URL } from "@/lib/constants";
import {
  formatCountdown,
  formatCrypto,
  formatDateTime,
  formatRawCompact,
  formatRawFull,
  formatUsd,
  formatUsdPrecise,
  shortHash,
} from "@/lib/format";
import type { AutoBuyCoin, PublicAutoBuyOrder } from "@/lib/types";
import { useToast } from "../ToastProvider";

interface BuyTrackerProps {
  order: PublicAutoBuyOrder;
  coins: AutoBuyCoin[];
  /** Server clock string from the most recent order response. */
  serverNow: string;
  /** serverNow minus the browser clock at the moment the response arrived. */
  clockOffsetMs: number;
  minPaymentUsd: number | null;
  refreshing: boolean;
  pollError: string | null;
  /** Browser-clock timestamp (ms) of the next automatic status check, or null when polling stopped. */
  nextPollAt: number | null;
  onRefresh: () => void;
  onNewOrder: () => void;
}

function StatusIcon({ tone }: { tone: AutoBuyStatusMeta["tone"] }) {
  if (tone === "success") return <CheckCircle2 size={21} />;
  if (tone === "warning") return <AlertTriangle size={21} />;
  if (tone === "danger") return <CircleAlert size={21} />;
  if (tone === "info") return <Clock size={21} />;
  return <Info size={21} />;
}

export function BuyTracker({
  order,
  coins,
  serverNow,
  clockOffsetMs,
  minPaymentUsd,
  refreshing,
  pollError,
  nextPollAt,
  onRefresh,
  onNewOrder,
}: BuyTrackerProps) {
  const { toast } = useToast();
  const tick = useNow(1000, true);
  const parsedServerNow = Date.parse(serverNow);
  const nowMs = tick > 0 ? tick + clockOffsetMs : Number.isFinite(parsedServerNow) ? parsedServerNow : 0;
  const nextPollInMs = nextPollAt !== null && tick > 0 ? Math.max(0, nextPollAt - tick) : 0;
  const [copied, setCopied] = useState(false);

  const status = (order.status || "").toLowerCase();
  const isAwaiting = status === "awaiting_payment";
  const terminal = isAutoBuyTerminal(status);
  const expiresMs = order.expiresAt ? Date.parse(order.expiresAt) : NaN;
  const hasValidExpiry = Number.isFinite(expiresMs);
  const missingExpiry = isAwaiting && !hasValidExpiry;
  const expiredByClock = isAwaiting && hasValidExpiry && nowMs >= expiresMs;
  const unverified = isAwaiting && !expiredByClock && !missingExpiry && Boolean(pollError);
  const payLockReason: "expired" | "missing_expiry" | "unverified" | null = !isAwaiting
    ? null
    : expiredByClock
      ? "expired"
      : missingExpiry
        ? "missing_expiry"
        : unverified
          ? "unverified"
          : null;
  const canPay = isAwaiting && hasValidExpiry && nowMs < expiresMs && !unverified;
  const remainingSec = hasValidExpiry ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000)) : 0;

  let statusMeta = getAutoBuyOrderStatusMeta(status);
  if (expiredByClock) {
    statusMeta = {
      label: "Expired",
      tone: "warning",
      title: "Invoice expired — do not pay",
      detail:
        "The payment window has ended. Do not send crypto to this invoice. If you already sent a payment before it expired, keep this page open — tracking below still checks for it.",
    };
  } else if (missingExpiry) {
    statusMeta = {
      label: "Payment paused",
      tone: "danger",
      title: "Invoice details are incomplete — do not pay",
      detail:
        "AutoBuy did not return a usable expiry time for this invoice, so we cannot confirm it is still payable. Do not send crypto. Start a new order or contact support.",
    };
  } else if (unverified) {
    statusMeta = {
      label: "Checking status",
      tone: "warning",
      title: "Order status could not be refreshed",
      detail:
        "We cannot confirm this order's current status right now. Do not send crypto until a refresh succeeds and shows Awaiting payment again.",
    };
  }

  const coinDisplay = getAutoBuyCoinDisplay(order, coins);
  const anyCoinNote =
    coins.find((coin) => coin.key.toLowerCase() === "any" || coin.coin.toLowerCase() === "any")?.note ?? null;
  const ticker = coinDisplay.isAny ? "" : order.coin.toUpperCase();
  const network = coinDisplay.network;
  const timeline = buildAutoBuyTimeline(order);
  const delivery = order.delivery;
  const received = order.received;
  const hasReceived =
    received.amount !== null || received.usd !== null || received.txHash !== null || received.txUrl !== null;
  const hasDelivery =
    delivery.deliveredText !== null ||
    delivery.deliveredRaw !== null ||
    delivery.expectedRaw !== null ||
    delivery.owedRaw !== null;
  const canStartNew = terminal || missingExpiry || (expiredByClock && nowMs > expiresMs + 120_000);

  const handleCopyAddress = async () => {
    if (!canPay || !order.address) {
      toast("Do not pay this invoice — it is not awaiting payment right now.", "error");
      return;
    }
    const ok = await copyText(order.address);
    if (ok) {
      setCopied(true);
      toast("Address copied. Send only the selected coin before the timer ends.", "success");
      window.setTimeout(() => setCopied(false), 2400);
    } else {
      toast("Couldn't copy automatically — select the address and copy it manually.", "error");
    }
  };

  return (
    <div className="buy-order-wrap step-anim" id="buy-tracker">
      {isAwaiting ? (
        <div className={`pay-card buy-pay-card ${canPay ? "" : "pay-card-locked"}`}>
          <div className="pay-card-head">
            <span className={`pay-ready-icon ${canPay ? "" : "pay-ready-icon-locked"}`} aria-hidden="true">
              {canPay ? <CheckCircle2 size={21} /> : <ShieldAlert size={19} />}
            </span>
            <div className="pay-head-copy">
              <p className="pay-kicker">AutoBuy invoice</p>
              <h4 className="pay-title">
                {canPay
                  ? order.amount !== null
                    ? `Send ${formatCrypto(order.amount, 8)} ${ticker}`
                    : "Send crypto to this invoice"
                  : payLockReason === "expired"
                    ? "Expired — do not pay"
                    : payLockReason === "unverified"
                      ? "Status unverified — do not pay"
                      : "Payment paused — do not pay"}
              </h4>
            </div>
            <span
              className={`pay-validity ${!canPay ? "pay-validity-expired" : remainingSec < 120 ? "pay-validity-low" : ""}`}
            >
              <Clock size={14} />
              {canPay
                ? remainingSec < 60
                  ? `Expires in 00:${String(remainingSec).padStart(2, "0")}`
                  : `Expires in ${formatCountdown(remainingSec)}`
                : payLockReason === "expired"
                  ? "Expired"
                  : "Paused"}
            </span>
          </div>

          {!canPay ? (
            <div
              className={`inline-alert ${payLockReason === "expired" ? "alert-warning" : "alert-danger"}`}
              role="alert"
            >
              <ShieldAlert size={18} />
              <div className="inline-alert-copy">
                <p className="inline-alert-title">
                  {payLockReason === "expired"
                    ? "Invoice expired — do not send crypto"
                    : payLockReason === "unverified"
                      ? "Payment locked until the status is confirmed"
                      : "This invoice cannot be paid right now"}
                </p>
                <p>
                  {payLockReason === "expired"
                    ? "The expiry time has passed. Never pay an invoice after it expires — start a new order if you still want coins."
                    : payLockReason === "unverified"
                      ? "We could not refresh this order, so we cannot confirm it is still awaiting payment. Do not send crypto — use Refresh above to check again."
                      : "AutoBuy did not return a usable expiry time, so payment is locked for your safety."}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="pay-amount-box">
                <div>
                  <p className="pay-amount-label">
                    {order.amount !== null ? "Fixed invoice amount" : "Pay any amount up to"}
                  </p>
                  <p className="pay-amount-value">
                    {order.amount !== null ? (
                      <>
                        {formatCrypto(order.amount, 8)} {ticker ? <span>{ticker}</span> : null}
                      </>
                    ) : (
                      <>
                        {order.maxText ?? formatRawCompact(order.maxRaw)} <span>coins&apos; worth</span>
                      </>
                    )}
                  </p>
                  <p className="pay-amount-sub">
                    {order.amount !== null
                      ? `Maximum ${order.maxText ?? formatRawCompact(order.maxRaw)} coins (${formatUsd(order.maxUsd)}) — never send more than the invoice max.`
                      : `Maximum ${formatUsd(order.maxUsd)} (${formatRawFull(order.maxRaw)} coins) for this invoice — never send more than the max.`}
                    {minPaymentUsd !== null && minPaymentUsd > 0
                      ? ` Minimum payment: ${formatUsdPrecise(minPaymentUsd)}.`
                      : ""}
                  </p>
                </div>
                <span className="pay-amount-icon" aria-hidden="true">
                  <ShoppingCart size={30} />
                </span>
              </div>

              {order.address ? (
                <div className="command-box">
                  <div className="command-box-head">
                    <span>
                      {" "}
                      {coinDisplay.isAny ? "Payment page & address" : `${coinDisplay.name} address`}
                    </span>
                    <span className="command-exact">
                      {coinDisplay.isAny ? "Choose coin on payment page" : "Send only this coin"}
                    </span>
                  </div>
                  <div className="command-row">
                    <code className="command-code buy-address-code">{order.address}</code>
                    <button
                      type="button"
                      className="btn btn-primary btn-copy"
                      onClick={() => void handleCopyAddress()}
                      disabled={!canPay}
                      title={canPay ? "Copy the payment address" : "Payment is closed"}
                    >
                      {copied ? <Check size={17} /> : <Copy size={17} />}
                      {copied ? "Copied!" : "Copy address"}
                    </button>
                  </div>
                  <p className="command-source">
                    {coinDisplay.isAny
                      ? anyCoinNote ??
                        "Open the payment page to pick a coin (for example LTC, BTC, ETH, BNB, USDT or USDC) and see the exact amount to send."
                      : `Send${network ? ` ${coinDisplay.name} on ${network}` : ` ${coinDisplay.name}`} to this address before the timer ends. Sending any other coin or network can lose your funds.`}
                  </p>
                </div>
              ) : null}

              {!order.address && order.invoiceUrl ? (
                <p className="buy-no-address-note">
                  AutoBuy did not return a plain address for this invoice. Open the payment page below to pay safely.
                </p>
              ) : null}

              {order.invoiceUrl ? (
                <div className="buy-pay-actions">
                  <a
                    href={order.invoiceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-md buy-pay-link"
                  >
                    Open payment page <ExternalLink size={16} />
                  </a>
                  <p>Only use the payment page while this order is still Awaiting payment.</p>
                </div>
              ) : null}

              {!order.address && !order.invoiceUrl ? (
                <div className="inline-alert alert-danger" role="alert">
                  <CircleAlert size={18} />
                  <div className="inline-alert-copy">
                    <p className="inline-alert-title">No payment details returned</p>
                    <p>
                      AutoBuy did not return an address or payment link for this invoice. Do not send crypto anywhere —
                      refresh this order or contact support.
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="pay-warning">
                <ShieldAlert size={17} />
                <p>
                  <strong>Only pay before the timer ends, while the status is Awaiting payment.</strong> Send an amount
                  up to the invoice max shown above. Extra sent above the max is not guaranteed: it may require a
                  manual staff refund.
                </p>
              </div>
            </>
          )}
        </div>
      ) : null}

      <div className={`tracker-card tracker-tone-${statusMeta.tone}`}>
        <div className="tracker-head">
          <div className="tracker-head-left">
            <span className={`tracker-status-icon tone-${statusMeta.tone}`} aria-hidden="true">
              <StatusIcon tone={statusMeta.tone} />
            </span>
            <div>
              <p className="tracker-kicker">Quick Buy order</p>
              <p className="tracker-title">DonutSMP coins for {order.ign || "your username"}</p>
            </div>
          </div>
          <div className="tracker-head-right">
            <span className="tracker-local-id" title={order.id}>
              #{shortHash(order.id)}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={onRefresh}
              disabled={refreshing}
              title="Check the latest order status now"
            >
              <RefreshCw size={13} className={refreshing ? "icon-spin" : undefined} />
              {refreshing ? "Checking…" : "Refresh"}
            </button>
          </div>
        </div>

        <div className={`tracker-status-banner tone-${statusMeta.tone}`} role="status" aria-live="polite">
          <div className="tracker-status-copy">
            <div className="buy-status-line">
              <span className={`buy-status-badge buy-status-badge-${statusMeta.tone}`}>{statusMeta.label}</span>
              {!terminal && !missingExpiry ? (
                <span className="buy-poll-note">
                  <Loader2 size={12} className="icon-spin" /> Auto-updating
                  {nextPollInMs > 0 ? ` · next check ~${Math.max(1, Math.round(nextPollInMs / 1000))}s` : ""}
                </span>
              ) : null}
            </div>
            <p className="tracker-status-title">{statusMeta.title}</p>
            <p className="tracker-status-detail">{statusMeta.detail}</p>
            {order.message ? (
              <div className="tracker-api-message">
                <span>AutoBuy</span>
                {order.message}
              </div>
            ) : null}
          </div>
        </div>

        {pollError ? (
          <div className="inline-alert alert-warning" role="alert">
            <AlertTriangle size={18} />
            <div className="inline-alert-copy">
              <p className="inline-alert-title">Could not refresh order status</p>
              <p>{pollError} Showing the last known status — do not pay unless it says Awaiting payment above.</p>
            </div>
            <button type="button" className="btn btn-ghost btn-xs" onClick={onRefresh} disabled={refreshing}>
              <RefreshCw size={13} className={refreshing ? "icon-spin" : undefined} /> Retry
            </button>
          </div>
        ) : null}

        <div className="timeline" aria-label="Order progress">
          {timeline.map((step) => (
            <div key={step.key} className={`timeline-step tl-${step.state}`}>
              <span className="timeline-marker" aria-hidden="true">
                {step.state === "done" ? (
                  <Check size={13} strokeWidth={3} />
                ) : step.state === "active" ? (
                  <span className="timeline-active-dot" />
                ) : step.state === "alert" ? (
                  <AlertTriangle size={12} />
                ) : step.state === "skipped" ? (
                  <X size={12} />
                ) : (
                  <span className="timeline-pending-dot" />
                )}
              </span>
              <div className="timeline-copy">
                <p className="timeline-label">{step.label}</p>
                {step.hint ? <p className="timeline-hint">{step.hint}</p> : null}
              </div>
            </div>
          ))}
        </div>

        <dl className="tracker-info-grid">
          <div className="tracker-info-item tracker-info-wide">
            <dt>Order ID</dt>
            <dd>
              <span className="hash-full">{order.id}</span>
            </dd>
          </div>
          <div className="tracker-info-item">
            <dt>Delivering to (IGN)</dt>
            <dd>{order.ign || "—"}</dd>
          </div>
          <div className="tracker-info-item">
            <dt>Payment coin</dt>
            <dd>
              {coinDisplay.name}
              {network ? <small>Network: {network}</small> : null}
            </dd>
          </div>
          <div className="tracker-info-item">
            <dt>Invoice max</dt>
            <dd>
              {order.maxText ?? formatRawCompact(order.maxRaw)}{" "}
              <span className="buy-unit">coins</span>
              <small>
                {formatRawFull(order.maxRaw)} coins{order.maxUsd !== null ? ` · ${formatUsd(order.maxUsd)}` : ""}
              </small>
            </dd>
          </div>
          <div className="tracker-info-item">
            <dt>Rate</dt>
            <dd>
              {order.rateUsdPerBillion !== null ? `${formatUsd(order.rateUsdPerBillion)} / 1B` : "—"}
            </dd>
          </div>
          {order.amount !== null ? (
            <div className="tracker-info-item">
              <dt>Fixed crypto amount</dt>
              <dd>
                {formatCrypto(order.amount, 8)} {ticker || ""}
              </dd>
            </div>
          ) : null}
          <div className="tracker-info-item">
            <dt>Expires</dt>
            <dd>
              {order.expiresAt ? formatDateTime(order.expiresAt) : "—"}
              {isAwaiting && canPay ? <small>{formatCountdown(remainingSec)} remaining</small> : null}
            </dd>
          </div>
          <div className="tracker-info-item">
            <dt>Created</dt>
            <dd>{order.createdAt ? formatDateTime(order.createdAt) : "—"}</dd>
          </div>
          {order.paidAt ? (
            <div className="tracker-info-item">
              <dt>Payment seen</dt>
              <dd>{formatDateTime(order.paidAt)}</dd>
            </div>
          ) : null}
          {hasReceived ? (
            <div className="tracker-info-item tracker-info-wide">
              <dt>Payment received</dt>
              <dd>
                {received.amount !== null ? `${formatCrypto(received.amount, 8)} ${ticker || ""}`.trim() : null}
                {received.amount !== null && received.usd !== null ? " · " : null}
                {received.usd !== null ? formatUsdPrecise(received.usd) : null}
                {received.amount === null && received.usd === null ? "Detected" : null}
                {received.confirmations !== null ? (
                  <small>
                    {received.confirmations}
                    {received.confirmationsRequired !== null ? ` of ${received.confirmationsRequired}` : ""}{" "}
                    network confirmation{received.confirmations === 1 ? "" : "s"}
                  </small>
                ) : null}
                {received.txHash ? (
                  <small className="buy-tx-line">
                    Transaction:{" "}
                    {received.txUrl ? (
                      <a href={received.txUrl} target="_blank" rel="noopener noreferrer">
                        {shortHash(received.txHash)} <ExternalLink size={11} />
                      </a>
                    ) : (
                      <span className="mono">{shortHash(received.txHash)}</span>
                    )}
                  </small>
                ) : null}
              </dd>
            </div>
          ) : null}
          {hasDelivery ? (
            <div className="tracker-info-item tracker-info-wide">
              <dt>Delivery</dt>
              <dd className="dd-accent">
                {delivery.deliveredText ??
                  (delivery.deliveredRaw !== null ? `${formatRawFull(delivery.deliveredRaw)} coins` : "Pending")}
                {delivery.expectedRaw !== null || delivery.owedRaw !== null ? (
                  <small>
                    {delivery.expectedRaw !== null ? `Expected ${formatRawFull(delivery.expectedRaw)} coins` : ""}
                    {delivery.expectedRaw !== null && delivery.owedRaw !== null ? " · " : ""}
                    {delivery.owedRaw !== null && delivery.owedRaw > 0
                      ? `${formatRawFull(delivery.owedRaw)} still owed`
                      : ""}
                  </small>
                ) : null}
              </dd>
            </div>
          ) : null}
          {order.refund ? (
            <div className="tracker-info-item tracker-info-wide buy-refund-item">
              <dt>Refund</dt>
              <dd>
                {order.refund.state ?? "Pending"}
                {order.refund.dueUsd !== null ? ` · ${formatUsdPrecise(order.refund.dueUsd)} due` : ""}
                {order.refund.dueAmount !== null && ticker ? ` · ${formatCrypto(order.refund.dueAmount, 8)} ${ticker} due` : ""}
                {order.refund.refundedAt ? (
                  <small>Refunded {formatDateTime(order.refund.refundedAt)}</small>
                ) : (
                  <small>Staff handle refunds manually. Keep this page open for updates.</small>
                )}
              </dd>
            </div>
          ) : null}
        </dl>

        {!terminal && !missingExpiry ? (
          <p className="buy-poll-foot">
            {AUTOBUY_ORDER_POLL_MS / 1000}s automatic updates · {expiredByClock ? "Stopped — waiting for AutoBuy to close this expired invoice." : "Keep this page open until delivery completes."}
          </p>
        ) : null}
      </div>

      <div className="pay-actions">
        {canStartNew ? (
          <button type="button" className="btn btn-primary btn-md" onClick={onNewOrder}>
            <ShoppingCart size={17} /> {status === "completed" ? "Buy more coins" : "Start a new order"}
          </button>
        ) : null}
        <span className="pay-actions-note">
          Need help? Open a ticket in our{" "}
          <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="buy-inline-link">
            Discord <ExternalLink size={11} />
          </a>{" "}
          with your order ID — never share passwords or wallet recovery phrases.
        </span>
      </div>
    </div>
  );
}
