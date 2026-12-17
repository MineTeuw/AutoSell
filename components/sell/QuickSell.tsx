"use client";

import {
  ArrowRight,
  Check,
  CircleAlert,
  HelpCircle,
  Plus,
  ShieldCheck,
  Sparkles,
  UserRound,
  Wallet,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCooldown } from "@/hooks/useCooldown";
import { useSellInstructions } from "@/hooks/useSellInstructions";
import type { TrackedOrdersApi } from "@/hooks/useTrackedOrders";
import { estimatePayout, parseAmountInput, splitIntoPayments } from "@/lib/amount";
import {
  getCoinStatus,
  getLiveSummary,
  getSaleAvailability,
} from "@/lib/autosell";
import { ACTIVE_ORDER_STORAGE_KEY, COIN_META, DISCORD_URL, SUPPORTED_COINS } from "@/lib/constants";
import {
  formatCrypto,
  formatRawCompact,
  formatUsd,
  formatUsdPrecise,
  shortAddress,
} from "@/lib/format";
import type { Coin, LinkedIgn, PaymentPlan, TrackedOrder } from "@/lib/types";
import { DiscordIcon } from "../Brand";
import { CoinIcon } from "../CoinIcon";
import { useStatus } from "../StatusProvider";
import { AmountStep } from "./AmountStep";
import { OrderTracker } from "./OrderTracker";
import { SellStep } from "./SellStep";

type Step = 1 | 2 | 3;

const STEP_ITEMS: Array<{ step: Step; label: string }> = [
  { step: 1, label: "Account & coin" },
  { step: 2, label: "Amount" },
  { step: 3, label: "Payment command" },
];

function scrollToElement(id: string, block: ScrollLogicalPosition = "start") {
  const element = document.getElementById(id);
  if (!element) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block });
}

function preferredCoin(record: LinkedIgn): Coin | null {
  if (record.addresses?.[record.coin]) return record.coin;
  for (const candidate of SUPPORTED_COINS) {
    if (record.addresses?.[candidate]) return candidate;
  }
  return null;
}

