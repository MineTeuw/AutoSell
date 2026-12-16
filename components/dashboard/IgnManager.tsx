"use client";

import {
  Check,
  CircleAlert,
  Coins,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserRound,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useCooldown } from "@/hooks/useCooldown";
import { useNow } from "@/hooks/useNow";
import { addressesEqual, validateWalletAddress } from "@/lib/addresses";
import { ApiClientError, apiFetch, retryAfterSeconds } from "@/lib/client";
import { copyText } from "@/lib/clipboard";
import { COIN_META, SUPPORTED_COINS } from "@/lib/constants";
import { formatDateTime, shortAddress } from "@/lib/format";
import type {
  Coin,
  IgnLookupResponse,
  LinkedIgn,
  PaymentVerificationInfo,
  VerificationInfo,
} from "@/lib/types";
import { ignError, isValidIgn, normalizeIgn } from "@/lib/validation";
import { CoinIcon } from "../CoinIcon";
import { useToast } from "../ToastProvider";
import { VerificationCard, type ActiveVerification } from "../sell/VerificationCard";

interface LastSubmission {
  ign: string;
  coin: Coin;
  address: string;
  payload: Record<string, string>;
}

interface LinkResponse {
  ok: true;
  status: "registered" | "verification_required" | "payment_required";
  ign?: string;
  verification?: VerificationInfo;
  payment?: PaymentVerificationInfo;
}

function scrollToVerificationCard(card: Element | null | undefined) {
  if (!card) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
}

