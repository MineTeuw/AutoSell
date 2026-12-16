"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  Split,
  Undo2,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { getSaleStatusMeta, type SaleStatusMeta } from "@/lib/autosell";
import { copyText } from "@/lib/clipboard";
import {
  formatCrypto,
  formatDateTime,
  formatRawCompact,
  formatRawFull,
  shortHash,
  shortAddress,
} from "@/lib/format";
import { buildTimeline } from "@/lib/timeline";
import { NON_TERMINAL_POLL_WINDOW_MS } from "@/lib/constants";
import type { TrackedOrder } from "@/lib/types";
import { useNow } from "@/hooks/useNow";
import { CoinIcon } from "../CoinIcon";
import { useToast } from "../ToastProvider";

interface OrderTrackerProps {
  order: TrackedOrder;
  refreshing: boolean;
  onRefresh: () => void;
  onContinuePlan?: () => void;
  planBusy?: boolean;
  planError?: string | null;
}

function SmallCopy({ text, label }: { text: string; label: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      toast(`${label} copied.`, "success");
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      toast("Couldn't copy automatically — select and copy it manually.", "error");
    }
  };

  return (
    <button type="button" className="copy-mini" onClick={() => void handleCopy()} aria-label={`Copy ${label}`} title={`Copy ${label}`}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function StatusIcon({ meta, waiting }: { meta: SaleStatusMeta; waiting: boolean }) {
  if (waiting) return <Loader2 size={22} className="icon-spin" />;
  if (meta.tone === "success") return <CheckCircle2 size={22} />;
  if (meta.tone === "warning") return <AlertTriangle size={22} />;
  if (meta.tone === "danger") return <XCircle size={22} />;
  if (meta.tone === "info") return <Loader2 size={22} className="icon-spin" />;
  return <Undo2 size={22} />;
}

/**
 * Live transaction tracker. Every status, hash, amount and explorer link comes from the
 * real AutoSell sale record — nothing is simulated, and unknown statuses are shown honestly.
 */
export function OrderTracker({
  order,
  refreshing,
  onRefresh,
  onContinuePlan,
  planBusy = false,
  planError = null,
}: OrderTrackerProps) {
  const sale = order.sale;
  const waiting = sale === null;
  const ticker = useNow(1000, waiting);
  // While the clock has not ticked yet, use the order's own timestamp so rendered
  // values stay deterministic and hydration-safe (never call Date.now() in render).
  const createdAtMs = Date.parse(order.createdAt) || 0;
  const now = waiting && ticker > 0 ? ticker : createdAtMs;
  const meta = getSaleStatusMeta(sale?.status);
  const timeline = buildTimeline(sale);
  const plan = order.plan;
  const paid = sale?.status === "paid";
  const hasNextPart = Boolean(plan && paid && plan.index + 1 < plan.parts.length);
  const allPartsPaid = Boolean(plan && paid && plan.index + 1 >= plan.parts.length);
  const expired = waiting && now > order.expiresAt;
  const waitingWindowOver = waiting && now - Date.parse(order.createdAt) > 30 * 60 * 1000;
  const nonTerminalWindowOver =
    !waiting && now - Date.parse(order.createdAt) > NON_TERMINAL_POLL_WINDOW_MS && !paid && sale?.status !== "refunded" && sale?.status !== "rejected" && sale?.status !== "duplicate";

  let statusTitle = meta.title;
  let statusDetail = meta.detail;
  if (waiting && expired) {
    statusTitle = "Payment command expired";
    statusDetail =
      "Command expired. If you already paid, keep this page open — AutoSell still checks for it. Otherwise start a new sale.";
  }

  const statusTone = waiting && expired ? "warning" : meta.tone;
  const coin = (sale?.coin?.toUpperCase() || order.coin) as string;
  const amountPaid = sale ? sale.amountRaw : order.amountRaw;
  const cryptoAmount = sale?.cryptoAmount ?? null;
  const noPayout =
    sale !== null &&
    ["refunded", "rejected", "unregistered", "below_minimum", "duplicate"].includes(sale.status);
  const wallet = order.payoutAddress || sale?.payoutAddressMasked || "";
  const txHash = sale?.txHash ?? null;
  const txUrl = sale?.txUrl ?? null;

  let cryptoSub = "Not available yet";
  if (cryptoAmount !== null) {
    if (sale?.status === "paid") cryptoSub = "Sent to your wallet";
    else if (sale?.status === "processing") cryptoSub = "Pending — payout is processing";
    else cryptoSub = meta.label;
  } else if (noPayout) {
    cryptoSub = "No crypto sent";
  }

  let hashSub = "Available once crypto is sent";
  if (txHash && sale?.status === "paid") hashSub = "Payout transaction";
  else if (txHash) hashSub = meta.label;
  else if (sale?.status === "refunded") hashSub = "Refund has no blockchain transaction";

  return (
    <article className={`tracker-card tracker-tone-${statusTone}`} aria-live="polite">
      <div className="tracker-head">
        <div className="tracker-head-left">
          <span className={`tracker-status-icon tone-${statusTone}`} aria-hidden="true">
            <StatusIcon meta={meta} waiting={waiting && !expired} />
          </span>
          <div>
            <p className="tracker-kicker">
              Live order tracking
              {plan ? ` · Payment ${plan.index + 1} of ${plan.parts.length}` : ""}
            </p>
            <h4 className="tracker-title">{meta.label}</h4>
          </div>
        </div>
        <div className="tracker-head-right">
          <span className="tracker-local-id" title={`Tracking ID ${order.id}`}>
            Order {order.id.replace(/-/g, "").slice(0, 6).toUpperCase()}
          </span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw size={13} className={refreshing ? "icon-spin" : ""} />
            {refreshing ? "Checking…" : "Refresh"}
          </button>
        </div>
      </div>

      {plan ? (
        <div className="plan-progress">
          <div className="plan-progress-label">
            <Split size={15} />
            <span>
              Split sale · Payment <strong>{plan.index + 1}</strong> of <strong>{plan.parts.length}</strong>
            </span>
            <span className="plan-progress-total">Total {formatRawCompact(plan.totalRaw)} coins</span>
          </div>
          <div className="plan-steps" aria-label={`Payment ${plan.index + 1} of ${plan.parts.length}`}>
            {plan.parts.map((part, index) => {
              const state =
                index < plan.index || (index === plan.index && paid)
                  ? "done"
                  : index === plan.index
                    ? "active"
                    : "pending";
              return (
                <span
                  key={`${index}-${part}`}
                  className={`plan-step plan-step-${state}`}
                  title={`Payment ${index + 1}: ${formatRawFull(part)} coins`}
                >
                  {state === "done" ? <Check size={12} strokeWidth={3} /> : index + 1}
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className={`tracker-status-banner tone-${statusTone}`}>
        <div className="tracker-status-copy">
          <p className="tracker-status-title">{statusTitle}</p>
          <p className="tracker-status-detail">{statusDetail}</p>
          {sale?.message ? (
            <p className="tracker-api-message">
              <span>AutoSell message</span> {sale.message}
            </p>
          ) : null}
        </div>
        {waiting && !expired ? (
          <div className="tracker-waiting-visual" aria-hidden="true">
            <span className="radar-ring radar-ring-1" />
            <span className="radar-ring radar-ring-2" />
            <span className="radar-core">
              <CoinIcon coin={order.coin} size={28} />
            </span>
          </div>
        ) : null}
      </div>

      <ol className="timeline" aria-label="Transaction progress">
        {timeline.map((step, index) => (
          <li key={`${index}-${step.label}`} className={`timeline-step tl-${step.state}`}>
            <span className="timeline-marker" aria-hidden="true">
              {step.state === "done" ? (
                <Check size={14} strokeWidth={3} />
              ) : step.state === "alert" ? (
                <AlertTriangle size={14} />
              ) : step.state === "skipped" ? (
                <XCircle size={13} />
              ) : step.state === "active" ? (
                <span className="timeline-active-dot" />
              ) : (
                <span className="timeline-pending-dot" />
              )}
            </span>
            <div className="timeline-copy">
              <p className="timeline-label">{step.label}</p>
              {step.hint ? <p className="timeline-hint">{step.hint}</p> : null}
            </div>
          </li>
        ))}
      </ol>

      <dl className="tracker-info-grid">
        <div className="tracker-info-item">
          <dt>Minecraft username</dt>
          <dd>{order.ign}</dd>
        </div>

        <div className="tracker-info-item">
          <dt>Amount paid in-game</dt>
          <dd className={sale ? "" : "muted-value"}>
            {formatRawFull(amountPaid)} <span className="unit">coins</span>
            <small>
              {sale ? `Detected · ${formatRawCompact(amountPaid)}` : `Expected · ${formatRawCompact(order.amountRaw)}`}
            </small>
          </dd>
        </div>

        <div className="tracker-info-item">
          <dt>Cryptocurrency</dt>
          <dd className="dd-with-icon">
            <CoinIcon coin={coin} size={22} />
            {coin === "LTC" ? "Litecoin" : coin === "SOL" ? "Solana" : coin} <span className="unit">({coin})</span>
          </dd>
        </div>

        <div className="tracker-info-item">
          <dt>Crypto received</dt>
          <dd className={cryptoAmount === null ? "muted-value" : "dd-accent"}>
            {cryptoAmount !== null ? (
              <>
                {formatCrypto(cryptoAmount, 8)} <span className="unit">{coin}</span>
              </>
            ) : (
              "—"
            )}
            <small>{cryptoSub}</small>
          </dd>
        </div>

        <div className="tracker-info-item tracker-info-wide">
          <dt>Payout wallet</dt>
          <dd className="dd-wallet">
            {wallet ? (
              <>
                <span className="mono wallet-full">{wallet}</span>
                <SmallCopy text={wallet} label="Payout wallet" />
              </>
            ) : (
              <span className="muted-value">—</span>
            )}
          </dd>
        </div>

        <div className="tracker-info-item">
          <dt>Transaction status</dt>
          <dd>
            <span className={`status-badge badge-${sale ? meta.tone : "info"}`}>
              <span className="status-badge-dot" aria-hidden="true" />
              {meta.label}
            </span>
            {sale ? <small>Sale #{sale.id}</small> : <small>No sale detected yet</small>}
          </dd>
        </div>

        <div className="tracker-info-item">
          <dt>Transaction date</dt>
          <dd className={sale?.createdAt ? "" : "muted-value"}>
            {sale?.createdAt ? formatDateTime(sale.createdAt) : "Not detected yet"}
            {sale?.updatedAt && sale.updatedAt !== sale.createdAt ? (
              <small>Updated {formatDateTime(sale.updatedAt)}</small>
            ) : !sale?.createdAt ? (
              <small>Appears once detected</small>
            ) : null}
          </dd>
        </div>

        <div className="tracker-info-item tracker-info-wide">
          <dt>Transaction hash</dt>
          <dd className="dd-hash">
            {txHash ? (
              <>
                <span className="mono hash-full" title={txHash}>
                  {shortHash(txHash)}
                </span>
                <SmallCopy text={txHash} label="Transaction hash" />
                {txUrl ? (
                  <a href={txUrl} target="_blank" rel="noopener noreferrer" className="explorer-link">
                    View on explorer <ExternalLink size={13} />
                  </a>
                ) : (
                  <span className="hash-no-link">Explorer link not provided</span>
                )}
              </>
            ) : (
              <span className="muted-value">Not available yet</span>
            )}
            <small>{hashSub}</small>
          </dd>
        </div>
      </dl>

      {hasNextPart && onContinuePlan ? (
        <div className="plan-next">
          <div className="plan-next-copy">
            <p className="plan-next-title">
              <CheckCircle2 size={17} /> Payment {plan!.index + 1} of {plan!.parts.length} confirmed
            </p>
            <p className="plan-next-desc">
              Next: <strong>{formatRawFull(plan!.parts[plan!.index + 1])} coins</strong> (
              {formatRawCompact(plan!.parts[plan!.index + 1])}).
              {plan!.index + 2 < plan!.parts.length
                ? ` ${plan!.parts.length - plan!.index - 2} more after that.`
                : " Final payment."}
            </p>
            {planError ? (
              <p className="plan-next-error" role="alert">
                <CircleAlert size={14} /> {planError}
              </p>
            ) : null}
          </div>
          <button type="button" className="btn btn-primary btn-md" onClick={onContinuePlan} disabled={planBusy}>
            {planBusy ? <Loader2 size={16} className="icon-spin" /> : <ArrowRight size={16} />}
            {planBusy ? "Creating command…" : `Get payment ${plan!.index + 2} command`}
          </button>
        </div>
      ) : null}

      {allPartsPaid ? (
        <div className="plan-complete">
          <CheckCircle2 size={17} />
          <span>All {plan!.parts.length} payments confirmed.</span>
        </div>
      ) : null}

      {order.pollError ? (
        <div className="tracker-poll-error" role="status">
          <AlertTriangle size={14} />
          <span>Refresh hiccup: {order.pollError} Showing last update.</span>
        </div>
      ) : null}

      <div className="tracker-foot">
        <span>
          <Clock size={13} />
          {waiting
            ? waitingWindowOver
              ? "Auto-refresh paused. Click Refresh to check."
              : "Auto-refreshing · saved in this browser"
            : nonTerminalWindowOver
              ? "Auto-refresh ended. Click Refresh to check."
              : `Checked ${order.lastPolledAt ? new Date(order.lastPolledAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" }) : "just now"}`}
        </span>
        {wallet ? <span className="tracker-wallet-short">to {shortAddress(wallet, 8, 6)}</span> : null}
      </div>
    </article>
  );
}
