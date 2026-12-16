"use client";

import { useCallback, useRef, useState } from "react";
import type { useCooldown } from "./useCooldown";
import type { TrackedOrdersApi } from "./useTrackedOrders";
import { getSaleAvailability, getReasonCopy } from "@/lib/autosell";
import { resolvePaymentCommand } from "@/lib/amount";
import { ApiClientError, apiFetch, retryAfterSeconds } from "@/lib/client";
import { formatRawCompact } from "@/lib/format";
import type {
  Coin,
  PaymentPlan,
  SellBlocked,
  SellInstructionResponse,
  SellResponse,
  TrackedOrder,
} from "@/lib/types";
import { useStatus } from "@/components/StatusProvider";
import { useToast } from "@/components/ToastProvider";
import type { SellErrorInfo } from "@/components/sell/SellStep";

interface RequestInstructionOptions {
  ign: string;
  coin: Coin;
  amountRaw: number;
  plan: PaymentPlan | null;
  context: "review" | "plan";
  planOrderId?: string;
}

function scrollToElement(id: string, block: ScrollLogicalPosition = "start") {
  const element = document.getElementById(id);
  if (!element) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block });
}

/**
 * Creates real AutoSell payment instructions for the signed-in dashboard:
 * always checks fresh live status first, never continues when buying is false,
 * respects the authoritative limits, and uses a short-lived Idempotency-Key.
 */
