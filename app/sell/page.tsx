import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { QuickSellClient } from "@/components/sell/QuickSellClient";
import { listLinkedIgnsForAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import type { LinkedIgn } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quick sell — Ender's AutoSell",
  description: "Sell DonutSMP coins for Litecoin or Solana from any linked Minecraft account.",
  robots: { index: false, follow: false },
};

export default async function SellPage() {
  let account = null;
  try {
    account = await getCurrentAccount();
  } catch {
    account = null;
  }
  if (!account) redirect("/login");

  let igns: LinkedIgn[] = [];
  try {
    igns = await listLinkedIgnsForAccount(account.id);
  } catch {
    igns = [];
  }

  return (
    <QuickSellClient
      account={{ id: account.id, username: account.username, createdAt: account.createdAt }}
      initialIgns={igns}
    />
  );
}
