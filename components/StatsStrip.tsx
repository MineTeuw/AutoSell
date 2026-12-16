"use client";

import { ArrowDownToLine, ArrowUpFromLine, Coins, Store, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
import {
  getCoinStatus,
  getEffectiveCoinLimits,
  getLiveSummary,
  getReasonCopy,
  supportedCoins,
} from "@/lib/autosell";
import { formatRawCompact, formatUsd } from "@/lib/format";
import { useStatus } from "./StatusProvider";

interface StatCardProps {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  unit?: string;
  sub: ReactNode;
  tone?: "default" | "green" | "amber" | "red";
  loading?: boolean;
  featured?: boolean;
}

function StatCard({ icon, label, value, unit, sub, tone = "default", loading = false, featured = false }: StatCardProps) {
  return (
    <article className={`stat-card glass-card ${featured ? "stat-card-featured" : ""}`}>
      <div className="stat-top">
        <p className="stat-label">{label}</p>
        <span className="stat-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      {loading ? (
        <div className="stat-loading" aria-hidden="true">
          <span className="skeleton skeleton-stat-value" />
          <span className="skeleton skeleton-stat-sub" />
        </div>
      ) : (
        <>
          <p className={`stat-value stat-value-${tone}`}>
            {value}
            {unit ? <span className="stat-unit">{unit}</span> : null}
          </p>
          <p className="stat-sub">{sub}</p>
        </>
      )}
    </article>
  );
}

/** Five live statistics — every value comes from GET /api/status (never hardcoded). */
export function StatsStrip() {
  const { status, connection } = useStatus();
  const stale = Boolean(status) && connection !== "live";
  const live = getLiveSummary(connection, status);

  if (!status) {
    return (
      <section className="stats-section" id="live-stats" aria-label="Live AutoSell statistics">
        <div className="container">
          <div className="stats-grid">
            <StatCard
              featured
              loading
              icon={<TrendingUp size={17} />}
              label="Current exchange rate"
              value=""
              sub=""
            />
            <StatCard loading icon={<ArrowDownToLine size={17} />} label="Minimum sale" value="" sub="" />
            <StatCard loading icon={<ArrowUpFromLine size={17} />} label="Maximum sale" value="" sub="" />
            <StatCard loading icon={<Coins size={17} />} label="Supported crypto" value="" sub="" />
            <StatCard loading icon={<Store size={17} />} label="Shop availability" value="" sub="" />
          </div>
          {connection === "offline" ? (
            <p className="stats-offline-note">Live statistics are unavailable while AutoSell is offline. Retrying automatically…</p>
          ) : null}
        </div>
      </section>
    );
  }

  const coins = supportedCoins(status);
  const ltc = getCoinStatus(status, "LTC");
  const sol = getCoinStatus(status, "SOL");
  const buyingCoins = coins.filter((coin) => coin.buying && status.buying);
  const pausedCoins = coins.filter((coin) => !coin.buying);
  const ltcLimits = getEffectiveCoinLimits(status, "LTC");
  const ltcCapped = ltcLimits.maxRaw > 0 && ltcLimits.maxRaw < status.maxRaw;

  const rateValue = formatUsd(status.rateUsdPerBillion);
  const supportedValue = coins.length > 0 ? coins.map((coin) => coin.coin).join(" + ") : "—";

  let availabilityValue = "Unavailable";
  let availabilityTone: StatCardProps["tone"] = "amber";
  let availabilitySub = "Waiting for AutoSell";
  if (status.buying && buyingCoins.length > 0) {
    availabilityTone = "green";
    if (pausedCoins.length === 0) {
      availabilityValue = "Buying";
      availabilitySub = "LTC & SOL open right now";
    } else if (buyingCoins.length === 1) {
      availabilityValue = `${buyingCoins[0].coin} only`;
      availabilitySub = `${pausedCoins.map((coin) => `${coin.coin}: ${getReasonCopy(coin.reason, coin.message).label}`).join(" · ")}`;
    } else {
      availabilityValue = "Limited";
      availabilitySub = pausedCoins.map((coin) => coin.coin).join(", ") + " paused";
    }
  } else {
    const copy = getReasonCopy(status.reason, status.message);
    availabilityValue = copy.label;
    availabilitySub = copy.title;
    availabilityTone = ["out_of_stock", "network_down", "offline", "autosell_off", "full"].includes(copy.reason)
      ? "red"
      : "amber";
  }

  return (
    <section className="stats-section" id="live-stats" aria-label="Live AutoSell statistics">
      <div className={`container stats-wrap ${stale ? "stats-stale" : ""}`}>
        <div className="stats-grid">
          <StatCard
            featured
            icon={<TrendingUp size={17} />}
            label="Current exchange rate"
            value={rateValue}
            unit="/ 1B"
            sub={
              <>
                1B DonutSMP coins = {rateValue}
                {stale ? " · last known" : " · live"}
              </>
            }
          />
          <StatCard
            icon={<ArrowDownToLine size={17} />}
            label="Minimum sale"
            value={formatRawCompact(status.minRaw)}
            unit="coins"
            sub="Per in-game payment"
          />
          <StatCard
            icon={<ArrowUpFromLine size={17} />}
            label="Maximum sale"
            value={formatRawCompact(status.maxRaw)}
            unit="coins"
            sub={
              ltc && ltcCapped
                ? `Single payment · LTC up to ${formatRawCompact(ltcLimits.maxRaw)}`
                : "Per in-game payment"
            }
          />
          <StatCard
            icon={<Coins size={17} />}
            label="Supported crypto"
            value={supportedValue}
            sub={
              coins.length > 0
                ? `${coins.length} coin${coins.length === 1 ? "" : "s"} · Litecoin & Solana`
                : "No supported coins reported"
            }
          />
          <StatCard
            icon={<Store size={17} />}
            label="Shop availability"
            value={availabilityValue}
            sub={availabilitySub}
            tone={availabilityTone}
          />
        </div>

        <div className="stats-foot">
          <span className={`stats-conn live-${live.tone}`}>
            <span className="live-dot" aria-hidden="true" />
            {connection === "live"
              ? "Live status · refreshes every 15 seconds"
              : connection === "connecting"
                ? "Connecting to live status…"
                : `${live.label} · showing last known values`}
          </span>
          {sol ? (
            <span className="stats-foot-note">
              SOL single payment up to {formatRawCompact(getEffectiveCoinLimits(status, "SOL").maxRaw)} coins
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}
