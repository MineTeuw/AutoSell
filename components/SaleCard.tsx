"use client";

import { CalendarDays, ExternalLink, Hash, UserRound } from "lucide-react";
import { getSaleStatusMeta } from "@/lib/autosell";
import {
  formatCrypto,
  formatDateTime,
  formatRawFull,
  formatUsd,
  shortHash,
} from "@/lib/format";
import type { PublicSale } from "@/lib/types";
import { CoinIcon } from "./CoinIcon";

/** Full transaction card used in the signed-in account's private sale history. */
export function SaleCard({ sale }: { sale: PublicSale }) {
  const meta = getSaleStatusMeta(sale.status);
  const coin = sale.coin.toUpperCase();
  const hasPayout = sale.status === "paid";
  const amountText = sale.amountText?.trim() || formatRawFull(sale.amountRaw);

  return (
    <article className={`sale-card glass-card sale-tone-${meta.tone}`}>
      <div className="sale-card-head">
        <div className="sale-card-id">
          <span className="sale-id-chip">Sale #{sale.id}</span>
          <span className="sale-ign">
            <UserRound size={14} /> {sale.ign}
          </span>
        </div>
        <span className={`status-badge badge-${meta.tone}`}>
          <span className="status-badge-dot" aria-hidden="true" />
          {meta.label}
        </span>
      </div>

      <div className="sale-card-main">
        <div className="sale-amount-block">
          <div className="sale-coin-wrap">
            <CoinIcon coin={coin} size={38} />
          </div>
          <div>
            <p className="sale-amount-label">Amount sold</p>
            <p className="sale-amount-value">
              {amountText} <span>coins</span>
            </p>
            <p className="sale-amount-sub">
              {formatRawFull(sale.amountRaw)} coins
              {sale.usd !== null ? ` · ${formatUsd(sale.usd)}` : ""}
              {sale.rateUsdPerBillion !== null ? ` · ${formatUsd(sale.rateUsdPerBillion)} / 1B` : ""}
            </p>
          </div>
        </div>

        <div className="sale-crypto-block">
          <p className="sale-amount-label">Crypto {hasPayout ? "received" : "payout"}</p>
          <p className={`sale-crypto-value ${hasPayout ? "is-paid" : "is-muted"}`}>
            {sale.cryptoAmount !== null ? (
              <>
                {formatCrypto(sale.cryptoAmount, 8)} <span>{coin}</span>
              </>
            ) : (
              "—"
            )}
          </p>
          <p className="sale-crypto-sub">
            {hasPayout
              ? "Sent to your wallet"
              : sale.status === "processing"
                ? "Processing"
                : ["refunded", "rejected", "unregistered", "below_minimum", "duplicate"].includes(sale.status)
                  ? "No crypto sent"
                  : meta.label}
          </p>
        </div>
      </div>

      <div className="sale-meta-grid">
        <div className="sale-meta-item">
          <span className="sale-meta-label">
            <CalendarDays size={13} /> Date
          </span>
          <span className="sale-meta-value">{sale.createdAt ? formatDateTime(sale.createdAt) : "—"}</span>
        </div>
        <div className="sale-meta-item">
          <span className="sale-meta-label">
            <Hash size={13} /> Transaction hash
          </span>
          <span className="sale-meta-value mono">
            {sale.txHash ? (
              <>
                <span title={sale.txHash}>{shortHash(sale.txHash)}</span>
                {sale.txUrl ? (
                  <a
                    href={sale.txUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="explorer-link sale-tx-link"
                  >
                    View on explorer <ExternalLink size={12} />
                  </a>
                ) : null}
              </>
            ) : (
              <span className="muted-value">Not available</span>
            )}
          </span>
        </div>
      </div>

      {sale.message ? (
        <div className="sale-message">
          <span>AutoSell note</span>
          <p>{sale.message}</p>
        </div>
      ) : null}

      {!hasPayout ? (
        <div className={`sale-status-note note-${meta.tone}`}>
          <strong>{meta.title}.</strong> {meta.detail}
        </div>
      ) : null}
    </article>
  );
}
