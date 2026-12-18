import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TransactionsClient } from "@/components/dashboard/TransactionsClient";
import { listLinkedIgnsForAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import type { LinkedIgn } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Transactions — Ender's AutoSell",
  description: "View sales and crypto payouts from your linked DonutSMP Minecraft accounts.",
  robots: { index: false, follow: false },
};

export default async function TransactionsPage() {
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
    <TransactionsClient
      account={{ id: account.id, username: account.username, createdAt: account.createdAt }}
      initialIgns={igns}
    />
  );
}
