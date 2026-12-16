"use client";

import { useId } from "react";
import type { Coin } from "@/lib/types";

export function DiscordIcon({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.865-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.058a.082.082 0 0 0 .031.056 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.363 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.029zM8.02 15.331c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

export function CoinIcon({
  coin,
  size = 32,
  className = "",
}: {
  coin: Coin | string;
  size?: number;
  className?: string;
}) {
  const gradientId = useId().replace(/:/g, "");
  const upper = coin.toUpperCase();

  if (upper === "LTC") {
    return (
      <span
        className={`coin-icon coin-icon-ltc ${className}`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.56) }}
        aria-hidden="true"
      >
        <span className="coin-ltc-glyph">Ł</span>
      </span>
    );
  }

  if (upper === "SOL") {
    return (
      <span
        className={`coin-icon coin-icon-sol ${className}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 30 32" width={Math.round(size * 0.7)} height={Math.round(size * 0.7)} role="presentation">
          <defs>
            <linearGradient id={gradientId} x1="2" y1="3" x2="28" y2="29" gradientUnits="userSpaceOnUse">
              <stop stopColor="#9945FF" />
              <stop offset="0.55" stopColor="#8752F3" />
              <stop offset="1" stopColor="#14F195" />
            </linearGradient>
          </defs>
          <path d="M6.1 4.2h22.3l-4.9 5.6H1.2z" fill={`url(#${gradientId})`} />
          <path d="M1.2 13.2h22.3l4.9 5.6H6.1z" fill={`url(#${gradientId})`} />
          <path d="M6.1 22.2h22.3l-4.9 5.6H1.2z" fill={`url(#${gradientId})`} />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`coin-icon coin-icon-other ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      aria-hidden="true"
    >
      {upper.slice(0, 3)}
    </span>
  );
}
