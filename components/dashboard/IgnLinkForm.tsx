"use client";

import {
  Check,
  CircleAlert,
  Coins,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  UserRound,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useCooldown } from "@/hooks/useCooldown";
import { useNow } from "@/hooks/useNow";
import { addressesEqual, validateWalletAddress } from "@/lib/addresses";
import { parseAmountInput } from "@/lib/amount";
import { getSaleAvailability } from "@/lib/autosell";
import { ApiClientError, apiFetch, retryAfterSeconds } from "@/lib/client";
import { COIN_META, SUPPORTED_COINS } from "@/lib/constants";
import { formatRawCompact, formatRawFull } from "@/lib/format";
import type {
  Coin,
  IgnLookupResponse,
  LinkedIgn,
  PaymentVerificationInfo,
  VerificationInfo,
} from "@/lib/types";
import { ignError, isValidIgn, normalizeIgn } from "@/lib/validation";
import { CoinIcon } from "../CoinIcon";
import { useStatus } from "../StatusProvider";
import { useToast } from "../ToastProvider";
import { VerificationCard, type ActiveVerification } from "../sell/VerificationCard";

const LINK_AMOUNT_PRESETS = [100_000_000, 250_000_000, 500_000_000, 1_000_000_000];

interface LastSubmission {
  ign: string;
  coin: Coin;
  address: string;
  payload: Record<string, string>;
  updated: boolean;
}

interface LinkResponse {
  ok: true;
  status: "registered" | "verification_required" | "payment_required";
  ign?: string;
  record?: LinkedIgn;
  verification?: VerificationInfo;
  payment?: PaymentVerificationInfo;
}

function scrollToVerificationCard(card: Element | null | undefined) {
  if (!card) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
}

function activeFromResponse(data: LinkResponse, submission: LastSubmission): ActiveVerification | null {
  const startedAt = nowMs();
  if (data.status === "verification_required" && data.verification) {
    const info = data.verification;
    const parsedExpiry = info.expiresAt ? Date.parse(info.expiresAt) : Number.NaN;
    const expiresAtMs =
      Number.isFinite(parsedExpiry) && parsedExpiry > startedAt
        ? parsedExpiry
        : startedAt + info.expiresInSec * 1000;
    return {
      kind: "code",
      info,
      ign: submission.ign,
      coin: submission.coin,
      address: submission.address,
      startedAt,
      expiresAtMs,
    };
  }
  if (data.status === "payment_required" && data.payment) {
    const info = data.payment;
    const parsedExpiry = info.expiresAt ? Date.parse(info.expiresAt) : Number.NaN;
    const expiresAtMs =
      Number.isFinite(parsedExpiry) && parsedExpiry > startedAt
        ? parsedExpiry
        : startedAt + info.expiresInSec * 1000;
    return {
      kind: "payment",
      info,
      ign: info.ign || submission.ign,
      coin: info.coin || submission.coin,
      address: submission.address,
      startedAt,
      expiresAtMs,
    };
  }
  return null;
}

/** Wall-clock helper kept outside render so the compiler's purity rule stays satisfied. */
function nowMs(): number {
  return Date.now();
}

function preferredCoin(record: LinkedIgn | null): Coin {
  if (!record) return "LTC";
  if (record.addresses?.[record.coin]) return record.coin;
  if (record.addresses?.SOL) return "SOL";
  if (record.addresses?.LTC) return "LTC";
  return record.coin;
}

export interface IgnLinkFormProps {
  /** All linked accounts, used to prefill wallet edits. */
  igns: LinkedIgn[];
  /** When set, the form edits this account instead of linking a new one. */
  editingIgn?: string | null;
  /** Coin to preselect. Used by the "Add SOL/LTC wallet" actions. */
  defaultCoin?: Coin | null;
  /** Called after a successful link or wallet update. */
  onSaved: (ign: string, updated: boolean) => Promise<void> | void;
  onCancel?: () => void;
  showHeading?: boolean;
}

