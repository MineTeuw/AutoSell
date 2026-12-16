import "server-only";

import { Redis } from "@upstash/redis";
import { createHash } from "node:crypto";

/**
 * Persistence layer backed by Upstash Redis (REST API).
 *
 * Production (Vercel): set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 * (KV_REST_API_URL + KV_REST_API_TOKEN from the Vercel marketplace integration also work).
 *
 * Local development: when those variables are missing, an in-memory store is used so
 * `npm run dev` / `npm start` keep working without extra setup. In-memory data resets on
 * restart and is never shared between processes, so production refuses to start without Upstash.
 */

export interface StoreSetOptions {
  /** Only set the key when it does not exist yet (SET ... NX). */
  nx?: boolean;
  /** Expire the key after this many milliseconds (SET ... PX). */
  px?: number;
}

interface KeyValueStore {
  readonly kind: "upstash" | "memory";
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options?: StoreSetOptions): Promise<boolean>;
  del(...keys: string[]): Promise<void>;
  sadd(key: string, member: string): Promise<void>;
  srem(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  zadd(key: string, score: number, member: string): Promise<void>;
  zrange(key: string, start: number, stop: number): Promise<string[]>;
  zrem(key: string, member: string): Promise<void>;
  incrWithTtl(key: string, ttlMs: number): Promise<number>;
}

// ---------------------------------------------------------------------------
// Upstash Redis backend
// ---------------------------------------------------------------------------

function createUpstashStore(url: string, token: string): KeyValueStore {
  // automaticDeserialization is disabled so every value round-trips as the exact JSON string we wrote.
  const redis = new Redis({ url, token, automaticDeserialization: false, enableTelemetry: false });

  return {
    kind: "upstash",
    async get(key) {
      const value = await redis.get<string>(key);
      return value === null || value === undefined ? null : String(value);
    },
    async set(key, value, options) {
      if (!options || (!options.nx && !(options.px && options.px > 0))) {
        const result = await redis.set(key, value);
        return result === "OK";
      }
      const px = options.px && options.px > 0 ? Math.max(1, Math.floor(options.px)) : undefined;
      const result = options.nx
        ? px !== undefined
          ? await redis.set(key, value, { nx: true, px })
          : await redis.set(key, value, { nx: true })
        : await redis.set(key, value, { px: px as number });
      return result === "OK";
    },
    async del(...keys) {
      if (keys.length === 0) return;
      await redis.del(...keys);
    },
    async sadd(key, member) {
      await redis.sadd(key, member);
    },
    async srem(key, member) {
      await redis.srem(key, member);
    },
    async smembers(key) {
      const members = await redis.smembers<string[]>(key);
      return Array.isArray(members) ? members.map(String) : [];
    },
    async zadd(key, score, member) {
      await redis.zadd(key, { score, member });
    },
    async zrange(key, start, stop) {
      const members = await redis.zrange<string[]>(key, start, stop);
      return Array.isArray(members) ? members.map(String) : [];
    },
    async zrem(key, member) {
      await redis.zrem(key, member);
    },
    async incrWithTtl(key, ttlMs) {
      // INCR + PEXPIRE in one round-trip; every call refreshes the TTL to the end of the window.
      const results = (await redis.pipeline().incr(key).pexpire(key, Math.max(1, Math.floor(ttlMs))).exec()) as unknown[];
      const count = Number(results?.[0]);
      return Number.isFinite(count) ? count : 1;
    },
  };
}

// ---------------------------------------------------------------------------
// In-memory backend (local development / QA only)
// ---------------------------------------------------------------------------

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

class MemoryStore implements KeyValueStore {
  readonly kind = "memory" as const;
  private strings = new Map<string, MemoryEntry>();
  private sets = new Map<string, Set<string>>();
  private zsets = new Map<string, Map<string, number>>();

  private prune(key: string): void {
    const entry = this.strings.get(key);
    if (entry && entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.strings.delete(key);
    }
  }

  async get(key: string): Promise<string | null> {
    this.prune(key);
    return this.strings.get(key)?.value ?? null;
  }

  async set(key: string, value: string, options?: StoreSetOptions): Promise<boolean> {
    this.prune(key);
    if (options?.nx && this.strings.has(key)) return false;
    const px = options?.px && options.px > 0 ? Math.max(1, Math.floor(options.px)) : null;
    this.strings.set(key, { value, expiresAt: px !== null ? Date.now() + px : null });
    return true;
  }

  async del(...keys: string[]): Promise<void> {
    for (const key of keys) {
      this.strings.delete(key);
      this.sets.delete(key);
      this.zsets.delete(key);
    }
  }

  async sadd(key: string, member: string): Promise<void> {
    let set = this.sets.get(key);
    if (!set) {
      set = new Set();
      this.sets.set(key, set);
    }
    set.add(member);
  }

  async srem(key: string, member: string): Promise<void> {
    const set = this.sets.get(key);
    if (!set) return;
    set.delete(member);
    if (set.size === 0) this.sets.delete(key);
  }

