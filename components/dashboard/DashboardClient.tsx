"use client";

import { ArrowRight, History, LogOut, ShoppingCart, UserRound, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch } from "@/lib/client";
import { formatDateTime } from "@/lib/format";
import type { LinkedIgn } from "@/lib/types";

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
  const [loggingOut, setLoggingOut] = useState(false);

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
  const accountCount = initialIgns.length === 1 ? "1 linked account" : `${initialIgns.length} linked accounts`;

  return (
    <div className="dashboard dashboard-hub-page">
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
              Jump into quick sell or quick buy, manage linked accounts or review your transactions.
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

        <nav className="dash-hub" aria-label="Dashboard shortcuts">
          <Link href="/sell" className="dash-hub-card dash-hub-card-primary glass-card">
            <span className="dash-hub-icon" aria-hidden="true">
              <Zap size={22} />
            </span>
            <h2 className="dash-hub-title">Quick sell</h2>
            <p className="dash-hub-desc">
              Pick a linked account, enter an amount and get your live in-game <span className="mono">/pay</span>{" "}
              command with payout tracking.
            </p>
            <span className="dash-hub-action">
              Open quick sell <ArrowRight size={16} />
            </span>
          </Link>

          <Link href="/buy" className="dash-hub-card glass-card">
            <span className="dash-hub-icon" aria-hidden="true">
              <ShoppingCart size={22} />
            </span>
            <h2 className="dash-hub-title">Quick Buy</h2>
            <p className="dash-hub-desc">
              Buy DonutSMP coins with crypto through AutoBuy. Create a live invoice for your Minecraft username and
              follow delivery.
            </p>
            <span className="dash-hub-meta">Live AutoBuy status</span>
            <span className="dash-hub-action">
              Open Quick Buy <ArrowRight size={16} />
            </span>
          </Link>

          <Link href="/accounts" className="dash-hub-card glass-card">
            <span className="dash-hub-icon" aria-hidden="true">
              <UserRound size={22} />
            </span>
            <h2 className="dash-hub-title">Link accounts</h2>
            <p className="dash-hub-desc">
              Add Minecraft usernames and LTC or SOL payout wallets. New accounts need a real in-game payment; you
              choose the amount.
            </p>
            <span className="dash-hub-meta">{accountCount}</span>
            <span className="dash-hub-action">
              Manage accounts <ArrowRight size={16} />
            </span>
          </Link>

          <Link href="/transactions" className="dash-hub-card glass-card">
            <span className="dash-hub-icon" aria-hidden="true">
              <History size={22} />
            </span>
            <h2 className="dash-hub-title">Transactions</h2>
            <p className="dash-hub-desc">
              See every sale and payout from your linked accounts, with live order status and per-account filtering.
            </p>
            <span className="dash-hub-meta">Private to your account</span>
            <span className="dash-hub-action">
              View transactions <ArrowRight size={16} />
            </span>
          </Link>
        </nav>
      </div>
    </div>
  );
}
