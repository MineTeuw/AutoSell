export const DISCORD_URL = "https://discord.gg/pedrojava";

/** Public API address. The API key is NEVER stored here — only in server env vars. */
export const AUTOSELL_API_BASE = "https://ender.donutapi.site/api/autosell/v1";

export const SUPPORTED_COINS = ["LTC", "SOL"] as const;

export const MAX_INSTALLMENTS = 20;

export const TRACKED_ORDER_STORAGE_KEY = "autosell.trackedOrders.v1";
export const ACTIVE_ORDER_STORAGE_KEY = "autosell.activeOrder.v1";

export const POLL_INTERVAL_MS = 4_000;
export const UNMATCHED_POLL_WINDOW_MS = 30 * 60 * 1000;
export const NON_TERMINAL_POLL_WINDOW_MS = 12 * 60 * 60 * 1000;
export const TRACKED_ORDER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Public AutoBuy API address. The API key is NEVER stored here — only in server env vars. */
export const AUTOBUY_API_BASE = "https://ender.donutapi.site/api/autobuy/v1";
export const AUTOBUY_BUYER_COOKIE = "enders_autobuy_buyer";
export const AUTOBUY_ACTIVE_ORDER_STORAGE_KEY = "autobuy.activeOrder.v1";
export const AUTOBUY_STATUS_POLL_MS = 15_000;
export const AUTOBUY_ORDER_POLL_MS = 4_000;
export const AUTOBUY_MAX_FIXED_AMOUNT = 1_000_000_000;

export const COIN_META = {
  LTC: {
    coin: "LTC" as const,
    name: "Litecoin",
    network: "Litecoin network",
    placeholder: "ltc1q… or L…",
  },
  SOL: {
    coin: "SOL" as const,
    name: "Solana",
    network: "Solana network",
    placeholder: "e.g. 7xKX…",
  },
};
