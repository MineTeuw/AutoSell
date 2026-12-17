"use client";

import { ArrowRight, History, LogOut, UserRound, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useTrackedOrders } from "@/hooks/useTrackedOrders";
import { apiFetch } from "@/lib/client";
import { formatDateTime } from "@/lib/format";
import type { LinkedIgn } from "@/lib/types";
import { IgnManager } from "./IgnManager";
import { SaleHistory } from "./SaleHistory";

export interface DashboardAccount {
  id: string;
  username: string;
  createdAt: string;
}

export function DashboardClient({
  account,
  initialIgns,
}: {
  account: DashboardAccount;
  initialIgns: LinkedIgn[];
}) {
  const router = useRouter();
  const [igns, setIgns] = useState<LinkedIgn[]>(initialIgns);
  const [loggingOut, setLoggingOut] = useState(false);
  // Keeps the transaction list fresh when a tracked order changes in this browser.
  const tracked = useTrackedOrders(account.id);

  const handleIgnsChanged = useCallback((next: LinkedIgn[]) => setIgns(next), []);

  const refreshSignal = useMemo(() => {
    const ignKey = igns
      .map((record) => `${record.ign}:${record.coin}:${record.addresses?.LTC ?? ""}:${record.addresses?.SOL ?? ""}`)
      .join("|");
    const orderKey = tracked.orders
      .map((order) => `${order.id}:${order.saleId ?? 0}:${order.sale?.status ?? ""}`)
      .join("|");
    return `${ignKey}#${orderKey}`;
  }, [igns, tracked.orders]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST", timeoutMs: 12_000 });
    } catch {
      // Even if the request failed, return the visitor to a safe page.
    }
    router.push("/");
    router.refresh();
  };

  const initial = account.username.slice(0, 1).toUpperCase();
  const memberSince = formatDateTime(account.createdAt);

  return (
    <div className="dashboard">
      <div className="container">
        <header className="dash-hero">
          <div className="dash-hero-copy">
            <p className="section-eyebrow">
              <span className="eyebrow-line" aria-hidden="true" /> Dashboard
            </p>
            <h1 className="dash-title">
              Welcome back, <span className="gradient-text">{account.username}</span>
            </h1>
            <p className="dash-subtitle">Manage accounts, track payouts and jump into quick sell.</p>
          </div>

          <div className="dash-account glass-card">
            <span className="dash-avatar" aria-hidden="true">
              {initial}
            </span>
            <div className="dash-account-copy">
              <span className="dash-account-name">{account.username}</span>
              <span className="dash-account-meta">Member since {memberSince}</span>
            </div>
            <div className="dash-account-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleLogout()}
                disabled={loggingOut}
              >
                <LogOut size={15} /> {loggingOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
          </div>
        </header>

        <nav className="dash-quicknav" aria-label="Dashboard sections">
          <Link href="/sell">
            <Zap size={15} /> Quick sell
          </Link>
          <a href="#usernames">
            <UserRound size={15} /> Linked accounts
          </a>
          <a href="#history">
            <History size={15} /> Transactions
          </a>
        </nav>

        <section className="dash-cta glass-card" aria-labelledby="dash-cta-title">
          <div className="dash-cta-copy">
            <span className="dash-cta-icon" aria-hidden="true">
              <Zap size={20} />
            </span>
            <div>
              <h2 className="dash-cta-title" id="dash-cta-title">
                Quick sell has its own page
              </h2>
              <p className="dash-cta-desc">Sell from any linked account in three steps.</p>
            </div>
          </div>
          <Link href="/sell" className="btn btn-primary btn-md">
            Open quick sell <ArrowRight size={17} />
          </Link>
        </section>

        <IgnManager igns={igns} onIgnsChanged={handleIgnsChanged} />

        <SaleHistory igns={igns} refreshSignal={refreshSignal} />
      </div>
    </div>
  );
}