/**
 * Links a Minecraft account to the signed-in website account, or updates the payout
 * wallets of an account this user already owns. New accounts must make a real
 * in-game payment first; wallet edits for owned accounts are immediate.
 */
export function IgnLinkForm({
  igns,
  editingIgn = null,
  defaultCoin = null,
  onSaved,
  onCancel,
  showHeading = true,
}: IgnLinkFormProps) {
  const { toast } = useToast();
  const { status, connection } = useStatus();
  const cooldown = useCooldown();
  const cooldownStart = cooldown.start;
  const tickerNow = useNow(1000, true);

  const editingRecord = editingIgn
    ? igns.find((record) => record.ign.toLowerCase() === editingIgn.toLowerCase()) ?? null
    : null;
  const startCoin = defaultCoin ?? preferredCoin(editingRecord);

  // ----- Form state -----------------------------------------------------------
  const [ignInput, setIgnInput] = useState(editingRecord?.ign ?? "");
  const [coin, setCoin] = useState<Coin>(startCoin);
  const [addressInput, setAddressInput] = useState(editingRecord?.addresses?.[startCoin] ?? "");
  const [amountInput, setAmountInput] = useState("");
  const [ignTouched, setIgnTouched] = useState(false);
  const [addressTouched, setAddressTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const availability = getSaleAvailability(status, coin);
  const isNewLink = editingRecord === null;
  const hasAmountInput = amountInput.trim().length > 0;
  const amountParsed = hasAmountInput ? parseAmountInput(amountInput) : null;
  const amountRaw = amountParsed?.ok ? amountParsed.raw : null;
  const amountBelowMinimum = isNewLink && amountRaw !== null && availability.ok && amountRaw < availability.minRaw;
  const amountAboveMaximum = isNewLink && amountRaw !== null && availability.ok && amountRaw > availability.maxRaw;
  const amountInvalid =
    isNewLink && ((hasAmountInput && amountParsed !== null && !amountParsed.ok) || amountBelowMinimum || amountAboveMaximum);
  const amountPresets = availability.ok
    ? (() => {
        const values = LINK_AMOUNT_PRESETS.filter(
          (value) => value >= availability.minRaw && value <= availability.maxRaw && value !== availability.maxRaw,
        );
        return [...values, availability.maxRaw];
      })()
    : [];

  // ----- Verification state ---------------------------------------------------
  const [verification, setVerification] = useState<ActiveVerification | null>(null);
  const verificationRef = useRef<ActiveVerification | null>(null);
  const [verifying, setVerifying] = useState(false);
  const verifyingRef = useRef(false);
  const verifyNextCheckRef = useRef(0);
  const lastSubmissionRef = useRef<LastSubmission | null>(null);

  const resetFields = useCallback(() => {
    setIgnInput("");
    setCoin(defaultCoin ?? "LTC");
    setAddressInput("");
    setAmountInput("");
    setIgnTouched(false);
    setAddressTouched(false);
    setFormError(null);
  }, [defaultCoin]);

  // ----- Verification polling -------------------------------------------------
  const finishVerification = useCallback(
    async (ign: string, updated: boolean) => {
      setVerification(null);
      verificationRef.current = null;
      setVerifying(false);
      verifyingRef.current = false;
      lastSubmissionRef.current = null;
      resetFields();
      try {
        await onSaved(ign, updated);
      } catch {
        // The parent owns refreshing its list and surfaces any list error itself.
      }
      toast(updated ? "Payout wallet updated." : `${ign} linked to your account.`, "success");
    },
    [onSaved, resetFields, toast],
  );

  const checkVerification = useCallback(
    async (manual = false) => {
      const current = verificationRef.current;
      if (!current || verifyingRef.current) return;
      verifyingRef.current = true;
      if (manual) setVerifying(true);
      try {
        const response = await apiFetch<IgnLookupResponse>(`/api/igns?ign=${encodeURIComponent(current.ign)}`, {
          timeoutMs: 15_000,
        });
        const latest = verificationRef.current;
        if (!latest || latest.startedAt !== current.startedAt) return;
        const linked = response.record;
        if (linked && addressesEqual(current.coin, linked.addresses?.[current.coin], current.address)) {
          await finishVerification(current.ign, lastSubmissionRef.current?.updated ?? false);
        } else if (manual) {
          toast("Not linked yet. Run the exact payment command from your IGN — we'll keep checking.", "info");
        }
      } catch (caught) {
        if (caught instanceof ApiClientError && caught.retryAfter !== null) {
          verifyNextCheckRef.current = nowMs() + caught.retryAfter * 1000;
          cooldownStart(caught.retryAfter);
        }
        if (manual) {
          toast(caught instanceof Error ? caught.message : "Couldn't check verification right now.", "error");
        }
      } finally {
        verifyingRef.current = false;
        if (manual) setVerifying(false);
      }
    },
    [cooldownStart, finishVerification, toast],
  );

  useEffect(() => {
    if (!verification) return;
    const timer = window.setInterval(() => {
      const current = verificationRef.current;
      if (!current) return;
      if (nowMs() >= current.expiresAtMs) return;
      if (nowMs() < verifyNextCheckRef.current) return;
      void checkVerification(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [verification, checkVerification]);

  const remainingVerificationSec = verification
    ? Math.max(0, Math.ceil((verification.expiresAtMs - (tickerNow || verification.startedAt)) / 1000))
    : 0;

  // ----- Submit (register / update wallet) ------------------------------------
  const submitPayload = useCallback(
    async (submission: LastSubmission) => {
      setSubmitting(true);
      setFormError(null);
      setVerification(null);
      verificationRef.current = null;
      setVerifying(false);
      lastSubmissionRef.current = submission;

      try {
        const response = await apiFetch<LinkResponse>("/api/igns", {
          method: "POST",
          body: submission.payload,
          timeoutMs: 20_000,
        });
        const active = activeFromResponse(response, submission);

        if (active) {
          verifyNextCheckRef.current = 0;
          verificationRef.current = active;
          setVerification(active);
          toast(
            active.kind === "payment"
              ? "Make the payment from your account to finish linking."
              : "Verify your account with the in-game code shown.",
            "info",
          );
          window.setTimeout(
            () => scrollToVerificationCard(document.querySelector(".quick-linker-block .verify-card, .dash-ign-form-card .verify-card")),
            120,
          );
          return;
        }

        if (response.status === "registered") {
          // Editing an account this user already owns: the server already confirmed the wallet.
          const wasEditing = submission.updated;
          lastSubmissionRef.current = null;
          resetFields();
          try {
            await onSaved(response.ign ?? submission.ign, wasEditing);
          } catch {
            // The parent owns refreshing its list and surfaces any list error itself.
          }
          toast(wasEditing ? "Payout wallet updated." : "Account linked and wallet saved.", "success");
          return;
        }

        setFormError("AutoSell returned an unexpected response. Please try again.");
      } catch (caught) {
        if (caught instanceof ApiClientError) {
          if (caught.status === 429 || caught.retryAfter !== null) {
            const wait = retryAfterSeconds(caught, 30);
            cooldownStart(wait);
            setFormError(`You're going a little fast. Wait ${wait} seconds, then try again.`);
          } else if (caught.status === 401) {
            setFormError("Your session has expired. Please sign in again.");
          } else {
            setFormError(caught.message);
          }
        } else {
          setFormError("Could not link that account right now. Please try again.");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [cooldownStart, onSaved, resetFields, toast],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cooldown.active) return;
    setIgnTouched(true);
    setAddressTouched(true);
    setFormError(null);

    const ign = normalizeIgn(editingRecord?.ign ?? ignInput);
    const formatError = ignError(ign);
    if (formatError || !isValidIgn(ign)) {
      setFormError(formatError ?? "Enter a valid Minecraft username.");
      return;
    }

    // Linking a new username requires a real in-game payment first. Users choose how many
    // coins to sell as that payment; validate against the live limits before asking AutoSell.
    let linkingAmountRaw: number | null = null;
    if (!editingRecord) {
      if (!hasAmountInput) {
        setFormError("Enter how many DonutSMP coins to pay for linking your account.");
        return;
      }
      if (!amountParsed || !amountParsed.ok) {
        setFormError(amountParsed?.error ?? "Enter a valid whole number of coins for the linking payment.");
        return;
      }
      if (connection === "live" && !availability.ok) {
        setFormError(availability.message);
        return;
      }
      if (availability.ok) {
        if (amountParsed.raw < availability.minRaw) {
          setFormError(
            `Linking payment must be at least the live minimum of ${formatRawCompact(availability.minRaw)} coins.`,
          );
          return;
        }
        if (amountParsed.raw > availability.maxRaw) {
          setFormError(
            `Linking payment can be at most the live per-payment maximum of ${formatRawCompact(availability.maxRaw)} coins.`,
          );
          return;
        }
      }
      linkingAmountRaw = amountParsed.raw;
    }

    const rawAddress = addressInput.trim();
    if (!rawAddress) {
      setFormError(`Enter your ${COIN_META[coin].name} (${coin}) payout wallet address.`);
      return;
    }

    const check = await validateWalletAddress(coin, rawAddress);
    if (!check.valid) {
      setFormError(check.error ?? `Enter a valid ${COIN_META[coin].name} wallet address.`);
      return;
    }

    const normalized = check.normalized;
    const payload: Record<string, string> = { ign, coin: coin.toLowerCase() };
    if (linkingAmountRaw !== null) payload.amount = String(linkingAmountRaw);
    const existingOtherCoin = editingRecord?.addresses?.[coin === "LTC" ? "SOL" : "LTC"];
    if (coin === "LTC") {
      if (existingOtherCoin) payload.sol = existingOtherCoin;
      payload.ltc = normalized;
    } else {
      if (existingOtherCoin) payload.ltc = existingOtherCoin;
      payload.sol = normalized;
    }

    await submitPayload({
      ign,
      coin,
      address: normalized,
      payload,
      updated: editingRecord !== null,
    });
  };

  const handleCoinChange = (nextCoin: Coin) => {
    if (nextCoin === coin) return;
    setCoin(nextCoin);
    if (editingRecord) {
      setAddressInput(editingRecord.addresses?.[nextCoin] ?? "");
    } else {
      // A new account needs an address for the coin that will receive the payout.
      setAddressInput("");
    }
    setAddressTouched(false);
    setFormError(null);
  };

  const handleRestartVerification = () => {
    const last = lastSubmissionRef.current;
    if (!last) {
      setVerification(null);
      verificationRef.current = null;
      return;
    }
    setVerification(null);
    verificationRef.current = null;
    void submitPayload(last);
  };

  const cancelVerification = () => {
    setVerification(null);
    verificationRef.current = null;
    lastSubmissionRef.current = null;
    setVerifying(false);
    verifyingRef.current = false;
    toast("Cancelled. Nothing was linked.", "info");
  };

  const ignFormatError = ignTouched ? ignError(editingRecord?.ign ?? ignInput) : null;
  const addressFormatError =
    addressTouched && !addressInput.trim() ? `Enter your ${COIN_META[coin].name} payout wallet address.` : null;

  return (
    <div className="ign-link-form">
      {verification ? (
        <div className="dash-verify-wrap">
          <VerificationCard
            verification={verification}
            remainingSec={remainingVerificationSec}
            checking={verifying}
            onCheck={() => void checkVerification(true)}
            onRestart={handleRestartVerification}
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={cancelVerification}>
            Cancel verification
          </button>
        </div>
      ) : (
        <>
          {showHeading ? (
            <>
              <h3 className="dash-form-title">
                {editingRecord ? <Pencil size={19} /> : <Plus size={19} />}
                {editingRecord ? `Edit ${editingRecord.ign}` : "Link a Minecraft account"}
              </h3>
              <p className="dash-form-desc">
                {editingRecord
                  ? "Pick a coin and enter the new wallet address."
                  : "Linking a new account needs a real in-game payment from it first — choose your amount."}
              </p>
            </>
          ) : null}

          <form className="auth-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
            <div className="field">
              <label className="field-label" htmlFor="link-ign">
                Minecraft username (IGN)
              </label>
              <div
                className={`input-shell input-shell-lg ${
                  ignFormatError || (ignTouched && formError && !editingRecord && !isValidIgn(ignInput)) ? "input-error" : ""
                }`}
              >
                <span className="input-leading-icon" aria-hidden="true">
                  <UserRound size={18} />
                </span>
                <input
                  id="link-ign"
                  className="input-field input-mono"
                  type="text"
                  value={editingRecord?.ign ?? ignInput}
                  onChange={(event) => {
                    setIgnInput(event.target.value.replace(/\s+/g, "").slice(0, 16));
                    setFormError(null);
                  }}
                  onBlur={() => setIgnTouched(true)}
                  placeholder="e.g. Vege3"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={16}
                  disabled={editingRecord !== null || submitting}
                  aria-invalid={Boolean(ignFormatError)}
                />
              </div>
              {ignFormatError ? (
                <p className="field-error">
                  <CircleAlert size={14} /> {ignFormatError}
                </p>
              ) : (
                <p className="field-hint">
                  <ShieldCheck size={14} /> 3–16 letters, numbers or underscores.
                </p>
              )}
            </div>

            <div className="field">
              <span className="field-label">Payout coin</span>
              <div className="dash-coin-toggle" role="radiogroup" aria-label="Payout coin">
                {SUPPORTED_COINS.map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    role="radio"
                    aria-checked={coin === candidate}
                    className={`dash-coin-toggle-btn ${coin === candidate ? "is-selected" : ""}`}
                    onClick={() => handleCoinChange(candidate)}
                    disabled={submitting}
                  >
                    <CoinIcon coin={candidate} size={22} /> {COIN_META[candidate].name} ({candidate})
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="link-wallet">
                {COIN_META[coin].name} ({coin}) payout wallet
              </label>
              <div className={`input-shell input-shell-lg ${addressFormatError ? "input-error" : ""}`}>
                <span className="input-leading-icon" aria-hidden="true">
                  <Wallet size={18} />
                </span>
                <input
                  id="link-wallet"
                  className="input-field input-mono"
                  type="text"
                  value={addressInput}
                  onChange={(event) => {
                    setAddressInput(event.target.value.replace(/\s+/g, "").slice(0, 128));
                    setFormError(null);
                  }}
                  onBlur={() => setAddressTouched(true)}
                  placeholder={COIN_META[coin].placeholder}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={128}
                  disabled={submitting}
                  aria-invalid={Boolean(addressFormatError)}
                />
              </div>
              {addressFormatError ? (
                <p className="field-error">
                  <CircleAlert size={14} /> {addressFormatError}
                </p>
              ) : (
                <p className="field-hint">
                  <Coins size={14} /> Double-check it — crypto sent here can&apos;t be reversed.
                </p>
              )}
            </div>

            {!editingRecord ? (
              <div className="field">
                <div className="field-label-row">
                  <label className="field-label" htmlFor="link-amount">
                    Linking payment amount
                  </label>
                  {availability.ok ? (
                    <span className="field-label-meta">
                      Min {formatRawCompact(availability.minRaw)} · Max {formatRawCompact(availability.maxRaw)} coins
                    </span>
                  ) : null}
                </div>
                <div
                  className={`input-shell input-shell-lg ${
                    amountInvalid ? "input-error" : amountParsed?.ok ? "input-valid" : ""
                  }`}
                >
                  <span className="input-leading-icon" aria-hidden="true">
                    <span className="donut-input-coin">D</span>
                  </span>
                  <input
                    id="link-amount"
                    className="input-field input-amount"
                    type="text"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(event) => {
                      setAmountInput(event.target.value.slice(0, 28));
                      setFormError(null);
                    }}
                    placeholder="e.g. 100m"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={submitting}
                    aria-invalid={amountInvalid}
                    aria-describedby="link-amount-feedback"
                  />
                  <span className="input-suffix">coins</span>
                </div>
                <div id="link-amount-feedback" aria-live="polite">
                  {hasAmountInput && amountParsed && !amountParsed.ok ? (
                    <p className="field-error">
                      <CircleAlert size={14} /> {amountParsed.error}
                    </p>
                  ) : null}
                  {amountBelowMinimum && availability.ok && amountRaw !== null ? (
                    <p className="field-error">
                      <CircleAlert size={14} /> Below the live minimum of {formatRawCompact(availability.minRaw)} coins.
                      Add at least {formatRawFull(availability.minRaw - amountRaw)} more coins.
                    </p>
                  ) : null}
                  {amountAboveMaximum && availability.ok ? (
                    <p className="field-error">
                      <CircleAlert size={14} /> Above the live per-payment maximum of{" "}
                      {formatRawCompact(availability.maxRaw)} coins. Choose {formatRawCompact(availability.maxRaw)} or
                      less.
                    </p>
                  ) : null}
                  {amountParsed?.ok && amountRaw !== null && !amountBelowMinimum && !amountAboveMaximum ? (
                    <p className="field-hint">
                      = {formatRawFull(amountRaw)} coins · real sale paid to your saved {coin} wallet.
                    </p>
                  ) : null}
                  {!hasAmountInput ? (
                    <p className="field-hint">
                      Choose any amount within the live limits. Sell more than the minimum while linking and that
                      payment is your payout.
                    </p>
                  ) : null}
                </div>
                {availability.ok ? (
                  <div className="amount-chips" role="group" aria-label="Linking payment presets">
                    {amountPresets.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className={`amount-chip ${value === availability.maxRaw ? "amount-chip-max" : ""} ${
                          amountRaw === value ? "amount-chip-active" : ""
                        }`}
                        onClick={() => {
                          setAmountInput(String(value));
                          setFormError(null);
                        }}
                        disabled={submitting}
                      >
                        {value === availability.maxRaw ? `Max ${formatRawCompact(value)}` : formatRawCompact(value)}
                      </button>
                    ))}
                  </div>
                ) : null}
                {connection === "live" && !availability.ok ? (
                  <div className="inline-alert alert-warning" role="status">
                    <CircleAlert size={18} />
                    <div className="inline-alert-copy">
                      <p className="inline-alert-title">{availability.title}</p>
                      <p>{availability.message}</p>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {formError ? (
              <div className="inline-alert alert-danger" role="alert">
                <CircleAlert size={18} />
                <div className="inline-alert-copy">
                  <p className="inline-alert-title">Couldn&apos;t save that account</p>
                  <p>{formError}</p>
                </div>
              </div>
            ) : null}

            <div className="dash-form-actions">
              <button type="submit" className="btn btn-primary btn-md" disabled={submitting || cooldown.active}>
                {submitting ? (
                  <>
                    <Loader2 size={16} className="icon-spin" /> Checking with AutoSell…
                  </>
                ) : cooldown.active ? (
                  `Try again in ${cooldown.remaining}s`
                ) : editingRecord ? (
                  <>
                    <Check size={16} /> Save wallet changes
                  </>
                ) : (
                  <>
                    <Plus size={16} /> Link account
                  </>
                )}
              </button>
              {onCancel ? (
                <button type="button" className="btn btn-ghost btn-md" onClick={onCancel} disabled={submitting}>
                  {editingRecord ? "Cancel" : "Close"}
                </button>
              ) : null}
            </div>

            <p className="dash-form-note">
              <ShieldCheck size={14} />
              New accounts need a real in-game payment first. If AutoSell asks for verification, you&apos;ll get a code
              instead. Commands expire after 30 minutes.
            </p>
          </form>
        </>
      )}
    </div>
  );
}
