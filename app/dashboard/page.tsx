import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { listLinkedIgnsForAccount } from "@/lib/server/account-igns";
import { getCurrentAccount } from "@/lib/server/auth";
import type { LinkedIgn } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard — Ender's AutoSell",
  description: "Manage your linked DonutSMP usernames, sell for Litecoin or Solana and track your payouts.",
  robots: { index: false, follow: false },
};

export default async function DashboardPage() {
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
    <DashboardClient
      account={{ id: account.id, username: account.username, createdAt: account.createdAt }}
      initialIgns={igns}
    />
  );
}
