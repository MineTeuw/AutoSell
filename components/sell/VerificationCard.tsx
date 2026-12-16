"use client";

import {
  Check,
  Clock,
  Copy,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { useState } from "react";
import { copyText } from "@/lib/clipboard";
import { formatCountdown, formatRawCompact } from "@/lib/format";
import type { PaymentVerificationInfo, VerificationInfo } from "@/lib/types";
import { useToast } from "../ToastProvider";

interface ActiveVerificationBase {
  ign: string;
  coin: "LTC" | "SOL";
  address: string;
  startedAt: number;
  expiresAtMs: number;
}

export type ActiveVerification =
  | (ActiveVerificationBase & { kind: "code"; info: VerificationInfo })
  | (ActiveVerificationBase & { kind: "payment"; info: PaymentVerificationInfo });

interface VerificationCardProps {
  verification: ActiveVerification;
  remainingSec: number;
  checking: boolean;
  onCheck: () => void;
  onRestart: () => void;
}

export function VerificationCard({ verification, remainingSec, checking, onCheck, onRestart }: VerificationCardProps) {
  const { toast } = useToast();
  const [copied, setCopied] = useState<"code" | "command" | null>(null);
  const expired = remainingSec <= 0;
  const isPayment = verification.kind === "payment";
  const { info } = verification;

  const handleCopy = async (kind: "code" | "command") => {
    const text =
      kind === "command"
        ? info.command
        : verification.kind === "payment"
          ? String(verification.info.amountRaw)
          : verification.info.code;
    const ok = await copyText(text);
    if (ok) {
      setCopied(kind);
      toast(
        kind === "command"
          ? "Command copied."
          : isPayment
            ? "Amount copied."
            : "Verification code copied.",
        "success",
      );
      window.setTimeout(() => setCopied(null), 2200);
    } else {
      toast("Couldn't copy automatically — select the text and copy it manually.", "error");
    }
  };

  return (
    <div className={`verify-card ${expired ? "verify-card-expired" : ""}`} aria-live="polite">
      <div className="verify-head">
        <span className="verify-icon" aria-hidden="true">
          <ShieldCheck size={22} />
        </span>
        <div>
          <p className="verify-kicker">{isPayment ? "Payment verification" : "Ownership verification"}</p>
          <h4 className="verify-title">
            {expired
              ? isPayment
                ? "Payment request expired"
                : "Verification code expired"
              : isPayment
                ? `Confirm ${verification.ign} with a payment`
                : `Verify ${verification.ign} is yours`}
          </h4>
        </div>
        <span className={`verify-timer ${remainingSec <= 300 ? "verify-timer-low" : ""}`}>
          <Timer size={14} />
          {expired ? "Expired" : formatCountdown(remainingSec)}
        </span>
      </div>

      {expired ? (
        <>
          <p className="verify-text">
            {isPayment ? (
              <>
                Request expired. Get a fresh command and pay from <strong>{verification.ign}</strong>.
              </>
            ) : (
              <>
                Code expired. Request a fresh one and send it from <strong>{verification.ign}</strong>.
              </>
            )}
          </p>
          <div className="verify-actions">
            <button type="button" className="btn btn-primary btn-md" onClick={onRestart}>
              <RefreshCw size={16} /> Get a new command
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="verify-text">
            {isPayment ? (
              <>
                Pay from <strong>{verification.ign}</strong> in DonutSMP to link it. This is a real sale — the{" "}
                {verification.coin} payout goes to your saved wallet.
              </>
            ) : (
              <>
                <strong>{verification.ign}</strong> is already on AutoSell. Run this verification payment from{" "}
                <strong>{verification.ign}</strong> to prove it&apos;s yours.
              </>
            )}
          </p>

          <div className="verify-code-row">
            <div className="verify-code-box">
              <span className="verify-code-label">{isPayment ? "Amount to pay" : "Verification code"}</span>
              <strong className="verify-code">
                {verification.kind === "payment"
                  ? `${formatRawCompact(verification.info.amountRaw)} coins`
                  : verification.info.code}
              </strong>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void handleCopy("code")}
              aria-label={isPayment ? "Copy amount" : "Copy verification code"}
            >
              {copied === "code" ? <Check size={15} /> : <Copy size={15} />}
              {copied === "code" ? "Copied" : isPayment ? "Copy amount" : "Copy code"}
            </button>
          </div>

          <div className="verify-command">
            <div className="verify-command-head">
              <span>Minecraft command</span>
              <span className="verify-exact">Run from {verification.ign}</span>
            </div>
            <div className="verify-command-row">
              <code>{info.command}</code>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleCopy("command")}
              >
                {copied === "command" ? <Check size={15} /> : <Copy size={15} />}
                {copied === "command" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <ul className="verify-points">
            <li>
              <Clock size={14} /> Run it in DonutSMP chat from <strong>{verification.ign}</strong> before the timer ends.
            </li>
            {isPayment ? (
              <li>
                <ShieldCheck size={14} /> Real sale — the payout goes to your saved {verification.coin} wallet.
              </li>
            ) : (
              <li>
                <ShieldCheck size={14} /> Verification only — the code amount isn&apos;t paid out.
              </li>
            )}
          </ul>

          <div className="verify-actions">
            <button type="button" className="btn btn-primary btn-md" onClick={onCheck} disabled={checking}>
              {checking ? (
                <>
                  <Loader2 size={16} className="icon-spin" /> Checking…
                </>
              ) : (
                <>
                  <RefreshCw size={16} /> I&apos;ve paid — check now
                </>
              )}
            </button>
            <span className="verify-auto">
              <span className="verify-auto-dot" aria-hidden="true" /> Auto-checking · links automatically
            </span>
          </div>
        </>
      )}
    </div>
  );
}