export function QuickSell({
  accountId,
  username,
  igns,
  tracked,
  onAddAccount,
  onEditWallets,
  focusIgn = null,
}: {
  accountId: string;
  username: string;
  igns: LinkedIgn[];
  tracked: TrackedOrdersApi;
  onAddAccount: (coin?: Coin) => void;
  onEditWallets: (record: LinkedIgn, coin?: Coin) => void;
  /** Select this account as soon as it appears (after linking a new one). */
  focusIgn?: string | null;
}) {
  const { status, connection } = useStatus();
  const cooldown = useCooldown();
  const live = getLiveSummary(connection, status);

  const [step, setStep] = useState<Step>(1);
  const [selectedIgn, setSelectedIgn] = useState("");
  const [coin, setCoin] = useState<Coin | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);

  const activeOrderKey = `${ACTIVE_ORDER_STORAGE_KEY}.${accountId}`;
  const didResumeRef = useRef(false);

  const activeOrder = activeOrderId ? tracked.orders.find((order) => order.id === activeOrderId) ?? null : null;
  const displayStep: Step = activeOrder ? 3 : step;

  const selectedRecord = useMemo(
    () => igns.find((record) => record.ign.toLowerCase() === selectedIgn.toLowerCase()) ?? null,
    [igns, selectedIgn],
  );

  const handleOrderActivated = useCallback(
    (order: TrackedOrder) => {
      setActiveOrderId(order.id);
      setStep(3);
      try {
        window.localStorage.setItem(activeOrderKey, order.id);
      } catch {
        // Storage is optional; tracking still works in this tab.
      }
    },
    [activeOrderKey],
  );

  const {
    submitting,
    sellError,
    planBusyFor,
    planError,
    planErrorFor,
    requestInstruction,
    clearErrors,
    setSellError,
  } = useSellInstructions({ tracked, cooldown, onOrderActivated: handleOrderActivated });

  // Restore an active tracked order on reload.
  useEffect(() => {
    if (!tracked.loaded || didResumeRef.current) return;
    didResumeRef.current = true;
    try {
      const savedId = window.localStorage.getItem(activeOrderKey);
      if (!savedId || savedId === "none") return;
      const order = tracked.orders.find((item) => item.id === savedId);
      if (!order) return;
      setActiveOrderId(order.id);
      setSelectedIgn(order.ign);
      setCoin(order.coin);
      setStep(3);
    } catch {
      // Ignore storage errors; the seller can simply start a new sale.
    }
  }, [activeOrderKey, tracked.loaded, tracked.orders]);

  // Drop a stale active order reference if it disappeared from storage.
  useEffect(() => {
    if (activeOrderId && tracked.loaded && !activeOrder) {
      setActiveOrderId(null);
    }
  }, [activeOrder, activeOrderId, tracked.loaded]);

  // If the active order's username is no longer linked to this account, stop featuring it.
  // (The order itself stays in the tracked orders list below so nothing is lost.)
  useEffect(() => {
    if (!activeOrder) return;
    const stillLinked = igns.some((record) => record.ign.toLowerCase() === activeOrder.ign.toLowerCase());
    if (stillLinked) return;
    try {
      window.localStorage.setItem(activeOrderKey, "none");
    } catch {
      // Ignore storage errors.
    }
    setActiveOrderId(null);
    setStep(1);
  }, [activeOrder, activeOrderKey, igns]);

  // Auto-select the first linked username when the list arrives.
  useEffect(() => {
    if (activeOrder || selectedIgn || igns.length === 0) return;
    const first = igns[0];
    setSelectedIgn(first.ign);
    setCoin(preferredCoin(first));
  }, [activeOrder, igns, selectedIgn]);

  // Select a newly linked account once it appears in the list.
  const lastFocusRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusIgn) return;
    if (lastFocusRef.current === focusIgn) return;
    const record = igns.find((item) => item.ign.toLowerCase() === focusIgn.toLowerCase());
    if (!record) return;
    if (activeOrder || submitting) return;
    lastFocusRef.current = focusIgn;
    setSelectedIgn(record.ign);
    setCoin(preferredCoin(record));
    setAmountInput("");
    clearErrors();
    setStep(1);
  }, [activeOrder, clearErrors, focusIgn, igns, submitting]);

  // If the selected username gets unlinked, clear the selection.
  useEffect(() => {
    if (selectedIgn && !selectedRecord && igns.length >= 0 && tracked.loaded) {
      setSelectedIgn("");
      setCoin(null);
      setAmountInput("");
      if (step === 2 || step === 3) setStep(1);
    }
  }, [igns.length, selectedIgn, selectedRecord, step, tracked.loaded]);

  // Keep the chosen coin valid against the selected username's saved wallets.
  useEffect(() => {
    if (!selectedRecord) return;
    if (coin && selectedRecord.addresses?.[coin]) return;
    const fallback = preferredCoin(selectedRecord);
    setCoin(fallback);
    if (step > 1) setStep(1);
  }, [coin, selectedRecord, step]);

  const handleSelectIgn = (record: LinkedIgn) => {
    if (activeOrder || submitting) return;
    if (record.ign.toLowerCase() === selectedIgn.toLowerCase()) return;
    setSelectedIgn(record.ign);
    setCoin(preferredCoin(record));
    setAmountInput("");
    clearErrors();
    setStep(1);
  };

  const handleSelectCoin = (nextCoin: Coin) => {
    if (activeOrder || submitting) return;
    if (!selectedRecord?.addresses?.[nextCoin]) return;
    if (nextCoin === coin) return;
    setCoin(nextCoin);
    clearErrors();
    if (step > 1) setStep(1);
  };

  // ----- Derived values --------------------------------------------------------
  const availability = useMemo(() => getSaleAvailability(status, coin), [status, coin]);
  const hasAmountInput = amountInput.trim().length > 0;
  const parsedAmount = useMemo(
    () => (hasAmountInput ? parseAmountInput(amountInput) : null),
    [amountInput, hasAmountInput],
  );
  const parsedRaw = parsedAmount?.ok ? parsedAmount.raw : null;
  const split = useMemo(
    () =>
      parsedRaw !== null && availability.ok
        ? splitIntoPayments(parsedRaw, availability.minRaw, availability.maxRaw)
        : null,
    [parsedRaw, availability],
  );
  const splitParts = split?.ok ? split.parts : [];
  const splitNeeded = Boolean(split?.ok && split.needed);

  const selectedWallet = coin && selectedRecord ? selectedRecord.addresses?.[coin] ?? "" : "";
  const selectedCoinAvailability = coin ? getSaleAvailability(status, coin) : null;
  const canContinuePicker =
    connection === "live" &&
    Boolean(selectedRecord) &&
    Boolean(coin) &&
    Boolean(selectedWallet) &&
    selectedCoinAvailability?.ok === true &&
    Boolean(status) &&
    !submitting &&
    !cooldown.active;

  const handlePickerContinue = () => {
    if (!canContinuePicker || !selectedRecord || !coin) return;
    clearErrors();
    setStep(2);
  };

  const handleAmountContinue = (raw: number, parts: number[], needed: boolean) => {
    setAmountInput(String(raw));
    clearErrors();
    setStep(3);
    void parts;
    void needed;
  };

  const handleSellReview = () => {
    if (!selectedRecord || !coin || parsedRaw === null || !split?.ok) return;
    const plan: PaymentPlan | null = split.needed
      ? { groupId: crypto.randomUUID(), totalRaw: parsedRaw, parts: split.parts, index: 0 }
      : null;
    void requestInstruction({
      ign: selectedRecord.ign,
      coin,
      amountRaw: split.parts[0],
      plan,
      context: "review",
    });
  };

  const handleContinuePlan = (order: TrackedOrder) => {
    if (!order.plan || order.sale?.status !== "paid") return;
    const nextIndex = order.plan.index + 1;
    if (nextIndex >= order.plan.parts.length) return;
    const nextPlan: PaymentPlan = { ...order.plan, index: nextIndex };
    void requestInstruction({
      ign: order.ign,
      coin: order.coin,
      amountRaw: order.plan.parts[nextIndex],
      plan: nextPlan,
      context: "plan",
      planOrderId: order.id,
    });
  };

  const handleNewSale = () => {
    if (submitting || planBusyFor) return;
    try {
      window.localStorage.setItem(activeOrderKey, "none");
    } catch {
      // Ignore storage errors.
    }
    setActiveOrderId(null);
    setStep(1);
    setAmountInput("");
    setSellError(null);
    clearErrors();
    window.setTimeout(() => scrollToElement("quick-sell", "start"), 60);
  };

  const handleRefreshOrder = useCallback(
    (id: string) => {
      void tracked.refreshOrder(id);
    },
    [tracked],
  );

  // ----- Summary aside values --------------------------------------------------
  const summaryCoin = activeOrder?.coin ?? coin;
  const summaryAmountRaw = activeOrder?.amountRaw ?? parsedRaw;
  const summaryCoinStatus = summaryCoin ? getCoinStatus(status, summaryCoin) : null;
  const summaryEstimate =
    summaryAmountRaw !== null && status && summaryCoinStatus
      ? estimatePayout(
          status.rateUsdPerBillion,
          summaryCoinStatus.feeUsd,
          summaryCoinStatus.priceUsd,
          summaryAmountRaw,
        )
      : null;
  const summaryAddress = activeOrder?.payoutAddress || selectedWallet;
  const summaryIgn = activeOrder?.ign || selectedRecord?.ign || "";
  const activePlan = activeOrder?.plan ?? null;

  let amountSummary = "—";
  let amountSummarySub: string | null = null;
  if (activeOrder) {
    amountSummary = `${formatRawCompact(activeOrder.amountRaw)} coins`;
    amountSummarySub = activePlan
      ? `Payment ${activePlan.index + 1} of ${activePlan.parts.length} · total ${formatRawCompact(activePlan.totalRaw)}`
      : null;
  } else if (splitNeeded && parsedRaw !== null) {
    amountSummary = `${formatRawCompact(parsedRaw)} coins`;
    amountSummarySub = `${splitParts.length} payments of up to ${formatRawCompact(availability.ok ? availability.maxRaw : 0)}`;
  } else if (parsedRaw !== null) {
    amountSummary = `${formatRawCompact(parsedRaw)} coins`;
  }

  const effectiveCoin = activeOrder?.coin ?? coin;
  const noIgns = igns.length === 0;

  return (
    <section className="dash-block" id="quick-sell" aria-labelledby="quick-sell-title">
      <div className="dash-block-head">
        <div>
          <h2 className="dash-block-title" id="quick-sell-title">
            Quick sell
          </h2>
          <p className="dash-block-desc">
            Pick an account, coin and amount to get your payment command.
          </p>
        </div>
        <span className={`live-pill live-${live.tone}`}>
          <span className="live-dot" aria-hidden="true" />
          {connection === "live" ? `${live.label} · ${status ? formatUsd(status.rateUsdPerBillion) : "—"} / 1B` : live.label}
        </span>
      </div>

      <div className="sell-grid">
        <div className="dash-sell-panel glass-card">
          <div className="dash-steps" aria-label="Selling progress">
            {STEP_ITEMS.map((item, index) => {
              const state =
                item.step === displayStep ? "current" : item.step < displayStep ? "done" : "upcoming";
              return (
                <div key={item.step} style={{ display: "contents" }}>
                  <span className={`dash-step dash-step-${state}`} aria-current={state === "current" ? "step" : undefined}>
                    <span className="dash-step-num">{state === "done" ? <Check size={13} /> : item.step}</span>
                    {item.label}
                  </span>
                  {index < STEP_ITEMS.length - 1 ? <span className="dash-step-sep" aria-hidden="true" /> : null}
                </div>
              );
            })}
          </div>

          {displayStep === 1 ? (
            <div className="step-body step-anim" key="dash-step-1">
              <div className="step-head">
                <p className="step-kicker">Step 01 · Account &amp; coin</p>
                <h3 className="step-title">Who are you selling from?</h3>
                <p className="step-desc">Only linked accounts. Wallets are filled in automatically.</p>
              </div>

              {noIgns ? (
                <div className="dash-empty">
                  <span className="dash-empty-icon" aria-hidden="true">
                    <UserRound size={24} />
                  </span>
                  <p className="dash-empty-title">Add a Minecraft account first</p>
                  <p className="dash-empty-desc">Link your DonutSMP account and payout wallet to start selling.</p>
                  <button type="button" className="btn btn-primary btn-md" onClick={() => onAddAccount()}>
                    <Plus size={17} /> Add account
                  </button>
                </div>
              ) : (
                <>
                  <div className="dash-picker-grid">
                    <div>
                      <div className="dash-picker-label">
                        Minecraft account <span>{igns.length} linked</span>
                      </div>
                      <div className="dash-ign-list" role="listbox" aria-label="Linked Minecraft accounts">
                        {igns.map((record) => {
                          const selected = record.ign.toLowerCase() === selectedIgn.toLowerCase();
                          const wallets = SUPPORTED_COINS.filter((c) => Boolean(record.addresses?.[c]));
                          return (
                            <button
                              key={record.ign}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className={`dash-ign-option ${selected ? "is-selected" : ""}`}
                              onClick={() => handleSelectIgn(record)}
                              disabled={submitting || Boolean(activeOrder)}
                            >
                              <span className="dash-ign-avatar" aria-hidden="true">
                                {record.ign.slice(0, 1).toUpperCase()}
                              </span>
                              <span className="dash-ign-copy">
                                <span className="dash-ign-name">{record.ign}</span>
                                <span className="dash-ign-wallets">
                                  {wallets.length > 0
                                    ? wallets.map((c) => `${c} wallet saved`).join(" · ")
                                    : "No payout wallet saved"}
                                </span>
                              </span>
                              {selected ? (
                                <span className="dash-ign-check" aria-hidden="true">
                                  <Check size={17} />
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          className="dash-ign-option dash-ign-add"
                          onClick={() => onAddAccount()}
                          disabled={submitting || Boolean(activeOrder)}
                        >
                          <span className="dash-ign-avatar" aria-hidden="true">
                            <Plus size={17} />
                          </span>
                          <span className="dash-ign-copy">
                            <span className="dash-ign-name">Add another account</span>
                            <span className="dash-ign-wallets">Link a new IGN and payout wallet</span>
                          </span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="dash-picker-label">
                        Payout coin <span>Set live by AutoSell</span>
                      </div>
                      <div className="dash-coin-list" role="radiogroup" aria-label="Payout coin">
                        {SUPPORTED_COINS.map((candidate) => {
                          const meta = COIN_META[candidate];
                          const hasWallet = Boolean(selectedRecord?.addresses?.[candidate]);
                          const coinStatus = getCoinStatus(status, candidate);
                          const coinAvail = getSaleAvailability(status, candidate);
                          const selected = coin === candidate;
                          let badgeText = "Ready";
                          let badgeTone: "ok" | "warn" | "muted" = "ok";
                          if (!hasWallet) {
                            badgeText = "No wallet";
                            badgeTone = "muted";
                          } else if (connection !== "live") {
                            badgeText = "Checking";
                            badgeTone = "muted";
                          } else if (!coinAvail.ok) {
                            badgeText = coinAvail.label;
                            badgeTone = "warn";
                          }
                          return (
                            <button
                              key={candidate}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`dash-coin-option ${selected ? "is-selected" : ""}`}
                              onClick={() => handleSelectCoin(candidate)}
                              disabled={!hasWallet || submitting || Boolean(activeOrder)}
                            >
                              <CoinIcon coin={candidate} size={32} />
                              <span className="dash-coin-copy">
                                <span className="dash-coin-name">
                                  {meta.name} ({candidate})
                                </span>
                                <span className="dash-coin-meta">
                                  {!hasWallet
                                    ? "Add a wallet to enable"
                                    : coinStatus && status?.buying && coinAvail.ok
                                      ? `Min ${formatRawCompact(coinAvail.minRaw)} · Max ${formatRawCompact(coinAvail.maxRaw)} per payment`
                                      : !coinAvail.ok
                                        ? coinAvail.title
                                        : "Waiting for live limits…"}
                                </span>
                              </span>
                              <span className={`dash-coin-badge dash-coin-badge-${badgeTone}`}>{badgeText}</span>
                            </button>
                          );
                        })}
                      </div>

                      {selectedRecord && coin && selectedWallet ? (
                        <div className="dash-wallet-preview">
                          <span>
                            Payout wallet <strong className="mono" title={selectedWallet}>{shortAddress(selectedWallet, 10, 8)}</strong>
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => onEditWallets(selectedRecord, coin)}
                            disabled={submitting || Boolean(activeOrder)}
                          >
                            <Wallet size={13} /> Edit wallet
                          </button>
                        </div>
                      ) : null}

                      {selectedRecord ? (
                        <div className="dash-wallet-actions">
                          {SUPPORTED_COINS.filter((candidate) => !selectedRecord.addresses?.[candidate]).map((candidate) => (
                            <button
                              key={candidate}
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => onEditWallets(selectedRecord, candidate)}
                              disabled={submitting || Boolean(activeOrder)}
                            >
                              <Plus size={13} /> Add {COIN_META[candidate].name} ({candidate}) wallet
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {connection !== "live" ? (
                    <div className="inline-alert alert-warning" role="status">
                      <WifiOff size={18} />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">Waiting for live status</p>
                        <p>Reconnecting to AutoSell…</p>
                      </div>
                    </div>
                  ) : selectedCoinAvailability && !selectedCoinAvailability.ok ? (
                    <div className="inline-alert alert-danger" role="alert">
                      <CircleAlert size={18} />
                      <div className="inline-alert-copy">
                        <p className="inline-alert-title">{selectedCoinAvailability.title}</p>
                        <p>{selectedCoinAvailability.message}</p>
                      </div>
                    </div>
                  ) : null}

                  <div className="step-footer">
                    <button
                      type="button"
                      className="btn btn-ghost btn-md"
                      onClick={() => onAddAccount()}
                      disabled={submitting || Boolean(activeOrder)}
                    >
                      <Plus size={16} /> Add account
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-md"
                      onClick={handlePickerContinue}
                      disabled={!canContinuePicker}
                    >
                      Continue to amount <ArrowRight size={17} />
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {displayStep === 2 && coin ? (
            <AmountStep
              status={status}
              connection={connection}
              coin={coin}
              amountInput={amountInput}
              onAmountChange={(value) => {
                setAmountInput(value);
                setSellError(null);
              }}
              onBack={() => setStep(1)}
              onContinue={handleAmountContinue}
              kicker="Step 02 · Amount"
              backLabel="Back to account & coin"
            />
          ) : null}

          {displayStep === 3 && effectiveCoin && (activeOrder || (coin && selectedRecord)) ? (
            <SellStep
              status={status}
              connection={connection}
              ign={activeOrder?.ign ?? selectedRecord?.ign ?? ""}
              coin={effectiveCoin}
              address={activeOrder?.payoutAddress ?? selectedWallet}
              amountRaw={activeOrder ? activeOrder.amountRaw : parsedRaw}
              splitParts={splitParts}
              splitNeeded={splitNeeded}
              submitting={submitting}
              sellError={sellError}
              cooldownRemaining={cooldown.remaining}
              activeOrder={activeOrder}
              refreshing={Boolean(activeOrder && tracked.refreshing[activeOrder.id])}
              planBusy={Boolean(activeOrder && planBusyFor === activeOrder.id)}
              planError={activeOrder && planErrorFor === activeOrder.id ? planError : null}
              onBack={() => setStep(2)}
              onSell={handleSellReview}
              onNewSale={handleNewSale}
              onRefreshOrder={handleRefreshOrder}
              onContinuePlan={handleContinuePlan}
              kicker="Step 03 · Payment"
              sellLabel="Get payment command"
            />
          ) : null}
        </div>

        <aside className="sell-summary" aria-label="Order summary">
          <div className="summary-card glass-card">
            <div className="summary-head">
              <div>
                <p className="summary-kicker">Order summary</p>
                <h3 className="summary-title">Your payout</h3>
              </div>
              <span className={`summary-live live-${live.tone}`}>
                <span className="live-dot" aria-hidden="true" />
                {connection === "live" ? "Live rates" : live.label}
              </span>
            </div>

            <div className="summary-rate">
              <span>Exchange rate</span>
              <strong>
                {status ? formatUsd(status.rateUsdPerBillion) : "—"} <small>/ 1B coins</small>
              </strong>
            </div>

            <dl className="summary-rows">
              <div className="summary-row">
                <dt>Minecraft IGN</dt>
                <dd>{summaryIgn || "—"}</dd>
              </div>
              <div className="summary-row">
                <dt>Cryptocurrency</dt>
                <dd>
                  {summaryCoin ? (
                    <span className="dd-with-icon">
                      <CoinIcon coin={summaryCoin} size={19} /> {COIN_META[summaryCoin].name} ({summaryCoin})
                    </span>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div className="summary-row">
                <dt>Payout wallet</dt>
                <dd className="mono" title={summaryAddress || undefined}>
                  {summaryAddress ? shortAddress(summaryAddress, 8, 6) : "—"}
                </dd>
              </div>
              <div className="summary-row">
                <dt>Amount</dt>
                <dd>
                  {amountSummary}
                  {amountSummarySub ? <small>{amountSummarySub}</small> : null}
                </dd>
              </div>
              <div className="summary-row">
                <dt>Network fee</dt>
                <dd>
                  {summaryEstimate
                    ? summaryEstimate.feeUsd > 0
                      ? formatUsdPrecise(summaryEstimate.feeUsd)
                      : "No fee"
                    : "—"}
                </dd>
              </div>
            </dl>

            <div className="summary-payout">
              <span className="summary-payout-label">You receive (estimated)</span>
              {summaryEstimate && summaryEstimate.cryptoAmount !== null && summaryCoin ? (
                <>
                  <div className="summary-payout-value">
                    <CoinIcon coin={summaryCoin} size={30} />
                    <strong>{formatCrypto(summaryEstimate.cryptoAmount, 8)}</strong>
                    <span>{summaryCoin}</span>
                  </div>
                  <p className="summary-payout-usd">
                    ≈ {formatUsdPrecise(summaryEstimate.netUsd)} after fees · final at payout
                  </p>
                </>
              ) : (
                <>
                  <div className="summary-payout-value summary-payout-empty">
                    <span>Enter an amount to see your estimate</span>
                  </div>
                  <p className="summary-payout-usd">Estimated with AutoSell&apos;s live rate. Final at payout.</p>
                </>
              )}
            </div>

            <ul className="summary-trust">
              <li>
                <Sparkles size={15} /> Signed in as {username}
              </li>
              <li>
                <ShieldCheck size={15} /> Live status checked before every sale
              </li>
              <li>
                <Wallet size={15} /> Payouts go to your saved wallet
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

      {!activeOrder && tracked.loaded && tracked.orders.length > 0 ? (
        <div className="archived-orders">
          <div className="archived-head">
            <div>
              <p className="section-eyebrow">
                <span className="eyebrow-line" aria-hidden="true" /> Live tracking
              </p>
              <h3 className="archived-title">Your tracked orders</h3>
              <p className="archived-desc">Saved in this browser only. Updates automatically.</p>
            </div>
            <span className="archived-count">
              {tracked.orders.length} order{tracked.orders.length === 1 ? "" : "s"} saved
            </span>
          </div>
          <div className="archived-list">
            {tracked.orders.map((order) => (
              <OrderTracker
                key={order.id}
                order={order}
                refreshing={Boolean(tracked.refreshing[order.id])}
                onRefresh={() => handleRefreshOrder(order.id)}
                onContinuePlan={() => handleContinuePlan(order)}
                planBusy={planBusyFor === order.id}
                planError={planErrorFor === order.id ? planError : null}
              />
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