export function useSellInstructions({
  tracked,
  cooldown,
  onOrderActivated,
}: {
  tracked: TrackedOrdersApi;
  cooldown: ReturnType<typeof useCooldown>;
  onOrderActivated: (order: TrackedOrder) => void;
}) {
  const { refreshStatus } = useStatus();
  const { toast } = useToast();
  const cooldownStart = cooldown.start;
  const cooldownActive = cooldown.active;

  const [submitting, setSubmitting] = useState(false);
  const [sellError, setSellError] = useState<SellErrorInfo | null>(null);
  const [planBusyFor, setPlanBusyFor] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planErrorFor, setPlanErrorFor] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const idemRef = useRef<{ signature: string; key: string; expiresAt: number } | null>(null);

  const clearErrors = useCallback(() => {
    setSellError(null);
    setPlanError(null);
    setPlanErrorFor(null);
  }, []);

  const requestInstruction = useCallback(
    async (options: RequestInstructionOptions) => {
      if (inFlightRef.current) return;
      const targetIgn = options.ign.trim();
      const targetCoin = options.coin;
      if (!targetCoin || !targetIgn || cooldownActive) return;

      inFlightRef.current = true;
      const isPlan = options.context === "plan";
      if (isPlan) {
        setPlanBusyFor(options.planOrderId ?? null);
        setPlanError(null);
        setPlanErrorFor(options.planOrderId ?? null);
      } else {
        setSubmitting(true);
        setSellError(null);
      }

      const fail = (error: SellErrorInfo) => {
        if (isPlan) {
          setPlanError(error.message);
        } else {
          setSellError(error);
        }
      };

      try {
        // 1) Live status check before allowing a sale (fresh, bypassing the short cache).
        const fresh = await refreshStatus({ fresh: true });
        if (fresh.error || !fresh.status) {
          fail({
            title: "Live status unavailable",
            message:
              "We couldn't confirm that AutoSell is buying right now, so no payment instruction was created. Wait a moment and try again.",
          });
          return;
        }

        const freshAvailability = getSaleAvailability(fresh.status, targetCoin);
        if (!freshAvailability.ok) {
          fail({
            title: "AutoSell is not buying right now",
            message: freshAvailability.message,
            code: freshAvailability.reason,
          });
          void refreshStatus();
          return;
        }

        if (options.amountRaw < freshAvailability.minRaw || options.amountRaw > freshAvailability.maxRaw) {
          fail({
            title: "Sale limits changed",
            message: `The single-payment range for ${targetCoin} is now ${formatRawCompact(freshAvailability.minRaw)}–${formatRawCompact(freshAvailability.maxRaw)} coins. No payment command was created — go back to the amount step and review it.`,
          });
          void refreshStatus({ fresh: true });
          return;
        }

        // 2) POST /sell through our server route with an idempotency key (prevents double submissions).
        const signature = `${targetIgn.toLowerCase()}:${targetCoin}:${options.amountRaw}`;
        let idem = idemRef.current;
        if (!idem || idem.signature !== signature || idem.expiresAt < Date.now()) {
          idem = { signature, key: crypto.randomUUID(), expiresAt: Date.now() + 20_000 };
          idemRef.current = idem;
        }

        const data = await apiFetch<SellResponse>("/api/sell", {
          method: "POST",
          headers: { "Idempotency-Key": idem.key },
          body: { ign: targetIgn, coin: targetCoin.toLowerCase() },
          timeoutMs: 25_000,
        });

        if (!data || data.buying !== true) {
          const blocked = data as SellBlocked;
          const copy = getReasonCopy(blocked?.reason, blocked?.message);
          fail({
            title: "AutoSell is not buying right now",
            message: blocked?.message || copy.message || "Do not send a payment. Please check back shortly.",
            code: copy.reason,
          });
          void refreshStatus();
          return;
        }

        const instruction = data as SellInstructionResponse;

        // 3) Respect the authoritative limits returned by POST /sell.
        if (options.amountRaw < instruction.minRaw || options.amountRaw > instruction.maxRaw) {
          fail({
            title: "Sale limits changed",
            message: `AutoSell's single-payment range is now ${formatRawCompact(instruction.minRaw)}–${formatRawCompact(instruction.maxRaw)} coins. No payment instruction was saved — review your amount and try again.`,
          });
          void refreshStatus({ fresh: true });
          return;
        }

        const resolved = resolvePaymentCommand(instruction.command, instruction.payTo, options.amountRaw);
        if (resolved.amountRaw < instruction.minRaw || resolved.amountRaw > instruction.maxRaw) {
          fail({
            title: "Payment instruction out of range",
            message:
              "AutoSell returned a payment instruction outside its current limits, so we didn't save it. No payment is needed — please try again.",
          });
          return;
        }

        const localNow = new Date();
        const baseline = Math.max(0, Number(instruction.baselineLastSaleId) || 0);
        const order: TrackedOrder = {
          id: crypto.randomUUID(),
          createdAt: localNow.toISOString(),
          ign: targetIgn,
          coin: targetCoin,
          amountRaw: resolved.amountRaw,
          payoutAddress: instruction.payoutAddress,
          payTo: instruction.payTo,
          command: resolved.command,
          rawCommand: instruction.command,
          validForSec: instruction.validForSec,
          expiresAt: localNow.getTime() + instruction.validForSec * 1000,
          baselineLastSaleId: baseline,
          cursor: baseline,
          saleId: null,
          sale: null,
          plan: options.plan,
          lastPolledAt: null,
          pollError: null,
        };

        tracked.addOrder(order);
        onOrderActivated(order);
        idemRef.current = null;
        setPlanError(null);
        setPlanErrorFor(null);
        setSellError(null);
        toast(
          isPlan && options.plan
            ? `Payment ${options.plan.index + 1} of ${options.plan.parts.length} command ready.`
            : "Payment instruction ready. Pay from your linked IGN only.",
          "success",
        );
        window.setTimeout(() => scrollToElement("order-tracker", "start"), 220);
      } catch (caught) {
        if (caught instanceof ApiClientError) {
          if (caught.status === 429 || (caught.retryAfter !== null && caught.status !== 0)) {
            const wait = retryAfterSeconds(caught, 30);
            cooldownStart(wait);
            fail({
              title: "Too many requests",
              message:
                caught.code === "rate_limited"
                  ? `You're going a little fast. Wait ${wait} seconds, then try again.`
                  : `AutoSell's request limit was reached. Wait ${wait} seconds, then try again.`,
              code: "rate_limited",
            });
          } else if (caught.status === 401) {
            fail({ title: "Session expired", message: "Please sign in again to start a sale.", code: "unauthorized" });
          } else if (caught.status === 404 || caught.code === "not_yours" || caught.code === "not_linked") {
            fail({
              title: "This username isn't linked to your account",
              message: caught.message,
              code: caught.code,
            });
            void refreshStatus();
          } else if (caught.status === 409) {
            fail({ title: "Sale blocked by AutoSell", message: caught.message, code: caught.code });
            void refreshStatus();
          } else if (caught.status === 503) {
            fail({ title: "AutoSell is temporarily unavailable", message: caught.message, code: caught.code });
          } else {
            fail({ title: "Couldn't create your payment instruction", message: caught.message, code: caught.code });
          }
        } else {
          fail({
            title: "Couldn't create your payment instruction",
            message: "Something went wrong. No payment is needed yet — please try again.",
            code: "unknown",
          });
        }
      } finally {
        inFlightRef.current = false;
        setSubmitting(false);
        setPlanBusyFor(null);
      }
    },
    [cooldownActive, cooldownStart, onOrderActivated, refreshStatus, toast, tracked],
  );

  return {
    submitting,
    sellError,
    planBusyFor,
    planError,
    planErrorFor,
    requestInstruction,
    clearErrors,
    setSellError,
  };
}
