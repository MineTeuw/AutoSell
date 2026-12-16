"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Copy,
  Loader2,
  Lock,
  Plus,
  ShieldAlert,
  Split,
  WifiOff,
} from "lucide-react";
import { useState } from "react";
import { estimatePayout } from "@/lib/amount";
import { getSaleAvailability } from "@/lib/autosell";
import { copyText } from "@/lib/clipboard";
import { COIN_META } from "@/lib/constants";
import {
  formatCountdown,
  formatCrypto,
  formatRawCompact,
  formatRawFull,
  formatUsd,
  formatUsdPrecise,
  shortAddress,
} from "@/lib/format";
import { useNow } from "@/hooks/useNow";
import type { Coin, PublicStatus, TrackedOrder } from "@/lib/types";
import { CoinIcon } from "../CoinIcon";
import { useToast } from "../ToastProvider";
import { OrderTracker } from "./OrderTracker";

export interface SellErrorInfo {
  title: string;
  message: string;
  code?: string;
}

interface SellStepProps {
  status: PublicStatus | null;
  connection: string;
  ign: string;
  coin: Coin;
  address: string;
  amountRaw: number | null;
  splitParts: number[];
  splitNeeded: boolean;
  submitting: boolean;
  sellError: SellErrorInfo | null;
  cooldownRemaining: number;
  activeOrder: TrackedOrder | null;
  refreshing: boolean;
  planBusy: boolean;
  planError: string | null;
  onBack: () => void;
  onSell: () => void;
  onNewSale: () => void;
  onRefreshOrder: (id: string) => void;
  onContinuePlan: (order: TrackedOrder) => void;
  /** Optional step label override (used by the dashboard's 3-step flow). */
  kicker?: string;
  /** Optional primary button label override for the review step. */
  sellLabel?: string;
}