function activeFromResponse(
  data: LinkResponse,
  submission: LastSubmission,
): ActiveVerification | null {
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

export function IgnManager({
  igns,
  onIgnsChanged,
}: {
  igns: LinkedIgn[];
  onIgnsChanged: (igns: LinkedIgn[]) => void;
}) {
  const { toast } = useToast();
  const cooldown = useCooldown();
  const cooldownStart = cooldown.start;
  const tickerNow = useNow(1000, true);

  // ----- List state -----------------------------------------------------------
  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [unlinkBusyFor, setUnlinkBusyFor] = useState<string | null>(null);
  const [coinBusyFor, setCoinBusyFor] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // ----- Add / edit form state ------------------------------------------------
  const [editingIgn, setEditingIgn] = useState<string | null>(null);
  const [ignInput, setIgnInput] = useState("");
  const [coin, setCoin] = useState<Coin>("LTC");
  const [addressInput, setAddressInput] = useState("");
  const [ignTouched, setIgnTouched] = useState(false);
  const [addressTouched, setAddressTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const formCardRef = useRef<HTMLDivElement | null>(null);

  // ----- Verification state ---------------------------------------------------
  const [verification, setVerification] = useState<ActiveVerification | null>(null);
  const verificationRef = useRef<ActiveVerification | null>(null);
  const [verifying, setVerifying] = useState(false);
  const verifyingRef = useRef(false);
  const verifyNextCheckRef = useRef(0);
  const lastSubmissionRef = useRef<LastSubmission | null>(null);

  const editingRecord = editingIgn
    ? igns.find((record) => record.ign.toLowerCase() === editingIgn.toLowerCase()) ?? null
    : null;

  const refreshList = useCallback(async () => {
    setRefreshing(true);
    setListError(null);
    try {
      const data = await apiFetch<{ ok: true; igns: LinkedIgn[] }>("/api/igns", { timeoutMs: 15_000 });
      onIgnsChanged(Array.isArray(data.igns) ? data.igns : []);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not load your linked usernames.";
      setListError(message);
    } finally {
      setRefreshing(false);
    }
  }, [onIgnsChanged]);

  const resetForm = useCallback(() => {
    setEditingIgn(null);
    setIgnInput("");
    setCoin("LTC");
    setAddressInput("");
    setIgnTouched(false);
    setAddressTouched(false);
    setFormError(null);
  }, []);

  const startEdit = (record: LinkedIgn, targetCoin?: Coin) => {
    const startCoin: Coin =
      targetCoin ?? (record.addresses?.[record.coin] ? record.coin : record.addresses?.SOL ? "SOL" : "LTC");
    setEditingIgn(record.ign);
    setIgnInput(record.ign);
    setCoin(startCoin);
    setAddressInput(record.addresses?.[startCoin] ?? "");
    setIgnTouched(false);
    setAddressTouched(false);
    setFormError(null);
    setVerification(null);
    verificationRef.current = null;
    window.setTimeout(() => {
      const card = formCardRef.current;
      if (!card) return;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    }, 60);
  };

  const handleEditCoin = (nextCoin: Coin) => {
    if (nextCoin === coin) return;
    setCoin(nextCoin);
    setAddressInput(editingRecord?.addresses?.[nextCoin] ?? "");
    setAddressTouched(false);
    setFormError(null);
  };

  // ----- Verification polling -------------------------------------------------
  const finishVerification = useCallback(
    async (ign: string) => {
      setVerification(null);
      verificationRef.current = null;
      setVerifying(false);
      verifyingRef.current = false;
      lastSubmissionRef.current = null;
      resetForm();
      await refreshList();
      toast(`${ign} linked to your account.`, "success");
    },
    [refreshList, resetForm, toast],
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
          await finishVerification(current.ign);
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
              ? "Make the payment from your username to finish linking."
              : "Verify your username with the in-game code shown.",
            "info",
          );
          window.setTimeout(() => scrollToVerificationCard(formCardRef.current?.querySelector(".verify-card")), 120);
          return;
        }

        if (response.status === "registered") {
          // Editing a username this account already owns: the server already confirmed the wallet.
          const wasEditing = editingIgn !== null;
          lastSubmissionRef.current = null;
          resetForm();
          await refreshList();
          toast(wasEditing ? "Payout wallet updated." : "Username linked and wallet saved.", "success");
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
          setFormError("Could not link that username right now. Please try again.");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [cooldownStart, editingIgn, refreshList, resetForm, toast],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cooldown.active) return;
    setIgnTouched(true);
    setAddressTouched(true);
    setFormError(null);

    const ign = normalizeIgn(editingIgn ?? ignInput);
    const formatError = ignError(ign);
    if (formatError || !isValidIgn(ign)) {
      setFormError(formatError ?? "Enter a valid Minecraft username.");
      return;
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
    const existingOtherCoin = editingRecord?.addresses?.[coin === "LTC" ? "SOL" : "LTC"];
    if (coin === "LTC") {
      if (existingOtherCoin) payload.sol = existingOtherCoin;
      payload.ltc = normalized;
    } else {
      if (existingOtherCoin) payload.ltc = existingOtherCoin;
      payload.sol = normalized;
    }

    await submitPayload({ ign, coin, address: normalized, payload });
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

  // ----- Card actions ---------------------------------------------------------
  const handleUpdateCoin = async (record: LinkedIgn, nextCoin: Coin) => {
    if (coinBusyFor || unlinkBusyFor) return;
    if (!record.addresses?.[nextCoin]) {
      toast(`Add a ${COIN_META[nextCoin].name} wallet before making it the default.`, "info");
      return;
    }
    if (record.coin === nextCoin) return;
    setCoinBusyFor(record.ign);
    try {
      await apiFetch<{ ok: true }>(`/api/igns/${encodeURIComponent(record.ign)}/coin`, {
        method: "PUT",
        body: { coin: nextCoin.toLowerCase() },
        timeoutMs: 15_000,
      });
      await refreshList();
      toast(`${record.ign} will now pay out in ${nextCoin}.`, "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not update the payout coin.", "error");
    } finally {
      setCoinBusyFor(null);
    }
  };

  const handleUnlink = async (record: LinkedIgn) => {
    if (unlinkBusyFor || coinBusyFor) return;
    const confirmed = window.confirm(
      `Unlink ${record.ign}? This removes its wallet from AutoSell too. Linking it again will need a new payment.`,
    );
    if (!confirmed) return;
    setUnlinkBusyFor(record.ign);
    try {
      await apiFetch<{ ok: true }>(`/api/igns/${encodeURIComponent(record.ign)}`, {
        method: "DELETE",
        timeoutMs: 20_000,
      });
      if (editingIgn && editingIgn.toLowerCase() === record.ign.toLowerCase()) resetForm();
      await refreshList();
      toast(`${record.ign} was unlinked from your account.`, "success");
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not unlink that username.", "error");
    } finally {
      setUnlinkBusyFor(null);
    }
  };

  const handleCopy = async (key: string, text: string, label: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      toast(`${label} copied.`, "success");
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1800);
    } else {
      toast("Couldn't copy automatically — select the address and copy it manually.", "error");
    }
  };

  const ignFormatError = ignTouched ? ignError(editingIgn ?? ignInput) : null;
  const addressFormatError =
    addressTouched && !addressInput.trim() ? `Enter your ${COIN_META[coin].name} payout wallet address.` : null;

  return (
    <section className="dash-block" id="usernames" aria-labelledby="dash-usernames-title">
      <div className="dash-block-head">
        <div>
          <h2 className="dash-block-title" id="dash-usernames-title">
            Linked Minecraft usernames
          </h2>
          <p className="dash-block-desc">Add a username and payout wallet. Only you can see them.</p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => void refreshList()}
          disabled={refreshing}
        >
          <RefreshCw size={14} className={refreshing ? "icon-spin" : ""} /> Refresh
        </button>
      </div>

      {listError ? (
        <div className="inline-alert alert-danger" role="alert" style={{ marginBottom: 14 }}>
          <CircleAlert size={18} />
          <div className="inline-alert-copy">
            <p className="inline-alert-title">Couldn&apos;t refresh your usernames</p>
            <p>{listError}</p>
          </div>
        </div>
      ) : null}

      <div className="dash-manager">
        <div className="dash-ign-cards">
          {igns.length === 0 ? (
            <div className="dash-empty">
              <span className="dash-empty-icon" aria-hidden="true">
                <UserRound size={24} />
              </span>
              <p className="dash-empty-title">No linked usernames yet</p>
              <p className="dash-empty-desc">Use the form to link a username. New usernames need a payment first.</p>
            </div>
          ) : (
            igns.map((record) => {
              const isUnlinking = unlinkBusyFor === record.ign;
              const isCoinBusy = coinBusyFor === record.ign;
              return (
                <article className="dash-ign-card glass-card" key={record.ign}>
                  <div className="dash-ign-card-head">
                    <span className="dash-ign-avatar" aria-hidden="true">
                      {record.ign.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="dash-ign-card-title">
                      <span className="dash-ign-card-name">{record.ign}</span>
                      <span className="dash-ign-card-sub">
                        {record.linkedAt ? `Linked ${formatDateTime(record.linkedAt)}` : "Linked to your account"}
                      </span>
                    </div>
                    <div className="dash-ign-card-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => startEdit(record)}
                        disabled={isUnlinking || submitting}
                      >
                        <Pencil size={13} /> Edit wallet
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs dash-danger-btn"
                        onClick={() => void handleUnlink(record)}
                        disabled={isUnlinking || isCoinBusy || submitting}
                      >
                        {isUnlinking ? <Loader2 size={13} className="icon-spin" /> : <Trash2 size={13} />}
                        {isUnlinking ? "Unlinking…" : "Unlink"}
                      </button>
                    </div>
                  </div>

                  <div className="dash-wallet-rows">
                    {SUPPORTED_COINS.map((candidate) => {
                      const wallet = record.addresses?.[candidate];
                      const isPreferred = record.coin === candidate;
                      const copyKey = `${record.ign}:${candidate}`;
                      return (
                        <div className="dash-wallet-row" key={candidate}>
                          <CoinIcon coin={candidate} size={28} />
                          <div className="dash-wallet-info">
                            <span className="dash-wallet-label">
                              {COIN_META[candidate].name} ({candidate}) {isPreferred ? "· default" : ""}
                            </span>
                            {wallet ? (
                              <span className="dash-wallet-address" title={wallet}>
                                {shortAddress(wallet, 14, 10)}
                              </span>
                            ) : (
                              <span className="dash-wallet-missing">No wallet saved</span>
                            )}
                          </div>
                          {wallet ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void handleUpdateCoin(record, candidate)}
                                disabled={isPreferred || isCoinBusy || isUnlinking}
                                title={isPreferred ? "Already the default payout coin" : `Pay out in ${candidate} by default`}
                              >
                                {isCoinBusy && !isPreferred ? (
                                  <Loader2 size={13} className="icon-spin" />
                                ) : isPreferred ? (
                                  <Check size={13} />
                                ) : null}
                                {isPreferred ? "Default" : `Use ${candidate}`}
                              </button>
                              <button
                                type="button"
                                className="copy-mini"
                                onClick={() => void handleCopy(copyKey, wallet, `${candidate} wallet`)}
                                aria-label={`Copy ${candidate} wallet address`}
                                title={`Copy ${candidate} wallet address`}
                              >
                                {copiedKey === copyKey ? <Check size={13} /> : <Copy size={13} />}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => startEdit(record, candidate)}
                              disabled={isUnlinking || submitting}
                            >
                              <Plus size={13} /> Add
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <div className="dash-ign-form-card glass-card" ref={formCardRef}>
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
              <h3 className="dash-form-title">
                {editingIgn ? <Pencil size={19} /> : <Plus size={19} />}
                {editingIgn ? `Edit ${editingIgn}` : "Link a Minecraft username"}
              </h3>
              <p className="dash-form-desc">
                {editingIgn
                  ? "Pick a coin and enter the new wallet address."
                  : "Linking a new username requires an in-game payment from it first."}
              </p>

              <form className="auth-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
                <div className="field">
                  <label className="field-label" htmlFor="link-ign">
                    Minecraft username (IGN)
                  </label>
                  <div className={`input-shell input-shell-lg ${ignFormatError || (ignTouched && formError && !editingIgn && !isValidIgn(ignInput)) ? "input-error" : ""}`}>
                    <span className="input-leading-icon" aria-hidden="true">
                      <UserRound size={18} />
                    </span>
                    <input
                      id="link-ign"
                      className="input-field input-mono"
                      type="text"
                      value={editingIgn ?? ignInput}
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
                      disabled={editingIgn !== null || submitting}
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
                        onClick={() => (editingIgn ? handleEditCoin(candidate) : setCoin(candidate))}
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

                {formError ? (
                  <div className="inline-alert alert-danger" role="alert">
                    <CircleAlert size={18} />
                    <div className="inline-alert-copy">
                      <p className="inline-alert-title">Couldn&apos;t save that username</p>
                      <p>{formError}</p>
                    </div>
                  </div>
                ) : null}

                <div className="dash-form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary btn-md"
                    disabled={submitting || cooldown.active}
                  >
                    {submitting ? (
                      <>
                        <Loader2 size={16} className="icon-spin" /> Checking with AutoSell…
                      </>
                    ) : cooldown.active ? (
                      `Try again in ${cooldown.remaining}s`
                    ) : editingIgn ? (
                      <>
                        <Check size={16} /> Save wallet changes
                      </>
                    ) : (
                      <>
                        <Plus size={16} /> Link username
                      </>
                    )}
                  </button>
                  {editingIgn ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-md"
                      onClick={resetForm}
                      disabled={submitting}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>

                <p className="dash-form-note">
                  <ShieldCheck size={14} />
                  New usernames need a real in-game payment first. If AutoSell asks for verification, you&apos;ll get a
                  code instead. Commands expire after 30 minutes.
                </p>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
