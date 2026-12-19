"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  CircleAlert,
  Clock,
  HelpCircle,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ShoppingCart,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAutoBuyStatus } from "@/hooks/useAutoBuyStatus";
import { useCooldown } from "@/hooks/useCooldown";
import {
  describeAutoBuyError,
  getAutoBuyReasonCopy,
  isAutoBuyTerminal,
  parseBuyAmountInput,
} from "@/lib/autobuy";
import { ApiClientError, apiFetch } from "@/lib/client";
import {
  AUTOBUY_ACTIVE_ORDER_STORAGE_KEY,
  AUTOBUY_ORDER_POLL_MS,
  DISCORD_URL,
} from "@/lib/constants";
import {
  formatRawCompact,
  formatRawFull,
  formatRelativeTime,
  formatUsd,
  formatUsdPrecise,
} from "@/lib/format";
import type { AutoBuyCoin, AutoBuyOrderResponse, PublicAutoBuyOrder } from "@/lib/types";
import { ignError, isValidIgn, normalizeIgn } from "@/lib/validation";
import { DiscordIcon } from "../Brand";
import { CoinIcon } from "../CoinIcon";
import { BuyTracker } from "./BuyTracker";

const SAVED_ORDER_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;
const ORDER_POLL_FAST_MS = 5_000;

function computeOrderPollDelay(order: PublicAutoBuyOrder, serverNowMs: number): number | null {
  const status = (order.status || "").toLowerCase();
  if (isAutoBuyTerminal(status)) return null;

  const expiresMs = order.expiresAt ? Date.parse(order.expiresAt) : NaN;
  if (status === "awaiting_payment" && Number.isFinite(expiresMs) && serverNowMs > expiresMs) {
    // The invoice is past its expiry by our server clock. Keep checking briefly for the upstream
    // status to flip to expired, then stop polling so no requests are wasted.
    if (serverNowMs > expiresMs + 5 * 60_000) return null;
    return 10_000;
  }
  if (status === "awaiting_payment") return AUTOBUY_ORDER_POLL_MS;

  const createdMs = order.createdAt ? Date.parse(order.createdAt) : NaN;
  const age = Number.isFinite(createdMs) ? serverNowMs - createdMs : 0;
  return age > 5 * 60_000 ? 15_000 : ORDER_POLL_FAST_MS;
}

function scrollToId(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
}