  async smembers(key: string): Promise<string[]> {
    return [...(this.sets.get(key) ?? [])];
  }

  async zadd(key: string, score: number, member: string): Promise<void> {
    let zset = this.zsets.get(key);
    if (!zset) {
      zset = new Map();
      this.zsets.set(key, zset);
    }
    zset.set(member, score);
  }

  async zrange(key: string, start: number, stop: number): Promise<string[]> {
    const zset = this.zsets.get(key);
    if (!zset) return [];
    const sorted = [...zset.entries()]
      .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([member]) => member);
    const length = sorted.length;
    let from = start < 0 ? length + start : start;
    let to = stop < 0 ? length + stop : stop;
    if (from < 0) from = 0;
    if (to >= length) to = length - 1;
    if (from >= length || to < from) return [];
    return sorted.slice(from, to + 1);
  }

  async zrem(key: string, member: string): Promise<void> {
    const zset = this.zsets.get(key);
    if (!zset) return;
    zset.delete(member);
    if (zset.size === 0) this.zsets.delete(key);
  }

  async incrWithTtl(key: string, ttlMs: number): Promise<number> {
    this.prune(key);
    const current = Number(this.strings.get(key)?.value ?? 0);
    const next = (Number.isFinite(current) ? current : 0) + 1;
    this.strings.set(key, { value: String(next), expiresAt: Date.now() + Math.max(1, Math.floor(ttlMs)) });
    return next;
  }
}

// ---------------------------------------------------------------------------
// Store selection
// ---------------------------------------------------------------------------

const storeGlobals = globalThis as unknown as {
  __endersAutosellStore?: KeyValueStore;
  __endersAutosellStoreWarned?: boolean;
};

function readUpstashConfig(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "").trim();
  if (url && token) return { url, token };
  return null;
}

function getStore(): KeyValueStore {
  if (storeGlobals.__endersAutosellStore) return storeGlobals.__endersAutosellStore;

  const config = readUpstashConfig();
  if (config) {
    storeGlobals.__endersAutosellStore = createUpstashStore(config.url, config.token);
    return storeGlobals.__endersAutosellStore;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Upstash Redis is not configured. Add UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to the environment.",
    );
  }

  if (!storeGlobals.__endersAutosellStoreWarned) {
    storeGlobals.__endersAutosellStoreWarned = true;
    console.warn(
      "[enders-autosell] UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set — using an in-memory dev store. Data resets on restart.",
    );
  }
  storeGlobals.__endersAutosellStore = new MemoryStore();
  return storeGlobals.__endersAutosellStore;
}

export function isUsingMemoryStore(): boolean {
  return getStore().kind === "memory";
}

// ---------------------------------------------------------------------------
// JSON helpers (values are stored as JSON strings)
// ---------------------------------------------------------------------------

export async function kvGet<T>(key: string): Promise<T | null> {
  const raw = await getStore().get(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function kvSet<T>(key: string, value: T, options?: StoreSetOptions): Promise<boolean> {
  return getStore().set(key, JSON.stringify(value), options);
}

export async function kvMGet<T>(keys: string[]): Promise<(T | null)[]> {
  const store = getStore();
  return Promise.all(
    keys.map(async (key) => {
      const raw = await store.get(key);
      if (raw === null) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    }),
  );
}

export async function kvDel(...keys: string[]): Promise<void> {
  await getStore().del(...keys);
}

export async function kvSAdd(key: string, member: string): Promise<void> {
  await getStore().sadd(key, member);
}

export async function kvSRem(key: string, member: string): Promise<void> {
  await getStore().srem(key, member);
}

export async function kvSMembers(key: string): Promise<string[]> {
  return getStore().smembers(key);
}

export async function kvZAdd(key: string, score: number, member: string): Promise<void> {
  await getStore().zadd(key, score, member);
}

export async function kvZRange(key: string, start: number, stop: number): Promise<string[]> {
  return getStore().zrange(key, start, stop);
}

export async function kvZRem(key: string, member: string): Promise<void> {
  await getStore().zrem(key, member);
}

// ---------------------------------------------------------------------------
// Fixed-window rate limiting
// ---------------------------------------------------------------------------

export interface RateLimitResult {
  ok: boolean;
  count: number;
  limit: number;
  retryAfter: number;
}

/**
 * Fixed-window limiter backed by Upstash Redis so it works across serverless instances.
 * Each window gets its own key with a TTL, incremented atomically with INCR.
 */
export async function consumeRateLimit(
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const windowEnd = windowStart + windowMs;
  const retryAfter = Math.max(1, Math.ceil((windowEnd - now) / 1000));
  const digest = createHash("sha256").update(key).digest("hex").slice(0, 32);
  const storageKey = `eas:rl:${bucket}:${digest}:${windowStart}`;
  const count = await getStore().incrWithTtl(storageKey, Math.max(1, windowEnd - now + 1000));
  return { ok: count <= limit, count, limit, retryAfter };
}
