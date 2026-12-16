"use client";

import { History, LogOut, UserRound, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useTrackedOrders } from "@/hooks/useTrackedOrders";
import { apiFetch } from "@/lib/client";
import { formatDateTime } from "@/lib/format";
import type { LinkedIgn } from "@/lib/types";
import { DashboardSell } from "./DashboardSell";
import { IgnManager } from "./IgnManager";
import { SaleHistory } from "./SaleHistory";

export interface DashboardAccount {
  id: string;
  username: string;
  createdAt: string;
}

function scrollToId(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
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

  const handleManageIgns = useCallback(() => scrollToId("usernames"), []);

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
            <p className="dash-subtitle">
              Sell coins from your linked usernames, track payouts and manage wallets.
            </p>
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
          <a href="#sell">
            <Zap size={15} /> Quick sell
          </a>
          <a href="#usernames">
            <UserRound size={15} /> Linked usernames
          </a>
          <a href="#history">
            <History size={15} /> Transactions
          </a>
        </nav>

        <DashboardSell
          accountId={account.id}
          username={account.username}
          igns={igns}
          tracked={tracked}
          onManageIgns={handleManageIgns}
        />

        <IgnManager igns={igns} onIgnsChanged={handleIgnsChanged} />

        <SaleHistory igns={igns} refreshSignal={refreshSignal} />
      </div>
    </div>
  );
}
