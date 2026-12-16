import type { Coin } from "./types";

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const usdPreciseFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

const fullNumberFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return usdFormatter.format(value);
}

export function formatUsdPrecise(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) return usdPreciseFormatter.format(value);
  return usdFormatter.format(value);
}

/** Full integer with thousands separators: 1,786,832,439 */
export function formatRawFull(raw: number | null | undefined): string {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return "—";
  return fullNumberFormatter.format(Math.trunc(raw));
}

/** Compact DonutSMP money: 1.5B, 368M, 10M, 950K */
export function formatRawCompact(raw: number | null | undefined): string {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return "—";
  const abs = Math.abs(raw);
  if (abs >= 1e12) return `${trimZeros((raw / 1e12).toFixed(2))}T`;
  if (abs >= 1e9) return `${trimZeros((raw / 1e9).toFixed(2))}B`;
  if (abs >= 1e6) return `${trimZeros((raw / 1e6).toFixed(2))}M`;
  if (abs >= 1e3) return `${trimZeros((raw / 1e3).toFixed(1))}K`;
  return fullNumberFormatter.format(raw);
}

export function formatCrypto(
  value: number | null | undefined,
  maxDecimals = 8,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function trimZeros(value: string): string {
  if (!value.includes(".")) return value;
  return value.replace(/\.?0+$/, "");
}

export function shortAddress(address: string | null | undefined, head = 8, tail = 6): string {
  if (!address) return "—";
  if (address.length <= head + tail + 1) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function shortHash(hash: string | null | undefined): string {
  if (!hash) return "";
  if (hash.length <= 20) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-8)}`;
}

export function maskIgn(ign: string): string {
  if (!ign) return "•••";
  if (ign.length <= 2) return `${ign.slice(0, 1)}•••`;
  if (ign.length <= 4) return `${ign.slice(0, 1)}•••${ign.slice(-1)}`;
  return `${ign.slice(0, 2)}•••${ign.slice(-1)}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatRelativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "—";
  const diff = Math.max(0, now - time);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function coinLabel(coin: string): string {
  const upper = coin.toUpperCase();
  if (upper === "LTC") return "Litecoin (LTC)";
  if (upper === "SOL") return "Solana (SOL)";
  return coin;
}

export function isCoin(value: unknown): value is Coin {
  return value === "LTC" || value === "SOL";
}

/** Safe explorer link: only absolute HTTPS URLs coming from the API are rendered. */
export function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}
