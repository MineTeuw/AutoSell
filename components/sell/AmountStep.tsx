"use client";

import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  Loader2,
  Split,
  TrendingUp,
  WifiOff,
} from "lucide-react";
import { estimatePayout, parseAmountInput, splitIntoPayments } from "@/lib/amount";
import { getSaleAvailability } from "@/lib/autosell";
import { COIN_META } from "@/lib/constants";
import {
  formatCrypto,
  formatRawCompact,
  formatRawFull,
  formatUsd,
  formatUsdPrecise,
} from "@/lib/format";
import type { Coin, PublicStatus } from "@/lib/types";
import { CoinIcon } from "../CoinIcon";

interface AmountStepProps {
  status: PublicStatus | null;
  connection: string;
  coin: Coin;
  amountInput: string;
  onAmountChange: (value: string) => void;
  onBack: () => void;
  onContinue: (raw: number, parts: number[], splitNeeded: boolean) => void;
  /** Optional step label override (used by the dashboard's 3-step flow). */
  kicker?: string;
  backLabel?: string;
}

const CHIP_VALUES = [100_000_000, 250_000_000, 500_000_000, 1_000_000_000];

function chipLabel(raw: number): string {
  return formatRawCompact(raw);
}

export function AmountStep({
  status,
  connection,
  coin,
  amountInput,
  onAmountChange,
  onBack,
  onContinue,
  kicker,
  backLabel,
}: AmountStepProps) {
  const meta = COIN_META[coin];
  const availability = getSaleAvailability(status, coin);
  const connectionLive = connection === "live";
  const hasInput = amountInput.trim().length > 0;
  const parsed = hasInput ? parseAmountInput(amountInput) : null;
  const raw = parsed?.ok ? parsed.raw : null;

  const split = raw !== null && availability.ok ? splitIntoPayments(raw, availability.minRaw, availability.maxRaw) : null;
  const belowMinimum = raw !== null && availability.ok && raw < availability.minRaw;
  const overMaximum = raw !== null && availability.ok && raw > availability.maxRaw;

  const estimate =
    raw !== null && availability.ok
      ? estimatePayout(availability.rateUsdPerBillion, availability.feeUsd, availability.priceUsd, raw)
      : null;

  const chips: Array<{ label: string; raw: number; inputValue: string; max?: boolean }> = availability.ok
    ? [
        ...CHIP_VALUES.map((value) => ({
          label: chipLabel(value),
          raw: value,
          inputValue: chipLabel(value),
        })),
        {
          label: `Max ${coin}`,
          raw: availability.maxRaw,
          inputValue: chipLabel(availability.maxRaw),
          max: true,
        },
      ]
    : [];

  const canContinue =
    connectionLive && availability.ok && parsed?.ok === true && split?.ok === true && !belowMinimum;
  const activeChip = raw !== null ? chips.find((chip) => chip.raw === raw) : undefined;

  const handleContinue = () => {
    if (!canContinue || raw === null || !split || !split.ok) return;
    onContinue(raw, split.parts, split.needed);
  };

  return (
    <div className="step-body step-anim" key="step-4">
      <div className="step-head">
        <p className="step-kicker">{kicker ?? "Step 04 · Amount"}</p>
        <h3 className="step-title">How much do you want to sell?</h3>
        <p className="step-desc">
          Type an amount like <span className="mono">150m</span> or <span className="mono">1.5b</span>, or pick a quick
          amount.
        </p>
      </div>

      {!connectionLive ? (
        <div className="inline-alert alert-warning" role="status">
          <WifiOff size={18} />
          <div className="inline-alert-copy">
            <p className="inline-alert-title">Waiting for live status</p>
            <p>Reconnecting to AutoSell…</p>
          </div>
        </div>
      ) : null}

      {connectionLive && !availability.ok ? (
        <div className="inline-alert alert-danger" role="alert">
          <CircleAlert size={18} />
          <div className="inline-alert-copy">
            <p className="inline-alert-title">{availability.title}</p>
            <p>{availability.message}</p>
          </div>
        </div>
      ) : null}

      <div className="field">
        <div className="field-label-row">
          <label className="field-label" htmlFor="amount-input">
            Amount to sell
          </label>
          {availability.ok ? (
            <span className="field-label-meta">
              Min {formatRawCompact(availability.minRaw)} · Max {formatRawCompact(availability.maxRaw)} coins per
              payment
            </span>
          ) : null}
        </div>

        <div
          className={`input-shell input-shell-xl ${
            (hasInput && parsed && !parsed.ok) || belowMinimum ? "input-error" : parsed?.ok ? "input-valid" : ""
          }`}
        >
          <span className="input-leading-icon" aria-hidden="true">
            <span className="donut-input-coin">D</span>
          </span>
          <input
            id="amount-input"
            className="input-field input-amount"
            type="text"
            inputMode="decimal"
            value={amountInput}
            onChange={(event) => onAmountChange(event.target.value.slice(0, 28))}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                handleContinue();
              }
            }}
            placeholder="e.g. 150m"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={Boolean((hasInput && parsed && !parsed.ok) || belowMinimum)}
            aria-describedby="amount-feedback"
          />
          <span className="input-suffix">coins</span>
        </div>

        <div id="amount-feedback" aria-live="polite">
          {hasInput && parsed && !parsed.ok ? (
            <p className="field-error">
              <CircleAlert size={14} /> {parsed.error}
            </p>
          ) : null}
          {parsed?.ok && raw !== null ? (
            <p className={`field-hint ${belowMinimum ? "field-error" : ""}`}>
              {belowMinimum && availability.ok ? (
                <>
                  <CircleAlert size={14} /> Below the minimum of {formatRawCompact(availability.minRaw)} coins. Add at
                  least {formatRawFull(availability.minRaw - raw)} more coins.
                </>
              ) : (
                <> = {formatRawFull(raw)} DonutSMP coins</>
              )}
            </p>
          ) : null}
          {!hasInput ? <p className="field-hint">Use k, m or b — e.g. 250m or 1.5b.</p> : null}
        </div>

        {availability.ok ? (
          <div className="amount-chips" role="group" aria-label="Quick amounts">
            {chips.map((chip) => (
              <button
                key={`${chip.label}-${chip.raw}`}
                type="button"
                className={`amount-chip ${chip.max ? "amount-chip-max" : ""} ${
                  activeChip && activeChip.label === chip.label ? "amount-chip-active" : ""
                }`}
                onClick={() => onAmountChange(chip.inputValue)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {overMaximum && split?.ok ? (
        <div className="split-card">
          <div className="split-head">
            <span className="split-icon" aria-hidden="true">
              <Split size={19} />
            </span>
            <div>
              <p className="split-title">This amount needs {split.parts.length} in-game payments</p>
              <p className="split-desc">
                Above the single-payment limit of{" "}
                <strong>{formatRawCompact(availability.ok ? availability.maxRaw : 0)} coins</strong>. We&apos;ll split
                it for you:
              </p>
            </div>
          </div>

          <div className={`split-parts split-parts-${Math.min(split.parts.length, 4)}`}>
            {split.parts.map((part, index) => (
              <div className="split-part" key={`${index}-${part}`}>
                <span className="split-part-label">Payment {index + 1}</span>
                <strong>{formatRawFull(part)}</strong>
                <span className="split-part-compact">{formatRawCompact(part)} coins</span>
              </div>
            ))}
          </div>

          <p className="split-foot">
            Get payment 1 first; the next command appears once it&apos;s confirmed.
          </p>
        </div>
      ) : null}

      {overMaximum && split && !split.ok ? (
        <div className="inline-alert alert-danger" role="alert">
          <CircleAlert size={18} />
          <div className="inline-alert-copy">
            <p className="inline-alert-title">This amount can&apos;t be split right now</p>
            <p>{split.error}</p>
          </div>
        </div>
      ) : null}

      <div className="estimate-card">
        <div className="estimate-top">
          <div className="estimate-top-left">
            <span className="estimate-icon" aria-hidden="true">
              <TrendingUp size={17} />
            </span>
            <div>
              <p className="estimate-label">Estimated payout</p>
              <p className="estimate-coin-line">
                <CoinIcon coin={coin} size={22} /> {meta.name} ({coin})
              </p>
            </div>
          </div>
          {availability.ok ? (
            <span className="estimate-rate">
              {formatUsd(availability.rateUsdPerBillion)} <span>/ 1B coins</span>
            </span>
          ) : null}
        </div>

        <div className="estimate-rows">
          <div className="estimate-row">
            <span>Payout value</span>
            <strong>{estimate ? formatUsdPrecise(estimate.usdValue) : "—"}</strong>
          </div>
          <div className="estimate-row">
            <span>Network fee</span>
            <strong>
              {estimate ? (estimate.feeUsd > 0 ? formatUsdPrecise(estimate.feeUsd) : "No fee") : "—"}
            </strong>
          </div>
          <div className="estimate-row estimate-row-total">
            <div>
              <span>You receive (estimated)</span>
              {estimate?.coinPriceUsd ? (
                <small>Indicative {coin} price: {formatUsdPrecise(estimate.coinPriceUsd)}</small>
              ) : (
                <small>Final {coin} amount is calculated by AutoSell at payout</small>
              )}
            </div>
            <strong className="estimate-receive">
              {raw === null ? (
                <span className="estimate-placeholder">Enter an amount</span>
              ) : estimate && estimate.cryptoAmount !== null ? (
                <>
                  {formatCrypto(estimate.cryptoAmount, 8)} <span>{coin}</span>
                </>
              ) : (
                <span className="estimate-placeholder">Calculated at payout</span>
              )}
            </strong>
          </div>
        </div>

      </div>

      <div className="step-footer">
        <button type="button" className="btn btn-ghost btn-md" onClick={onBack}>
          <ArrowLeft size={17} /> {backLabel ?? "Back"}
        </button>
        <button type="button" className="btn btn-primary btn-md" onClick={handleContinue} disabled={!canContinue}>
          {!connectionLive ? (
            <>
              Waiting for status <Loader2 size={17} className="icon-spin" />
            </>
          ) : split?.ok && split.needed ? (
            <>
              Continue with payment 1 of {split.parts.length} <ArrowRight size={17} />
            </>
          ) : (
            <>
              Continue to review <ArrowRight size={17} />
            </>
          )}
        </button>
      </div>
    </div>
  );
}
