"use client";

import { LayoutDashboard, UserRound, Zap } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { useTrackedOrders } from "@/hooks/useTrackedOrders";
import { formatDateTime } from "@/lib/format";
import type { LinkedIgn } from "@/lib/types";
import type { PageAccount } from "./AccountsClient";
import { SaleHistory } from "./SaleHistory";

export function TransactionsClient({
  account,
  initialIgns,
}: {
  account: PageAccount;
  initialIgns: LinkedIgn[];
}) {
  // Keeps the transaction list fresh when a tracked order updates in this browser.
  const tracked = useTrackedOrders(account.id);

  const refreshSignal = useMemo(() => {
    const ignKey = initialIgns
      .map((record) => `${record.ign}:${record.coin}:${record.addresses?.LTC ?? ""}:${record.addresses?.SOL ?? ""}`)
      .join("|");
    const orderKey = tracked.orders
      .map((order) => `${order.id}:${order.saleId ?? 0}:${order.sale?.status ?? ""}`)
      .join("|");
    return `${ignKey}#${orderKey}`;
  }, [initialIgns, tracked.orders]);

  const initial = account.username.slice(0, 1).toUpperCase();
  const accountCount = initialIgns.length === 1 ? "1 linked account" : `${initialIgns.length} linked accounts`;

  return (
    <div className="dashboard quick-page">
      <div className="container">
        <header className="dash-hero">
          <div className="dash-hero-copy">
            <p className="section-eyebrow">
              <span className="eyebrow-line" aria-hidden="true" /> Transactions
            </p>
            <h1 className="dash-title">
              Sales &amp; <span className="gradient-text">payouts</span>
            </h1>
            <p className="dash-subtitle">
              Every sale from your linked Minecraft accounts, newest first. Only you can see this.
            </p>
          </div>

          <div className="dash-account glass-card">
            <span className="dash-avatar" aria-hidden="true">
              {initial}
            </span>
            <div className="dash-account-copy">
              <span className="dash-account-name">{account.username}</span>
              <span className="dash-account-meta">
                {accountCount} · Member since {formatDateTime(account.createdAt)}
              </span>
            </div>
            <div className="dash-account-actions">
              <Link href="/dashboard" className="btn btn-ghost btn-sm">
                <LayoutDashboard size={15} /> Dashboard
              </Link>
            </div>
          </div>
        </header>

        <nav className="dash-quicknav" aria-label="Transactions navigation">
          <Link href="/sell">
            <Zap size={15} /> Quick sell
          </Link>
          <Link href="/accounts">
            <UserRound size={15} /> Linked accounts
          </Link>
          <Link href="/dashboard">
            <LayoutDashboard size={15} /> Dashboard
          </Link>
        </nav>

        <SaleHistory igns={initialIgns} refreshSignal={refreshSignal} />
      </div>
    </div>
  );
}
