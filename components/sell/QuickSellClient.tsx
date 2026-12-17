"use client";

import { History, LayoutDashboard, Plus, UserRound, X, Zap } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { useTrackedOrders } from "@/hooks/useTrackedOrders";
import { apiFetch } from "@/lib/client";
import { formatDateTime } from "@/lib/format";
import type { Coin, LinkedIgn } from "@/lib/types";
import { IgnLinkForm } from "../dashboard/IgnLinkForm";
import { useToast } from "../ToastProvider";
import { QuickSell } from "./QuickSell";

export interface QuickSellAccount {
  id: string;
  username: string;
  createdAt: string;
}

interface LinkerState {
  editingIgn: string | null;
  coin: Coin | null;
  version: number;
}

function scrollToId(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
}

export function QuickSellClient({
  account,
  initialIgns,
}: {
  account: QuickSellAccount;
  initialIgns: LinkedIgn[];
}) {
  const { toast } = useToast();
  const [igns, setIgns] = useState<LinkedIgn[]>(initialIgns);
  const [linker, setLinker] = useState<LinkerState | null>(null);
  const [focusIgn, setFocusIgn] = useState<string | null>(null);
  const tracked = useTrackedOrders(account.id);

  const refreshIgns = useCallback(async () => {
    try {
      const data = await apiFetch<{ ok: true; igns: LinkedIgn[] }>("/api/igns", { timeoutMs: 15_000 });
      setIgns(Array.isArray(data.igns) ? data.igns : []);
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : "Could not refresh your linked accounts.", "error");
    }
  }, [toast]);

  const openAdd = useCallback((coin?: Coin) => {
    setLinker({ editingIgn: null, coin: coin ?? null, version: Date.now() });
    window.setTimeout(() => scrollToId("link-account"), 80);
  }, []);

  const openEdit = useCallback((record: LinkedIgn, coin?: Coin) => {
    setLinker({ editingIgn: record.ign, coin: coin ?? null, version: Date.now() });
    window.setTimeout(() => scrollToId("link-account"), 80);
  }, []);

  const handleSaved = useCallback(
    async (ign: string) => {
      await refreshIgns();
      setFocusIgn(ign);
      setLinker(null);
      window.setTimeout(() => scrollToId("quick-sell"), 120);
    },
    [refreshIgns],
  );

  const initial = account.username.slice(0, 1).toUpperCase();
  const accountCount = igns.length === 1 ? "1 linked account" : `${igns.length} linked accounts`;

  return (
    <div className="dashboard quick-page">
      <div className="container">
        <header className="dash-hero">
          <div className="dash-hero-copy">
            <p className="section-eyebrow">
              <span className="eyebrow-line" aria-hidden="true" /> Quick sell
            </p>
            <h1 className="dash-title">
              Sell your <span className="gradient-text">DonutSMP</span> coins
            </h1>
            <p className="dash-subtitle">Pick an account, amount and payout coin. Pay from the exact account.</p>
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

        <nav className="dash-quicknav" aria-label="Quick sell navigation">
          <a href="#quick-sell">
            <Zap size={15} /> Sell now
          </a>
          <button type="button" onClick={() => openAdd()}>
            <Plus size={15} /> Add account
          </button>
          <Link href="/dashboard#usernames">
            <UserRound size={15} /> Manage accounts
          </Link>
          <Link href="/dashboard#history">
            <History size={15} /> Transactions
          </Link>
        </nav>

        {linker ? (
          <section className="dash-block quick-linker-block" id="link-account" aria-labelledby="link-account-title">
            <div className="dash-block-head">
              <div>
                <h2 className="dash-block-title" id="link-account-title">
                  {linker.editingIgn ? `Edit ${linker.editingIgn}` : "Add another account"}
                </h2>
                <p className="dash-block-desc">
                  {linker.editingIgn
                    ? "Add or update a payout wallet for this account."
                    : "Link a new Minecraft account and payout wallet."}
                </p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLinker(null)}>
                <X size={14} /> Close
              </button>
            </div>
            <div className="dash-ign-form-card glass-card">
              <IgnLinkForm
                key={`${linker.editingIgn ?? "new"}:${linker.coin ?? ""}:${linker.version}`}
                igns={igns}
                editingIgn={linker.editingIgn}
                defaultCoin={linker.coin}
                onSaved={handleSaved}
                onCancel={() => setLinker(null)}
              />
            </div>
          </section>
        ) : null}

        <QuickSell
          accountId={account.id}
          username={account.username}
          igns={igns}
          tracked={tracked}
          onAddAccount={openAdd}
          onEditWallets={openEdit}
          focusIgn={focusIgn}
        />
      </div>
    </div>
  );
}
