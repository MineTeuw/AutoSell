"use client";

import {
  ArrowDown,
  ArrowRight,
  Check,
  ShieldCheck,
  ShoppingCart,
} from "lucide-react";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/client";
import { getLiveSummary, isShopBuying } from "@/lib/autosell";
import { DISCORD_URL } from "@/lib/constants";
import {
  formatCrypto,
  formatRawCompact,
  formatRelativeTime,
  formatUsd,
} from "@/lib/format";
import type { ActivityPayout, ActivityResponse } from "@/lib/types";
import { CoinIcon } from "./CoinIcon";
import { DiscordIcon } from "./Brand";
import { useStatus } from "./StatusProvider";

function useActivity() {
  const [payouts, setPayouts] = useState<ActivityPayout[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const data = await apiFetch<ActivityResponse>("/api/activity", { timeoutMs: 12_000 });
        if (!cancelled) {
          setPayouts(Array.isArray(data.payouts) ? data.payouts : []);
          setFailed(false);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    };

    void load();
    const interval = window.setInterval(() => void load(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  return { payouts, failed };
}

function DonutCoin() {
  return (
    <span className="donut-coin" aria-hidden="true">
      <svg viewBox="0 0 40 40" width="26" height="26" role="presentation">
        <defs>
          <linearGradient id="donutCoinGrad" x1="6" y1="4" x2="34" y2="36" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FDE68A" />
            <stop offset="0.5" stopColor="#FBBF24" />
            <stop offset="1" stopColor="#F59E0B" />
          </linearGradient>
        </defs>
        <circle cx="20" cy="20" r="16" fill="url(#donutCoinGrad)" />
        <circle cx="20" cy="20" r="5.8" fill="#0D111C" />
        <path
          d="M12 15.5c2-4.3 6-6.8 10.8-6.8 2.5 0 4.8.7 6.7 2"
          fill="none"
          stroke="rgba(255,255,255,.55)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

export function Hero({ signedIn = false }: { signedIn?: boolean }) {
  const { status, connection } = useStatus();
  const { payouts, failed } = useActivity();
  const live = getLiveSummary(connection, status);
  const buyingNow = connection === "live" && isShopBuying(status);
  const rate = status?.rateUsdPerBillion;
  const startHref = signedIn ? "/sell" : "/signup";

  return (
    <section className="hero" id="home">
      <div className="hero-backdrop" aria-hidden="true">
        <div className="hero-orb hero-orb-one" />
        <div className="hero-orb hero-orb-two" />
        <div className="hero-grid-lines" />
      </div>

      <div className="container hero-inner">
        <div className="hero-grid">
          <div className="hero-copy">
            <div className="eyebrow-badge">
              <span className="eyebrow-spark" aria-hidden="true" />
              The fastest way to cash out on DonutSMP
            </div>

            <h1 className="hero-title">
              <span className="hero-line">Turn Your DonutSMP</span>{" "}
              <span className="hero-line">
                Money Into <span className="gradient-text">Crypto.</span>
              </span>
            </h1>

            <p className="hero-subtitle">
              Sell your DonutSMP balance and receive cryptocurrency directly to your wallet — or buy DonutSMP coins
              with crypto through Quick Buy.
            </p>

            <div className="hero-cta">
              <a href={startHref} className="btn btn-primary btn-lg">
                Start Selling
                <ArrowRight size={19} />
              </a>
              <a href="/buy" className="btn btn-ghost btn-lg">
                <ShoppingCart size={18} />
                Quick Buy
              </a>
              <a href="#how-it-works" className="btn btn-ghost btn-lg">
                How it works
                <ArrowDown size={17} />
              </a>
            </div>

            <div className={`hero-live hero-live-${live.tone}`} role="status" aria-live="polite">
              <span className="hero-live-dot" aria-hidden="true" />
              <span>{live.sentence}</span>
            </div>

            <ul className="hero-trust" aria-label="Why sell with Ender's AutoSell">
              <li>
                <Check size={15} strokeWidth={2.6} /> Secure account
              </li>
              <li>
                <Check size={15} strokeWidth={2.6} /> Live payment command
              </li>
              <li>
                <Check size={15} strokeWidth={2.6} /> LTC &amp; SOL payouts
              </li>
            </ul>
          </div>

          <div className="hero-visual" aria-label="Live Ender's AutoSell payout desk preview">
            <div className="market-card glass-card">
              <div className="market-head">
                <div className="market-head-left">
                  <span className="market-pulse" data-buying={buyingNow ? "true" : "false"} aria-hidden="true" />
                  <span>Ender&apos;s AutoSell payout desk</span>
                </div>
                <span className={`mini-live mini-live-${live.tone}`}>
                  <span className="live-dot" aria-hidden="true" />
                  {connection === "live" ? "Live" : live.label}
                </span>
              </div>

              <div className="market-rate">
                <div>
                  <p className="market-label">Current rate</p>
                  <p className="market-rate-value">
                    {rate !== undefined && status ? formatUsd(rate) : <span className="skeleton skeleton-rate" />}
                    <span className="market-rate-unit">/ 1B coins</span>
                  </p>
                  <p className="market-rate-sub">Set live by AutoSell</p>
                </div>
                <div className="market-coins" aria-hidden="true">
                  <CoinIcon coin="LTC" size={38} />
                  <CoinIcon coin="SOL" size={38} />
                </div>
              </div>

              <div className="route-flow">
                <div className="flow-node">
                  <DonutCoin />
                  <div>
                    <p className="flow-title">DonutSMP</p>
                    <p className="flow-sub">You pay in-game</p>
                  </div>
                </div>
                <div className="flow-track" aria-hidden="true">
                  <span className="flow-dot" />
                  <span className="flow-dot" />
                  <span className="flow-dot" />
                  <ArrowRight size={16} />
                </div>
                <div className="flow-node flow-node-right">
                  <div className="flow-coin-stack">
                    <CoinIcon coin="LTC" size={26} />
                    <CoinIcon coin="SOL" size={26} />
                  </div>
                  <div>
                    <p className="flow-title">Crypto</p>
                    <p className="flow-sub">LTC or SOL payout</p>
                  </div>
                </div>
              </div>

              <div className="activity-block">
                <div className="activity-head">
                  <p className="activity-title">Recent payouts</p>
                  <span className="activity-tag">Real · live</span>
                </div>

                <div className="activity-list" aria-live="polite">
                  {payouts === null && !failed
                    ? [0, 1, 2, 3].map((key) => (
                        <div className="activity-row activity-row-skeleton" key={key} aria-hidden="true">
                          <span className="skeleton skeleton-coin" />
                          <span className="skeleton skeleton-line" />
                          <span className="skeleton skeleton-amount" />
                        </div>
                      ))
                    : null}

                  {payouts === null && failed ? (
                    <p className="activity-empty">Live payout feed is reconnecting…</p>
                  ) : null}

                  {payouts !== null && payouts.length === 0 ? (
                    <p className="activity-empty">No payouts have been recorded yet.</p>
                  ) : null}

                  {payouts !== null && payouts.length > 0
                    ? payouts.slice(0, 4).map((payout) => (
                        <div className="activity-row" key={payout.id}>
                          <CoinIcon coin={payout.coin} size={30} />
                          <div className="activity-who">
                            <p className="activity-ign">{payout.coin.toUpperCase()} payout</p>
                            <p className="activity-coins">{formatRawCompact(payout.amountRaw)} coins sold</p>
                          </div>
                          <div className="activity-received">
                            <p className="activity-crypto">
                              +{formatCrypto(payout.cryptoAmount, 6)} {payout.coin.toUpperCase()}
                            </p>
                            <p className="activity-usd">
                              {payout.usd !== null ? formatUsd(payout.usd) : "Paid"} ·{" "}
                              {formatRelativeTime(payout.createdAt)}
                            </p>
                          </div>
                        </div>
                      ))
                    : null}
                </div>
              </div>

              <div className="market-foot">
                <ShieldCheck size={15} />
                <span>Live data straight from AutoSell&apos;s API — nothing simulated.</span>
              </div>
            </div>
          </div>
        </div>

        <div className="hero-discord-line">
          <span>Need help? Join our Discord community.</span>
          <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer">
            <DiscordIcon size={15} />
            discord.gg/pedrojava
          </a>
        </div>
      </div>
    </section>
  );
}
