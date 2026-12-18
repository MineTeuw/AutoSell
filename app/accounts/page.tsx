import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountsClient } from "@/components/dashboard/AccountsClient";
import { listLinkedIgnsForAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import type { LinkedIgn } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Linked accounts — Ender's AutoSell",
  description: "Link DonutSMP Minecraft accounts and manage Litecoin or Solana payout wallets.",
  robots: { index: false, follow: false },
};

export default async function AccountsPage() {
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
    <AccountsClient
      account={{ id: account.id, username: account.username, createdAt: account.createdAt }}
      initialIgns={igns}
    />
  );
}
