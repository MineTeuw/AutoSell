import type { PublicSale } from "./types";

export type TimelineState = "done" | "active" | "pending" | "alert" | "skipped";

export interface TimelineStep {
  label: string;
  hint?: string;
  state: TimelineState;
}

/**
 * Converts a real AutoSell sale status into the five-stage tracking timeline.
 * Labels adapt for refunds / holds / rejections instead of pretending crypto was sent.
 */
export function buildTimeline(sale: PublicSale | null): TimelineStep[] {
  if (!sale) {
    return [
      { label: "Waiting for in-game payment", hint: "Send the /pay command from your IGN.", state: "active" },
      { label: "Payment detected", hint: "AutoSell sees your payment in game.", state: "pending" },
      { label: "Processing crypto payout", hint: "Payout is prepared and sent.", state: "pending" },
      { label: "Cryptocurrency sent", hint: "A blockchain transaction is created.", state: "pending" },
      { label: "Completed", hint: "Transaction hash and explorer link appear.", state: "pending" },
    ];
  }

  switch (sale.status) {
    case "processing":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment detected", state: "done" },
        { label: "Processing crypto payout", hint: "AutoSell is preparing your payout.", state: "active" },
        { label: "Cryptocurrency sent", state: "pending" },
        { label: "Completed", state: "pending" },
      ];
    case "paid":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment detected", state: "done" },
        { label: "Processing crypto payout", state: "done" },
        { label: "Cryptocurrency sent", state: "done" },
        { label: "Completed", state: "done" },
      ];
    case "held":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment detected", state: "done" },
        { label: "Held for staff review", hint: "No payout yet — AutoSell is reviewing this payment.", state: "alert" },
        { label: "Cryptocurrency sent", state: "skipped" },
        { label: "Completed", state: "pending" },
      ];
    case "unregistered":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment not credited", hint: "Sender was not a linked IGN.", state: "alert" },
        { label: "Processing crypto payout", state: "skipped" },
        { label: "Cryptocurrency sent", state: "skipped" },
        { label: "Completed", state: "skipped" },
      ];
    case "below_minimum":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Below minimum amount", hint: "Payment was under AutoSell's minimum.", state: "alert" },
        { label: "Processing crypto payout", state: "skipped" },
        { label: "Cryptocurrency sent", state: "skipped" },
        { label: "Completed", state: "skipped" },
      ];
    case "refunding":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment detected", state: "done" },
        { label: "Refund in progress", hint: "Returning the in-game money to your IGN.", state: "active" },
        { label: "Refund sent", state: "pending" },
        { label: "Completed", state: "pending" },
      ];
    case "refunded":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment detected", state: "done" },
        { label: "Refund in progress", state: "done" },
        { label: "Refund sent", state: "done" },
        { label: "Completed", state: "done" },
      ];
    case "rejected":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment detected", state: "done" },
        { label: "Payment rejected", hint: "AutoSell did not accept this payment.", state: "alert" },
        { label: "Cryptocurrency sent", state: "skipped" },
        { label: "Completed", state: "skipped" },
      ];
    case "duplicate":
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: "Payment detected", state: "done" },
        { label: "Flagged as duplicate", hint: "No second payout is issued automatically.", state: "alert" },
        { label: "Cryptocurrency sent", state: "skipped" },
        { label: "Completed", state: "pending" },
      ];
    default:
      return [
        { label: "Waiting for in-game payment", state: "done" },
        { label: `Update: ${sale.status.replace(/_/g, " ")}`, hint: sale.message ?? undefined, state: "active" },
        { label: "Processing crypto payout", state: "pending" },
        { label: "Cryptocurrency sent", state: "pending" },
        { label: "Completed", state: "pending" },
      ];
  }
}
