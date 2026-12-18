"use client";

import { History, LayoutDashboard, Zap } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { formatDateTime } from "@/lib/format";
import type { LinkedIgn } from "@/lib/types";
import { IgnManager } from "./IgnManager";

export interface PageAccount {
  id: string;
  username: string;
  createdAt: string;
}

export function AccountsClient({
  account,
  initialIgns,
}: {
  account: PageAccount;
  initialIgns: LinkedIgn[];
}) {
  const [igns, setIgns] = useState<LinkedIgn[]>(initialIgns);
  const handleIgnsChanged = useCallback((next: LinkedIgn[]) => setIgns(next), []);

  const initial = account.username.slice(0, 1).toUpperCase();
  const accountCount = igns.length === 1 ? "1 linked account" : `${igns.length} linked accounts`;

  return (
    <div className="dashboard quick-page">
      <div className="container">
        <header className="dash-hero">
          <div className="dash-hero-copy">
            <p className="section-eyebrow">
              <span className="eyebrow-line" aria-hidden="true" /> Linked accounts
            </p>
            <h1 className="dash-title">
              Link your <span className="gradient-text">Minecraft</span> accounts
            </h1>
            <p className="dash-subtitle">
              Add usernames and payout wallets. New accounts need a real in-game payment first; edits are immediate.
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

        <nav className="dash-quicknav" aria-label="Linked accounts navigation">
          <Link href="/sell">
            <Zap size={15} /> Quick sell
          </Link>
          <Link href="/transactions">
            <History size={15} /> Transactions
          </Link>
          <Link href="/dashboard">
            <LayoutDashboard size={15} /> Dashboard
          </Link>
        </nav>

        <IgnManager igns={igns} onIgnsChanged={handleIgnsChanged} />
      </div>
    </div>
  );
}
