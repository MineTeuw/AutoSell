import type { Metadata } from "next";
import { QuickBuy } from "@/components/buy/QuickBuy";
import { listLinkedIgnsForAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import type { LinkedIgn } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quick Buy — buy DonutSMP coins with crypto | Ender's AutoSell",
  description:
    "Buy DonutSMP coins with crypto through AutoBuy: live selling status, a real crypto invoice with a clear maximum and expiry, and live delivery tracking.",
  keywords: [
    "buy DonutSMP coins",
    "DonutSMP coins with crypto",
    "DonutSMP AutoBuy",
    "Ender's AutoSell Quick Buy",
  ],
};

export default async function BuyPage() {
  let account = null;
  try {
    account = await getCurrentAccount();
  } catch {
    account = null;
  }

  let linkedIgns: string[] = [];
  if (account) {
    try {
      const igns: LinkedIgn[] = await listLinkedIgnsForAccount(account.id);
      const seen = new Set<string>();
      for (const record of igns) {
        const name = typeof record.ign === "string" ? record.ign.trim() : "";
        const key = name.toLowerCase();
        if (!name || seen.has(key)) continue;
        seen.add(key);
        linkedIgns.push(name);
      }
    } catch {
      linkedIgns = [];
    }
  }

  return (
    <QuickBuy
      signedIn={Boolean(account)}
      username={account?.username ?? null}
      linkedIgns={linkedIgns}
    />
  );
}