export function QuickBuy({
  signedIn,
  username,
  linkedIgns,
}: {
  signedIn: boolean;
  username: string | null;
  linkedIgns: string[];
}) {
  const statusApi = useAutoBuyStatus();
  const cooldown = useCooldown();

  const [ign, setIgn] = useState(linkedIgns[0] ?? "");
  const [coinKey, setCoinKey] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<{ code: string; title: string; message: string } | null>(null);

  const [order, setOrder] = useState<PublicAutoBuyOrder | null>(null);
  const [serverNow, setServerNow] = useState("");
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [refreshingOrder, setRefreshingOrder] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);
  const [orderPollPlan, setOrderPollPlan] = useState<{ nonce: number; delayMs: number } | null>(null);
  const [nextPollAt, setNextPollAt] = useState<number | null>(null);

  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [pendingRestoreId, setPendingRestoreId] = useState<string | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  const activeOrderIdRef = useRef<string | null>(null);
  const orderInFlightRef = useRef<string | null>(null);
  const orderFailuresRef = useRef(0);
  const restoreStartedRef = useRef(false);

  const statusData = statusApi.status;
  const statusError = statusApi.error;
  const displayStatus = statusError ? null : statusData;
  const sellingNow = Boolean(displayStatus && displayStatus.selling === true);
  const coins = useMemo<AutoBuyCoin[]>(() => displayStatus?.coins ?? [], [displayStatus]);

  const selectedCoin = useMemo(
    () => coins.find((coin) => coin.key.toLowerCase() === (coinKey ?? "").toLowerCase()) ?? null,
    [coins, coinKey],
  );
  const isAnyCoin = Boolean(
    selectedCoin && (selectedCoin.key.toLowerCase() === "any" || selectedCoin.coin.toLowerCase() === "any"),
  );
  const parsedAmount = useMemo(() => parseBuyAmountInput(amountInput), [amountInput]);
  const amountError = !parsedAmount.ok ? parsedAmount.error : null;
  const ignFieldError = ign.trim().length > 0 && !isValidIgn(ign) ? ignError(ign) : null;

  const pausedCopy = displayStatus && !displayStatus.selling
    ? getAutoBuyReasonCopy(displayStatus.reason, displayStatus.message)
    : null;

  // Keep the selected coin valid against the live coin list.
  useEffect(() => {
    if (coins.length === 0) return;
    setCoinKey((current) => {
      if (current && coins.some((coin) => coin.key.toLowerCase() === current.toLowerCase())) return current;
      const defaultKey = displayStatus?.defaultCoin?.toLowerCase();
      const defaultMatch = defaultKey
        ? coins.find((coin) => coin.key.toLowerCase() === defaultKey || coin.coin.toLowerCase() === defaultKey)
        : null;
      const preferred = defaultMatch ?? coins.find((coin) => coin.online !== false) ?? coins[0];
      return preferred?.key ?? null;
    });
  }, [coins, displayStatus?.defaultCoin]);

  const scheduleOrderPoll = useCallback((target: PublicAutoBuyOrder, serverNowIso: string) => {
    const serverMs = Date.parse(serverNowIso);
    const delay = computeOrderPollDelay(target, Number.isFinite(serverMs) ? serverMs : Date.now());
    if (delay === null) {
      setOrderPollPlan(null);
      setNextPollAt(null);
    } else {
      setOrderPollPlan((previous) => ({ nonce: (previous?.nonce ?? 0) + 1, delayMs: delay }));
      setNextPollAt(Date.now() + delay);
    }
  }, []);

  const applyOrderSnapshot = useCallback(
    (next: PublicAutoBuyOrder, nowIso: string) => {
      const parsedNow = Date.parse(nowIso);
      const offset = Number.isFinite(parsedNow) ? parsedNow - Date.now() : 0;
      activeOrderIdRef.current = next.id;
      orderFailuresRef.current = 0;
      setOrder(next);
      setServerNow(nowIso);
      setClockOffsetMs(offset);
      setPollError(null);
      scheduleOrderPoll(next, nowIso);
    },
    [scheduleOrderPoll],
  );

  const clearActiveOrderState = useCallback(() => {
    activeOrderIdRef.current = null;
    orderInFlightRef.current = null;
    orderFailuresRef.current = 0;
    setOrder(null);
    setServerNow("");
    setClockOffsetMs(0);
    setPollError(null);
    setOrderPollPlan(null);
    setNextPollAt(null);
    try {
      window.localStorage.removeItem(AUTOBUY_ACTIVE_ORDER_STORAGE_KEY);
    } catch {
      // Storage is optional.
    }
  }, []);

  const pollOrder = useCallback(
    async (id: string, manual = false) => {
      if (orderInFlightRef.current === id) return;
      orderInFlightRef.current = id;
      if (manual) setRefreshingOrder(true);
      try {
        const data = await apiFetch<AutoBuyOrderResponse>(
          `/api/autobuy/orders/${encodeURIComponent(id)}`,
          { timeoutMs: 15_000 },
        );
        if (activeOrderIdRef.current !== id) return;
        if (!data || data.ok !== true || !data.order) {
          throw new ApiClientError(502, "bad_response", "Order tracking returned an unreadable response.");
        }
        applyOrderSnapshot(data.order, data.serverNow);
      } catch (caught) {
        if (activeOrderIdRef.current !== id) return;
        const apiError = caught instanceof ApiClientError ? caught : null;
        if (apiError && (apiError.status === 404 || apiError.status === 400)) {
          // Never keep showing payment controls for an order we can no longer verify.
          clearActiveOrderState();
          setRestoreNotice("Your previous Quick Buy order is no longer available, so it was cleared.");
          return;
        }
        orderFailuresRef.current += 1;
        setPollError(caught instanceof Error ? caught.message : "Could not refresh order status.");
        const retryAfter = apiError?.retryAfter ?? null;
        const delayMs =
          retryAfter !== null
            ? Math.max(1_000, retryAfter * 1000)
            : Math.min(15_000, 2_500 * orderFailuresRef.current);
        if (orderFailuresRef.current >= 12) {
          // Stop background polling after repeated failures; the user can still use Refresh.
          setOrderPollPlan(null);
          setNextPollAt(null);
        } else {
          setOrderPollPlan((previous) => ({ nonce: (previous?.nonce ?? 0) + 1, delayMs }));
          setNextPollAt(Date.now() + delayMs);
        }
      } finally {
        if (orderInFlightRef.current === id) orderInFlightRef.current = null;
        if (manual) setRefreshingOrder(false);
      }
    },
    [applyOrderSnapshot, clearActiveOrderState],
  );

  const activeOrderId = order?.id ?? null;
  useEffect(() => {
    if (!orderPollPlan || !activeOrderId) return;
    const timer = window.setTimeout(() => {
      void pollOrder(activeOrderId);
    }, orderPollPlan.delayMs);
    return () => window.clearTimeout(timer);
  }, [orderPollPlan, activeOrderId, pollOrder]);

  const restoreOrderById = useCallback(
    async (id: string) => {
      setRestoring(true);
      setRestoreError(null);
      try {
        const data = await apiFetch<AutoBuyOrderResponse>(
          `/api/autobuy/orders/${encodeURIComponent(id)}`,
          { timeoutMs: 15_000 },
        );
        if (!data || data.ok !== true || !data.order) {
          throw new ApiClientError(502, "bad_response", "Order tracking returned an unreadable response.");
        }
        setPendingRestoreId(null);
        setRestoreNotice(null);
        applyOrderSnapshot(data.order, data.serverNow);
        try {
          window.localStorage.setItem(AUTOBUY_ACTIVE_ORDER_STORAGE_KEY, data.order.id);
        } catch {
          // Storage is optional.
        }
      } catch (caught) {
        const apiError = caught instanceof ApiClientError ? caught : null;
        if (apiError && (apiError.status === 404 || apiError.status === 400)) {
          try {
            window.localStorage.removeItem(AUTOBUY_ACTIVE_ORDER_STORAGE_KEY);
          } catch {
            // Storage is optional.
          }
          setPendingRestoreId(null);
          setRestoreNotice("Your previous Quick Buy order is no longer available, so it was cleared.");
        } else {
          setPendingRestoreId(id);
          setRestoreError(caught instanceof Error ? caught.message : "Could not restore your saved order.");
        }
      } finally {
        setRestoring(false);
      }
    },
    [applyOrderSnapshot],
  );

  // Resume the last order saved in this browser. Order access is still enforced on the server.
  useEffect(() => {
    if (restoreStartedRef.current) return;
    restoreStartedRef.current = true;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(AUTOBUY_ACTIVE_ORDER_STORAGE_KEY);
    } catch {
      saved = null;
    }
    if (!saved) return;
    if (!SAVED_ORDER_PATTERN.test(saved)) {
      try {
        window.localStorage.removeItem(AUTOBUY_ACTIVE_ORDER_STORAGE_KEY);
      } catch {
        // Storage is optional.
      }
      return;
    }
    void restoreOrderById(saved);
  }, [restoreOrderById]);

  const canSubmit =
    sellingNow &&
    Boolean(selectedCoin) &&
    selectedCoin?.online !== false &&
    isValidIgn(ign) &&
    parsedAmount.ok &&
    !submitting &&
    !cooldown.active &&
    !order;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cooldown.active) return;
    setFormError(null);

    if (!sellingNow || !displayStatus) {
      const copy = describeAutoBuyError(statusError?.code ?? "status_unavailable", statusError?.message);
      setFormError({ code: statusError?.code ?? "status_unavailable", ...copy });
      return;
    }
    if (!isValidIgn(ign)) {
      setFormError({ code: "invalid_ign", ...describeAutoBuyError("invalid_ign") });
      return;
    }
    if (!selectedCoin) {
      setFormError({ code: "coin_not_offered", ...describeAutoBuyError("coin_not_offered") });
      return;
    }
    if (selectedCoin.online === false) {
      setFormError({ code: "not_delivering", ...describeAutoBuyError("not_delivering") });
      return;
    }
    if (!parsedAmount.ok) {
      setFormError({ code: "invalid_amount", ...describeAutoBuyError("invalid_amount", parsedAmount.error) });
      return;
    }

    const payload: { ign: string; coin: string; amount?: number } = {
      ign: normalizeIgn(ign),
      coin: selectedCoin.key,
    };
    if (!isAnyCoin && parsedAmount.value !== null) payload.amount = parsedAmount.value;

    setSubmitting(true);
    try {
      const data = await apiFetch<AutoBuyOrderResponse>("/api/autobuy/orders", {
        method: "POST",
        body: payload,
        timeoutMs: 25_000,
      });
      if (!data || data.ok !== true || !data.order) {
        throw new ApiClientError(502, "bad_response", "Quick Buy returned an unreadable response.");
      }
      setPendingRestoreId(null);
      setRestoreError(null);
      setRestoreNotice(null);
      setFormError(null);
      applyOrderSnapshot(data.order, data.serverNow);
      try {
        window.localStorage.setItem(AUTOBUY_ACTIVE_ORDER_STORAGE_KEY, data.order.id);
      } catch {
        // Storage is optional.
      }
      window.setTimeout(() => scrollToId("buy-tracker"), 80);
    } catch (caught) {
      const apiError = caught instanceof ApiClientError ? caught : null;
      const code = apiError?.code ?? "network_error";
      const copy = describeAutoBuyError(code, apiError?.message);
      setFormError({ code, ...copy });
      if (apiError?.retryAfter) cooldown.start(apiError.retryAfter);
      // Re-check the live status so the page reflects the latest availability.
      void statusApi.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const handleNewOrder = () => {
    clearActiveOrderState();
    setFormError(null);
    setAmountInput("");
    setRestoreError(null);
    setPendingRestoreId(null);
    setRestoreNotice(null);
    void statusApi.refresh();
    window.setTimeout(() => scrollToId("buy-panel"), 60);
  };

  const handleManualOrderRefresh = () => {
    if (!order) return;
    void pollOrder(order.id, true);
  };

  // ----- Live status presentation ---------------------------------------------
  let liveTone: "live" | "paused" | "connecting" | "offline" = "connecting";
  let liveLabel = "Checking…";
  if (!statusApi.initialLoading) {
    if (statusError) {
      liveTone = "offline";
      liveLabel = "Unavailable";
    } else if (displayStatus) {
      if (displayStatus.selling) {
        liveTone = "live";
        liveLabel = "Selling now";
      } else {
        liveTone = "paused";
        liveLabel = "Paused";
      }
    }
  }

  let headerTitle = "Checking AutoBuy…";
  let headerSub = "Loading the live Quick Buy status";
  if (!statusApi.initialLoading) {
    if (statusError) {
      headerTitle = "Status unavailable";
      headerSub = "Quick Buy is paused until the live status returns";
    } else if (displayStatus?.selling) {
      headerTitle = "AutoBuy is selling";
      const maxLabel =
        displayStatus.maxPerInvoiceText ??
        (displayStatus.maxPerInvoiceRaw !== null ? formatRawCompact(displayStatus.maxPerInvoiceRaw) : null);
      headerSub = [
        displayStatus.rateUsdPerBillion !== null ? `${formatUsd(displayStatus.rateUsdPerBillion)} per 1B` : null,
        maxLabel ? `Max ${maxLabel} per invoice` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    } else if (pausedCopy) {
      headerTitle = `Paused · ${pausedCopy.label}`;
      headerSub = pausedCopy.title;
    }
  }

  const rate = displayStatus?.rateUsdPerBillion ?? null;
  const maxPerInvoiceLabel =
    displayStatus?.maxPerInvoiceText ??
    (displayStatus?.maxPerInvoiceRaw !== null && displayStatus?.maxPerInvoiceRaw !== undefined
      ? formatRawCompact(displayStatus.maxPerInvoiceRaw)
      : "—");
  const lastCheckedLabel = statusApi.lastUpdated
    ? `Last checked ${formatRelativeTime(new Date(statusApi.lastUpdated).toISOString())}`
    : "Waiting for a live check…";

  return (
    <div className="dashboard quick-page buy-page">
      <div className="container">
        <header className="dash-hero">
          <div className="dash-hero-copy">
            <p className="section-eyebrow">
              <span className="eyebrow-line" aria-hidden="true" /> Quick Buy
            </p>
            <h1 className="dash-title">
              Buy <span className="gradient-text">DonutSMP</span> coins with crypto
            </h1>
            <p className="dash-subtitle">
              Enter your Minecraft username and how much you want. AutoBuy creates a live crypto invoice — pay it
              before it expires and the coins are delivered in game.
            </p>
          </div>

          <div className="dash-account buy-header-card glass-card">
            <span className={`buy-header-dot buy-header-dot-${liveTone}`} aria-hidden="true" />
            <div className="dash-account-copy">
              <span className="buy-header-label">Live AutoBuy status</span>
              <span className="dash-account-name">{headerTitle}</span>
              <span className="dash-account-meta">{headerSub}</span>
            </div>
            <div className="dash-account-actions">
              {signedIn ? (
                <Link href="/dashboard" className="btn btn-ghost btn-sm">
                  Dashboard
                </Link>
              ) : (
                <Link href="/login" className="btn btn-ghost btn-sm">
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>

        <div className="buy-grid">
          <div className="buy-main" id="buy-panel">
            {order ? (
              <div className="dash-sell-panel glass-card buy-panel">
                <BuyTracker
                  order={order}
                  coins={coins}
                  serverNow={serverNow}
                  clockOffsetMs={clockOffsetMs}
                  minPaymentUsd={displayStatus?.minPaymentUsd ?? null}
                  refreshing={refreshingOrder}
                  pollError={pollError}
                  nextPollAt={nextPollAt}
                  onRefresh={handleManualOrderRefresh}
                  onNewOrder={handleNewOrder}
                />
              </div>
            ) : (
              <div className="dash-sell-panel glass-card buy-panel">
                {restoreNotice ? (
                  <div className="inline-alert alert-info" role="status">
                    <Info size={18} />
                    <div className="inline-alert-copy">
                      <p className="inline-alert-title">Previous order cleared</p>
                      <p>{restoreNotice}</p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => setRestoreNotice(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : null}

                {restoring ? (
                  <div className="inline-alert alert-info" role="status">
                    <Loader2 size={18} className="icon-spin" />
                    <div className="inline-alert-copy">
                      <p className="inline-alert-title">Restoring your last Quick Buy order…</p>
                      <p>Checking its latest status with AutoBuy.</p>
                    </div>
                  </div>
                ) : null}

                {restoreError ? (
                  <div className="inline-alert alert-warning" role="alert">
                    <AlertTriangle size={18} />
                    <div className="inline-alert-copy">
                      <p className="inline-alert-title">Could not restore your saved order</p>
                      <p>{restoreError}</p>
                    </div>
                    {pendingRestoreId ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => void restoreOrderById(pendingRestoreId)}
                        disabled={restoring}
                      >
                        <RefreshCw size={13} /> Retry
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => {
                        setRestoreError(null);
                        setPendingRestoreId(null);
                      }}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : null}

                <form className="buy-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
                  <div className="step-head">
                    <p className="step-kicker">Create a Quick Buy invoice</p>
                    <h2 className="step-title">What should we deliver, and how do you want to pay?</h2>
                    <p className="step-desc">
                      Coins are delivered in game to the exact Minecraft username you enter. No website account is
                      required to buy.
                    </p>
                  </div>

                  {statusApi.initialLoading && !statusData ? (
                    <div className="inline-alert alert-info" role="status">
                      <Loader2 size={18} className="icon-spin" />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">Checking AutoBuy&apos;s live status…</p>
                        <p>Waiting for AutoBuy to confirm it is selling before you can create an invoice.</p>
                      </div>
                    </div>
                  ) : null}

                  {statusError ? (
                    <div className="inline-alert alert-warning" role="alert">
                      <WifiOff size={18} />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">Live status unavailable — buying is paused</p>
                        <p>{statusError.message}</p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => void statusApi.refresh({ manual: true })}
                        disabled={statusApi.refreshing}
                      >
                        <RefreshCw size={13} className={statusApi.refreshing ? "icon-spin" : undefined} /> Refresh status
                      </button>
                    </div>
                  ) : null}

                  {!statusError && pausedCopy ? (
                    <div className="inline-alert alert-danger" role="alert">
                      <CircleAlert size={18} />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">{pausedCopy.title}</p>
                        <p>{pausedCopy.message}</p>
                      </div>
                    </div>
                  ) : null}

                  <div className="field">
                    <div className="field-label-row">
                      <label className="field-label" htmlFor="buy-ign">
                        Minecraft username to deliver to
                      </label>
                      <span className="field-label-meta">Exact DonutSMP spelling</span>
                    </div>
                    <div
                      className={`input-shell input-shell-lg ${
                        ignFieldError ? "input-error" : ign.trim() && isValidIgn(ign) ? "input-valid" : ""
                      }`}
                    >
                      <span className="input-avatar" aria-hidden="true">
                        <UserRound size={17} />
                      </span>
                      <input
                        id="buy-ign"
                        className="input-field input-mono"
                        type="text"
                        value={ign}
                        onChange={(event) => {
                          setIgn(event.target.value);
                          setFormError(null);
                        }}
                        placeholder="YourMinecraftName"
                        maxLength={16}
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        disabled={submitting}
                        aria-invalid={Boolean(ignFieldError)}
                        aria-describedby="buy-ign-hint"
                      />
                      {ign ? (
                        <button
                          type="button"
                          className="input-clear"
                          aria-label="Clear username"
                          onClick={() => setIgn("")}
                          disabled={submitting}
                        >
                          <X size={14} />
                        </button>
                      ) : null}
                    </div>
                    {ignFieldError ? (
                      <p className="field-error" role="alert">
                        <CircleAlert size={14} /> {ignFieldError}
                      </p>
                    ) : null}
                    {linkedIgns.length > 0 ? (
                      <div className="buy-linked-row">
                        <span className="buy-linked-label">Your linked accounts</span>
                        <div className="buy-chip-row">
                          {linkedIgns.map((name) => {
                            const selected = ign.trim().toLowerCase() === name.toLowerCase();
                            return (
                              <button
                                key={name}
                                type="button"
                                className={`buy-chip ${selected ? "is-selected" : ""}`}
                                onClick={() => {
                                  setIgn(name);
                                  setFormError(null);
                                }}
                                disabled={submitting}
                              >
                                {selected ? <Check size={12} /> : null}
                                {name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    <p className="field-hint" id="buy-ign-hint">
                      3–16 letters, numbers or underscores. AutoBuy checks the username in game before creating the
                      invoice — coins sent to the wrong spelling cannot be recovered automatically.
                    </p>
                  </div>

                  <div className="field">
                    <div className="field-label-row">
                      <span className="field-label" id="buy-coin-label">
                        Payment coin
                      </span>
                      <span className="field-label-meta">Offered live by AutoBuy</span>
                    </div>
                    {coins.length > 0 ? (
                      <div className="coin-grid buy-coin-grid" role="radiogroup" aria-labelledby="buy-coin-label">
                        {coins.map((coin) => {
                          const selected = coinKey?.toLowerCase() === coin.key.toLowerCase();
                          const offline = coin.online === false;
                          const ticker = coin.coin.toLowerCase() === "any" ? "" : coin.coin.toUpperCase();
                          return (
                            <button
                              key={coin.key}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`coin-card ${selected ? "coin-card-selected" : ""} ${
                                offline ? "coin-card-disabled" : ""
                              }`}
                              onClick={() => {
                                setCoinKey(coin.key);
                                setFormError(null);
                              }}
                              disabled={submitting || offline}
                            >
                              <span className="coin-card-top">
                                <CoinIcon coin={coin.coin} size={34} />
                                {selected ? (
                                  <span className="coin-check" aria-hidden="true">
                                    <Check size={13} strokeWidth={3} />
                                  </span>
                                ) : (
                                  <span className="coin-radio" aria-hidden="true" />
                                )}
                              </span>
                              <span className="coin-card-name">
                                {coin.name}
                                {ticker ? <span className="coin-card-ticker">{ticker}</span> : null}
                              </span>
                              <span className="coin-card-tagline">
                                {coin.note ??
                                  (coin.network
                                    ? `${coin.network} network`
                                    : coin.coin.toLowerCase() === "any"
                                      ? "Pick the coin on the AutoBuy payment page."
                                      : coin.key)}
                              </span>
                              <span
                                className={`coin-status ${
                                  offline
                                    ? "coin-status-off"
                                    : coin.online === true
                                      ? "coin-status-on"
                                      : "coin-status-neutral"
                                }`}
                              >
                                <span className="coin-status-dot" aria-hidden="true" />
                                {offline ? "Offline" : coin.online === true ? "Online" : "Choose on payment page"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="field-hint">
                        {statusApi.initialLoading
                          ? "Loading the coins AutoBuy accepts…"
                          : "The list of payment coins is unavailable until live status returns."}
                      </p>
                    )}
                  </div>

                  {selectedCoin && isAnyCoin ? (
                    <div className="wallet-safety">
                      <Info size={17} />
                      <p>
                        <strong>Any crypto:</strong> AutoBuy gives you one invoice and you choose the coin on the
                        payment page (for example LTC, BTC, ETH, BNB, USDT or USDC). You will see the exact amount to
                        send there. Leave the amount flexible and never send more than the invoice max shown after
                        creating it.
                      </p>
                    </div>
                  ) : null}

                  {selectedCoin && !isAnyCoin ? (
                    <div className="field">
                      <div className="field-label-row">
                        <label className="field-label" htmlFor="buy-amount">
                          Fixed amount in {selectedCoin.coin.toUpperCase()}{" "}
                          <span className="buy-optional">optional</span>
                        </label>
                        <span className="field-label-meta">Leave blank to pay any amount up to the max</span>
                      </div>
                      <div
                        className={`input-shell ${
                          amountError ? "input-error" : amountInput.trim() && parsedAmount.ok ? "input-valid" : ""
                        }`}
                      >
                        <input
                          id="buy-amount"
                          className="input-field input-mono"
                          type="text"
                          inputMode="decimal"
                          value={amountInput}
                          onChange={(event) => {
                            setAmountInput(event.target.value);
                            setFormError(null);
                          }}
                          placeholder="e.g. 0.25"
                          autoComplete="off"
                          spellCheck={false}
                          disabled={submitting}
                          aria-invalid={Boolean(amountError)}
                          aria-describedby="buy-amount-hint"
                        />
                        <span className="input-suffix">{selectedCoin.coin.toUpperCase()}</span>
                      </div>
                      {amountError ? (
                        <p className="field-error" role="alert">
                          <CircleAlert size={14} /> {amountError}
                        </p>
                      ) : null}
                      <p className="field-hint" id="buy-amount-hint">
                        Sets a fixed amount in {selectedCoin.coin.toUpperCase()} for this invoice. The invoice still
                        shows a maximum in DonutSMP coins and USD — never send more than that maximum.
                      </p>
                    </div>
                  ) : null}

                  {selectedCoin?.online === false ? (
                    <div className="inline-alert alert-warning" role="alert">
                      <AlertTriangle size={18} />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">This coin is offline</p>
                        <p>Choose another payment coin that AutoBuy reports as online.</p>
                      </div>
                    </div>
                  ) : null}

                  <div className="wallet-safety">
                    <ShieldCheck size={17} />
                    <p>
                      <strong>How payment works:</strong> we re-check AutoBuy&apos;s live status, then create a real
                      crypto invoice for your username. Creating an invoice does not charge you — you send crypto
                      yourself before the invoice expires. Never pay after it expires or when the status is not
                      Awaiting payment.
                    </p>
                  </div>

                  {formError ? (
                    <div className="inline-alert alert-danger" role="alert">
                      <CircleAlert size={18} />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">{formError.title}</p>
                        <p>{formError.message}</p>
                      </div>
                    </div>
                  ) : null}

                  <div className="sell-submit-area">
                    <button
                      type="button"
                      className="btn btn-primary btn-xl btn-glow sell-submit"
                      onClick={() => {
                        const form = document.querySelector<HTMLFormElement>(".buy-form");
                        form?.requestSubmit();
                      }}
                      disabled={!canSubmit}
                    >
                      {submitting ? (
                        <>
                          <Loader2 size={20} className="icon-spin" /> Checking status &amp; creating invoice…
                        </>
                      ) : cooldown.active ? (
                        <>
                          <Clock size={19} /> Try again in {cooldown.remaining}s
                        </>
                      ) : (
                        <>
                          <ShoppingCart size={19} /> Create Quick Buy invoice
                        </>
                      )}
                    </button>
                    <p className="sell-submit-note">
                      {!statusError && displayStatus && !displayStatus.selling
                        ? pausedCopy?.message ?? "AutoBuy is not selling right now — check back soon."
                        : statusError
                          ? "Buying is paused until the live status returns."
                          : "Nothing is charged automatically. Your invoice address and countdown appear next."}
                    </p>
                  </div>
                </form>
              </div>
            )}
          </div>

          <aside className="sell-summary buy-aside" aria-label="Quick Buy status and help">
            <div className="summary-card glass-card">
              <div className="summary-head">
                <div>
                  <p className="summary-kicker">Quick Buy status</p>
                  <h2 className="summary-title">Live AutoBuy desk</h2>
                </div>
                <span className={`summary-live live-${liveTone}`}>
                  <span className="live-dot" aria-hidden="true" />
                  {liveLabel}
                </span>
              </div>

              {statusError ? (
                <div className="inline-alert alert-warning buy-aside-alert" role="alert">
                  <WifiOff size={18} />
                  <div className="inline-alert-copy">
                    <p className="inline-alert-title">Live status unavailable</p>
                    <p>{statusError.message}</p>
                  </div>
                </div>
              ) : !displayStatus ? (
                <p className="buy-aside-loading">
                  <Loader2 size={16} className="icon-spin" /> Checking AutoBuy&apos;s live selling status…
                </p>
              ) : (
                <>
                  {!displayStatus.selling && pausedCopy ? (
                    <div className="inline-alert alert-warning buy-aside-alert" role="status">
                      <CircleAlert size={18} />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">{pausedCopy.title}</p>
                        <p>{pausedCopy.message}</p>
                      </div>
                    </div>
                  ) : null}

                  <div className="summary-rate">
                    <span>Exchange rate</span>
                    <strong>
                      {formatUsd(rate)} <small>/ 1B coins</small>
                    </strong>
                  </div>

                  <dl className="summary-rows">
                    <div className="summary-row">
                      <dt>Stock</dt>
                      <dd>
                        {displayStatus.stockText ??
                          (displayStatus.stockRaw !== null ? formatRawCompact(displayStatus.stockRaw) : "—")}
                        {displayStatus.stockRaw !== null ? (
                          <small>{formatRawFull(displayStatus.stockRaw)} coins</small>
                        ) : null}
                      </dd>
                    </div>
                    <div className="summary-row">
                      <dt>Max per invoice</dt>
                      <dd>
                        {maxPerInvoiceLabel}
                        {displayStatus.maxPerInvoiceRaw !== null ? (
                          <small>{formatRawFull(displayStatus.maxPerInvoiceRaw)} coins</small>
                        ) : null}
                      </dd>
                    </div>
                    <div className="summary-row">
                      <dt>Minimum payment</dt>
                      <dd>
                        {displayStatus.minPaymentUsd !== null && displayStatus.minPaymentUsd > 0
                          ? formatUsdPrecise(displayStatus.minPaymentUsd)
                          : "No minimum"}
                      </dd>
                    </div>
                    <div className="summary-row">
                      <dt>Coins offered</dt>
                      <dd>
                        {displayStatus.coins.length} option{displayStatus.coins.length === 1 ? "" : "s"}
                        {displayStatus.defaultCoin ? <small>Default: {displayStatus.defaultCoin}</small> : null}
                      </dd>
                    </div>
                  </dl>

                  {displayStatus.note ? <p className="buy-status-note">{displayStatus.note}</p> : null}
                </>
              )}

              <div className="buy-status-foot">
                <span>{lastCheckedLabel}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => void statusApi.refresh({ manual: true })}
                  disabled={statusApi.refreshing}
                >
                  <RefreshCw size={13} className={statusApi.refreshing ? "icon-spin" : undefined} />
                  {statusApi.refreshing ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              <div className="buy-overmax-note">
                <ShieldCheck size={16} />
                <p>
                  <strong>Never send more than the invoice max.</strong> Paying above the max is never recommended:
                  extra coins are only delivered when AutoBuy has stock, otherwise staff must refund the rest by
                  hand.
                </p>
              </div>

              <div className="buy-how">
                <p className="summary-kicker">How Quick Buy works</p>
                <ol className="pay-steps buy-steps">
                  <li>
                    <span>1</span>
                    <p>Enter the exact Minecraft username and pick a payment coin.</p>
                  </li>
                  <li>
                    <span>2</span>
                    <p>
                      We check AutoBuy&apos;s <strong>live status</strong> and create an invoice with a crypto address
                      and maximum.
                    </p>
                  </li>
                  <li>
                    <span>3</span>
                    <p>
                      Send crypto <strong>up to the maximum</strong> before the timer ends, while the status is
                      Awaiting payment.
                    </p>
                  </li>
                  <li>
                    <span>4</span>
                    <p>
                      AutoBuy confirms the payment and delivers DonutSMP coins to your IGN. This page tracks it live.
                    </p>
                  </li>
                </ol>
              </div>

              <ul className="summary-trust">
                <li>
                  <ShieldCheck size={15} /> Live status checked before every invoice
                </li>
                <li>
                  <Clock size={15} /> Invoice expires automatically — never pay late
                </li>
                <li>
                  <UserRound size={15} />
                  {signedIn && username ? `Signed in as ${username}` : "No account needed — guest checkout"}
                </li>
              </ul>
            </div>

            <div className="summary-help">
              <span className="summary-help-icon" aria-hidden="true">
                <HelpCircle size={18} />
              </span>
              <div>
                <p>Need help with a payment?</p>
                <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">
                  <DiscordIcon size={14} /> Ask in our Discord <ArrowRight size={13} />
                </a>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