export function SellStep({
  status,
  connection,
  ign,
  coin,
  address,
  amountRaw,
  splitParts,
  splitNeeded,
  submitting,
  sellError,
  cooldownRemaining,
  activeOrder,
  refreshing,
  planBusy,
  planError,
  onBack,
  onSell,
  onNewSale,
  onRefreshOrder,
  onContinuePlan,
  kicker,
  sellLabel,
}: SellStepProps) {
  const { toast } = useToast();
  const activeCoin: Coin = activeOrder?.coin ?? coin;
  const availability = getSaleAvailability(status, activeCoin);
  const connectionLive = connection === "live";
  const meta = COIN_META[activeCoin];

  const ticker = useNow(1000, activeOrder !== null);
  // Deterministic fallback before the first tick: the order's own creation time.
  const now = ticker > 0 ? ticker : activeOrder ? Date.parse(activeOrder.createdAt) || 0 : 0;
  const [copiedFor, setCopiedFor] = useState<string | null>(null);
  const copied = activeOrder !== null && copiedFor === activeOrder.id;

  // ----- Review state (no instruction generated yet) -------------------------
  if (!activeOrder) {
    const parsedTotal = amountRaw;
    const firstPayment = splitParts[0] ?? null;
    const previewAvailability = getSaleAvailability(status, coin);
    const estimate =
      previewAvailability.ok && parsedTotal !== null
        ? estimatePayout(
            previewAvailability.rateUsdPerBillion,
            previewAvailability.feeUsd,
            previewAvailability.priceUsd,
            parsedTotal,
          )
        : null;
    const canSell =
      connectionLive &&
      previewAvailability.ok &&
      parsedTotal !== null &&
      firstPayment !== null &&
      firstPayment >= previewAvailability.minRaw &&
      firstPayment <= previewAvailability.maxRaw &&
      !submitting &&
      cooldownRemaining === 0;

    let blockTitle: string | null = null;
    let blockMessage: string | null = null;
    if (!connectionLive) {
      blockTitle = "Waiting for live status";
      blockMessage = "We only enable selling while AutoSell's live status is connected and confirms it is buying.";
    } else if (!previewAvailability.ok) {
      blockTitle = previewAvailability.title;
      blockMessage = previewAvailability.message;
    }

    return (
      <div className="step-body step-anim" key="step-5-review">
        <div className="step-head">
          <p className="step-kicker">{kicker ?? "Step 05 · Sell"}</p>
          <h3 className="step-title">Review and get your payment command</h3>
          <p className="step-desc">
            Nothing is paid yet. AutoSell checks its live status and returns the exact in-game command.
          </p>
        </div>

        {blockTitle && blockMessage ? (
          <div className={`inline-alert ${connectionLive ? "alert-danger" : "alert-warning"}`} role="status">
            {connectionLive ? <CircleAlert size={18} /> : <WifiOff size={18} />}
            <div className="inline-alert-copy">
              <p className="inline-alert-title">{blockTitle}</p>
              <p>{blockMessage}</p>
            </div>
          </div>
        ) : null}

        {splitNeeded && splitParts.length > 1 ? (
          <div className="inline-alert alert-info">
            <Split size={18} />
            <div className="inline-alert-copy">
              <p className="inline-alert-title">Split sale · {splitParts.length} payments</p>
              <p>
                Single-payment limit: {formatRawCompact(previewAvailability.ok ? previewAvailability.maxRaw : 0)}{" "}
                coins. You&apos;ll get <strong>payment 1 of {splitParts.length}</strong> ({formatRawFull(splitParts[0])}{" "}
                coins) now; the next command appears in your tracker once it&apos;s confirmed.
              </p>
            </div>
          </div>
        ) : null}

        <div className="review-card">
          <div className="review-head">
            <p className="review-title">Sale summary</p>
            <span className="review-live">
              <span className="live-dot" aria-hidden="true" /> Checked live before selling
            </span>
          </div>
          <dl className="review-rows">
            <div className="review-row">
              <dt>Minecraft IGN</dt>
              <dd>{ign}</dd>
            </div>
            <div className="review-row">
              <dt>Cryptocurrency</dt>
              <dd className="dd-with-icon">
                <CoinIcon coin={coin} size={22} /> {COIN_META[coin].name} ({coin})
              </dd>
            </div>
            <div className="review-row">
              <dt>Payout wallet</dt>
              <dd className="mono review-wallet">{address}</dd>
            </div>
            <div className="review-row">
              <dt>Total to sell</dt>
              <dd>
                {parsedTotal !== null ? formatRawFull(parsedTotal) : "—"} <span className="unit">coins</span>
                {splitNeeded ? <small>{formatRawCompact(parsedTotal ?? 0)} · {splitParts.length} payments</small> : null}
              </dd>
            </div>
            {splitNeeded && splitParts.length > 1 ? (
              <div className="review-row review-row-highlight">
                <dt>Payment 1 of {splitParts.length} now</dt>
                <dd>
                  {formatRawFull(splitParts[0])} <span className="unit">coins</span>
                  <small>Remaining {formatRawFull((parsedTotal ?? 0) - splitParts[0])} coins across {splitParts.length - 1} more payments</small>
                </dd>
              </div>
            ) : null}
            <div className="review-row">
              <dt>Exchange rate</dt>
              <dd>
                {previewAvailability.ok ? formatUsd(previewAvailability.rateUsdPerBillion) : "—"}{" "}
                <span className="unit">/ 1B coins</span>
              </dd>
            </div>
            <div className="review-row">
              <dt>Network fee</dt>
              <dd>{estimate ? (estimate.feeUsd > 0 ? formatUsdPrecise(estimate.feeUsd) : "No fee") : "—"}</dd>
            </div>
            <div className="review-row review-row-total">
              <dt>
                You receive (estimated)
                <small>Final amount is set at payout.</small>
              </dt>
              <dd className="review-receive">
                {estimate && estimate.cryptoAmount !== null ? (
                  <>
                    {formatCrypto(estimate.cryptoAmount, 8)} <span>{coin}</span>
                  </>
                ) : (
                  <span className="estimate-placeholder">Calculated at payout</span>
                )}
              </dd>
            </div>
          </dl>
        </div>

        {sellError ? (
          <div className="inline-alert alert-danger" role="alert">
            <CircleAlert size={18} />
            <div className="inline-alert-copy">
              <p className="inline-alert-title">{sellError.title}</p>
              <p>{sellError.message}</p>
            </div>
          </div>
        ) : null}

        <div className="sell-submit-area">
          <button
            type="button"
            className="btn btn-primary btn-xl btn-glow sell-submit"
            onClick={onSell}
            disabled={!canSell}
          >
            {submitting ? (
              <>
                <Loader2 size={20} className="icon-spin" /> Checking status &amp; creating command…
              </>
            ) : cooldownRemaining > 0 ? (
              <>
                <Clock size={19} /> Rate limited · try again in {cooldownRemaining}s
              </>
            ) : (
              <>
                {sellLabel ?? "Continue to Sell"} <ArrowRight size={20} />
              </>
            )}
          </button>
          <p className="sell-submit-note">
            {splitNeeded && splitParts.length > 1
              ? `Creates the command for payment 1 of ${splitParts.length}.`
              : "Creates your payment command — nothing is charged automatically."}
          </p>
        </div>

        <div className="step-footer step-footer-start">
          <button type="button" className="btn btn-ghost btn-md" onClick={onBack} disabled={submitting}>
            <ArrowLeft size={17} /> Back to amount
          </button>
        </div>
      </div>
    );
  }

  // ----- Payment instruction + live tracker ---------------------------------
  const expired = now >= activeOrder.expiresAt;
  const remainingSec = Math.max(0, Math.floor((activeOrder.expiresAt - now) / 1000));
  const pausedByApi = connectionLive && !availability.ok;
  const canPay = connectionLive && availability.ok && !expired;
  const LOCKED_MESSAGE = expired
    ? "This command expired. If you already paid, the tracker below still checks for it — otherwise start a new sale."
    : !connectionLive
      ? "Reconnecting to AutoSell. Payment is paused until we confirm it's still buying."
      : !availability.ok
        ? `${availability.title}: ${availability.message}`
        : "";

  const handleCopy = async () => {
    if (!canPay) {
      toast("Don't pay this command right now — AutoSell is not confirmed as buying.", "error");
      return;
    }
    const ok = await copyText(activeOrder.command);
    if (ok) {
      setCopiedFor(activeOrder.id);
      toast("Payment command copied. Run it in DonutSMP from your IGN.", "success");
      window.setTimeout(() => setCopiedFor((current) => (current === activeOrder.id ? null : current)), 2400);
    } else {
      toast("Couldn't copy automatically — select the command and copy it manually.", "error");
    }
  };

  return (
    <div className="step-body step-anim" key={`step-5-pay-${activeOrder.id}`}>
      <div className="step-head">
        <p className="step-kicker">
          {kicker ?? "Step 05 · Sell"} {activeOrder.plan ? `· Payment ${activeOrder.plan.index + 1} of ${activeOrder.plan.parts.length}` : ""}
        </p>
        <h3 className="step-title">
          {expired ? "Your payment command has expired" : canPay ? "Pay in DonutSMP with this command" : "Payment paused — do not pay yet"}
        </h3>
        <p className="step-desc">
          Run this command in DonutSMP chat from <strong>{activeOrder.ign}</strong>. Tracking below updates
          automatically.
        </p>
      </div>

      {!canPay ? (
        <div className={`inline-alert ${pausedByApi ? "alert-danger" : "alert-warning"}`} role="alert">
          {pausedByApi ? <CircleAlert size={18} /> : expired ? <Clock size={18} /> : <WifiOff size={18} />}
          <div className="inline-alert-copy">
            <p className="inline-alert-title">
              {expired ? "Command expired — do not pay" : pausedByApi ? "AutoSell is not buying right now" : "Live status unavailable"}
            </p>
            <p>{LOCKED_MESSAGE}</p>
          </div>
        </div>
      ) : null}

      <div className={`pay-card ${canPay ? "" : "pay-card-locked"}`}>
        <div className="pay-card-head">
          <span className={`pay-ready-icon ${canPay ? "" : "pay-ready-icon-locked"}`} aria-hidden="true">
            {canPay ? <CheckCircle2 size={21} /> : <Lock size={19} />}
          </span>
          <div className="pay-head-copy">
            <p className="pay-kicker">Payment instruction from AutoSell</p>
            <h4 className="pay-title">
              {activeOrder.plan
                ? `Payment ${activeOrder.plan.index + 1} of ${activeOrder.plan.parts.length}`
                : `${meta.name} payout`}{" "}
              · {formatRawCompact(activeOrder.amountRaw)} coins
            </h4>
          </div>
          <span className={`pay-validity ${expired ? "pay-validity-expired" : remainingSec < 60 ? "pay-validity-low" : ""}`}>
            <Clock size={14} />
            {expired ? "Expired" : `Valid ${formatCountdown(remainingSec)}`}
          </span>
        </div>

        <div className="pay-amount-box">
          <div>
            <p className="pay-amount-label">Send this amount in DonutSMP</p>
            <p className="pay-amount-value">
              {formatRawFull(activeOrder.amountRaw)} <span>coins</span>
            </p>
            <p className="pay-amount-sub">
              = {formatRawCompact(activeOrder.amountRaw)} DonutSMP money
              {activeOrder.plan ? ` · ${formatRawCompact(activeOrder.plan.totalRaw)} total split across ${activeOrder.plan.parts.length} payments` : ""}
            </p>
          </div>
          <span className="pay-amount-icon" aria-hidden="true">
            <CoinIcon coin={activeCoin} size={42} />
          </span>
        </div>

        <div className="command-box">
          <div className="command-box-head">
            <span>Minecraft command</span>
            <span className="command-exact">
              {activeOrder.rawCommand !== activeOrder.command ? "Filled in with your amount" : "Exact command from AutoSell"}
            </span>
          </div>
          <div className="command-row">
            <code className="command-code">{activeOrder.command}</code>
            <button
              type="button"
              className="btn btn-primary btn-copy"
              onClick={() => void handleCopy()}
              disabled={!canPay}
              title={!canPay ? "Payment is paused" : "Copy the Minecraft command"}
            >
              {copied ? <Check size={17} /> : <Copy size={17} />}
              {copied ? "Copied!" : "Copy command"}
            </button>
          </div>
          <p className="command-source">
            {activeOrder.rawCommand !== activeOrder.command ? (
              <>
                Filled in from AutoSell&apos;s <code>{activeOrder.rawCommand}</code> — pays{" "}
                <strong>{activeOrder.payTo}</strong>.
              </>
            ) : (
              <>
                Exact command from AutoSell — pays <strong>{activeOrder.payTo}</strong>.
              </>
            )}
          </p>
        </div>

        <div className="pay-route">
          <div className="pay-route-item">
            <span>From (must match)</span>
            <strong>{activeOrder.ign}</strong>
          </div>
          <div className="pay-route-item">
            <span>To shop account</span>
            <strong>{activeOrder.payTo}</strong>
          </div>
          <div className="pay-route-item">
            <span>Payout wallet</span>
            <strong className="mono" title={activeOrder.payoutAddress}>
              {shortAddress(activeOrder.payoutAddress, 10, 8)}
            </strong>
          </div>
        </div>

        <div className="pay-warning">
          <ShieldAlert size={17} />
          <p>
            <strong>In-game DonutSMP payment only.</strong> Never send crypto to anyone. Paying from a different IGN
            won&apos;t count.
          </p>
        </div>
      </div>

      {activeOrder.plan && activeOrder.sale?.status === "paid" && activeOrder.plan.index + 1 < activeOrder.plan.parts.length ? null : null}

      <div id="order-tracker" className="order-tracker-wrap">
        <OrderTracker
          order={activeOrder}
          refreshing={refreshing}
          onRefresh={() => onRefreshOrder(activeOrder.id)}
          onContinuePlan={() => onContinuePlan(activeOrder)}
          planBusy={planBusy}
          planError={planError}
        />
      </div>

      <div className="pay-actions">
        <button type="button" className="btn btn-ghost btn-md" onClick={onNewSale} disabled={submitting || planBusy}>
          <Plus size={17} /> Start a new sale
        </button>
        <span className="pay-actions-note">Orders stay saved in this browser.</span>
      </div>
    </div>
  );
}
