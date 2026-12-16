import "server-only";

import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { kvDel, kvGet, kvSet, kvZAdd, kvZRange, kvZRem } from "./db";

export const SESSION_COOKIE = "enders_autosell_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_RENEW_THRESHOLD_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_ACCOUNT = 12;

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 96 * 1024 * 1024;

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export interface Account {
  id: string;
  username: string;
  createdAt: string;
  lastLoginAt: string | null;
}

interface StoredAccount {
  id: string;
  username: string;
  usernameLower: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  failedLogins: number;
  lockedUntil: string | null;
}

interface StoredSession {
  tokenHash: string;
  accountId: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  userAgent: string | null;
}

const accountKey = (id: string) => `eas:account:${id}`;
const usernameKey = (lower: string) => `eas:account:username:${lower}`;
const sessionKey = (tokenHash: string) => `eas:session:${tokenHash}`;
const sessionsIndexKey = (accountId: string) => `eas:account:sessions:${accountId}`;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function normalizeAccountUsername(value: string): string {
  return value.trim();
}

export function accountUsernameKey(username: string): string {
  return username.trim().toLowerCase();
}

export function validateAccountUsername(username: string): string | null {
  if (!username) return "Choose a username.";
  if (!/^[A-Za-z0-9_]+$/.test(username)) return "Usernames can only use letters, numbers and underscores.";
  if (username.length < USERNAME_MIN) return `Usernames must be at least ${USERNAME_MIN} characters.`;
  if (username.length > USERNAME_MAX) return `Usernames can be at most ${USERNAME_MAX} characters.`;
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return "Choose a password.";
  if (password.length < PASSWORD_MIN) return `Passwords must be at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Passwords can be at most ${PASSWORD_MAX} characters.`;
  return null;
}

function deriveKey(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(
      password.normalize("NFKC"),
      salt,
      SCRYPT_KEYLEN,
      { N: n, r, p, maxmem: SCRYPT_MAXMEM },
      (error, derivedKey) => {
        if (error) reject(error);
        else resolve(derivedKey);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
  const salt = Buffer.from(parts[4], "base64");
  const expected = Buffer.from(parts[5], "base64");
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const actual = await deriveKey(password, salt, n, r, p);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Equalises response time when the username does not exist. */
export async function dummyPasswordCheck(password: string): Promise<void> {
  try {
    await deriveKey(password, Buffer.alloc(16, 7), SCRYPT_N, SCRYPT_R, SCRYPT_P);
  } catch {
    // Ignore — this is only a timing equaliser.
  }
}

export interface SignupResult {
  ok: boolean;
  account?: Account;
  error?: string;
  message?: string;
}

export async function createAccount(rawUsername: string, password: string): Promise<SignupResult> {
  const username = normalizeAccountUsername(rawUsername);
  const usernameError = validateAccountUsername(username);
  if (usernameError) return { ok: false, error: "invalid_username", message: usernameError };
  const passwordError = validatePassword(password);
  if (passwordError) return { ok: false, error: "invalid_password", message: passwordError };

  const lower = accountUsernameKey(username);
  if (lower === username.toLowerCase() && lower === password.toLowerCase()) {
    return { ok: false, error: "weak_password", message: "Your password cannot be the same as your username." };
  }

  const passwordHash = await hashPassword(password);
  const now = new Date().toISOString();
  const id = randomUUID();
  const stored: StoredAccount = {
    id,
    username,
    usernameLower: lower,
    passwordHash,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
    failedLogins: 0,
    lockedUntil: null,
  };

  // The username index is claimed with SET NX so two concurrent signups cannot share a name.
  const claimed = await kvSet(usernameKey(lower), id, { nx: true });
  if (!claimed) {
    return { ok: false, error: "username_taken", message: "That username is already taken. Try another one." };
  }
  try {
    await kvSet(accountKey(id), stored);
  } catch (error) {
    await kvDel(usernameKey(lower));
    throw error;
  }
  return { ok: true, account: { id, username, createdAt: now, lastLoginAt: now } };
}

export interface LoginResult {
  ok: boolean;
  account?: Account;
  error?: string;
  message?: string;
  retryAfter?: number;
}

export async function authenticateAccount(rawUsername: string, password: string): Promise<LoginResult> {
  const lower = accountUsernameKey(rawUsername).slice(0, USERNAME_MAX + 8);
  if (!lower || !password) {
    return { ok: false, error: "invalid_credentials", message: "Invalid username or password." };
  }

  const accountId = await kvGet<string>(usernameKey(lower));
  const account = accountId ? await kvGet<StoredAccount>(accountKey(accountId)) : null;
  if (!account) {
    await dummyPasswordCheck(password);
    return { ok: false, error: "invalid_credentials", message: "Invalid username or password." };
  }

  const now = Date.now();
  const lockedUntil = account.lockedUntil ? Date.parse(account.lockedUntil) : NaN;
  if (Number.isFinite(lockedUntil) && lockedUntil > now) {
    return {
      ok: false,
      error: "account_locked",
      message: "Too many sign-in attempts. Please wait a few minutes and try again.",
      retryAfter: Math.max(1, Math.ceil((lockedUntil - now) / 1000)),
    };
  }

  if (password.length > PASSWORD_MAX) {
    return { ok: false, error: "invalid_credentials", message: "Invalid username or password." };
  }

  const valid = await verifyPassword(password, account.passwordHash);
  if (!valid) {
    const failures = (Number(account.failedLogins) || 0) + 1;
    const lockAt = failures >= 5 ? new Date(now + 15 * 60 * 1000).toISOString() : null;
    await kvSet(accountKey(account.id), {
      ...account,
      failedLogins: failures,
      lockedUntil: lockAt,
      updatedAt: new Date(now).toISOString(),
    });
    return { ok: false, error: "invalid_credentials", message: "Invalid username or password." };
  }

  const loginAt = new Date(now).toISOString();
  await kvSet(accountKey(account.id), {
    ...account,
    failedLogins: 0,
    lockedUntil: null,
    lastLoginAt: loginAt,
    updatedAt: loginAt,
  });
  return {
    ok: true,
    account: {
      id: account.id,
      username: account.username,
      createdAt: account.createdAt,
      lastLoginAt: loginAt,
    },
  };
}

function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };
}

export async function createSession(accountId: string, request?: Request): Promise<void> {
  const jar = await cookies();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  const userAgent = request?.headers.get("user-agent")?.slice(0, 200) ?? null;

  // Keep at most MAX_SESSIONS_PER_ACCOUNT sessions per account, dropping the oldest ones.
  const indexKey = sessionsIndexKey(accountId);
  const existing = await kvZRange(indexKey, 0, -1);
  const overflow = existing.length - (MAX_SESSIONS_PER_ACCOUNT - 1);
  if (overflow > 0) {
    for (const oldHash of existing.slice(0, overflow)) {
      await kvDel(sessionKey(oldHash));
      await kvZRem(indexKey, oldHash);
    }
  }

  const session: StoredSession = {
    tokenHash,
    accountId,
    createdAt: nowIso,
    expiresAt,
    lastSeenAt: nowIso,
    userAgent,
  };
  await kvSet(sessionKey(tokenHash), session, { px: SESSION_TTL_MS });
  await kvZAdd(indexKey, now, tokenHash);

  jar.set(SESSION_COOKIE, token, {
    ...sessionCookieOptions(),
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export async function getCurrentAccount(): Promise<Account | null> {
  let token: string | undefined;
  try {
    const jar = await cookies();
    token = jar.get(SESSION_COOKIE)?.value;
  } catch {
    return null;
  }
  if (!token || token.length < 20) return null;

  const tokenHash = sha256(token);
  const session = await kvGet<StoredSession>(sessionKey(tokenHash));
  if (!session) return null;

  const now = Date.now();
  const expiresAt = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    await kvDel(sessionKey(tokenHash));
    await kvZRem(sessionsIndexKey(session.accountId), tokenHash);
    return null;
  }

  const account = await kvGet<StoredAccount>(accountKey(session.accountId));
  if (!account) {
    await kvDel(sessionKey(tokenHash));
    await kvZRem(sessionsIndexKey(session.accountId), tokenHash);
    return null;
  }

  const lastSeen = Date.parse(session.lastSeenAt);
  if (!Number.isFinite(lastSeen) || now - lastSeen > 5 * 60 * 1000) {
    await kvSet(sessionKey(tokenHash), { ...session, lastSeenAt: new Date(now).toISOString() }, { px: Math.max(1000, expiresAt - now) });
  }
  // Refresh the cookie when the session is close to expiring so active users stay signed in.
  if (expiresAt - now < SESSION_TTL_MS - SESSION_RENEW_THRESHOLD_MS) {
    try {
      const jar = await cookies();
      jar.set(SESSION_COOKIE, token, {
        ...sessionCookieOptions(),
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      });
    } catch {
      // Cookie writes are not allowed in every server context (e.g. render). Safe to ignore.
    }
  }

  return {
    id: account.id,
    username: account.username,
    createdAt: account.createdAt,
    lastLoginAt: account.lastLoginAt ? String(account.lastLoginAt) : null,
  };
}

export async function destroyCurrentSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const tokenHash = sha256(token);
    const session = await kvGet<StoredSession>(sessionKey(tokenHash));
    await kvDel(sessionKey(tokenHash));
    if (session) await kvZRem(sessionsIndexKey(session.accountId), tokenHash);
  }
  jar.set(SESSION_COOKIE, "", {
    ...sessionCookieOptions(),
    maxAge: 0,
  });
}

export async function deleteSessionsForAccount(accountId: string, exceptToken?: string): Promise<void> {
  const keepHash = exceptToken ? sha256(exceptToken) : null;
  const indexKey = sessionsIndexKey(accountId);
  const hashes = await kvZRange(indexKey, 0, -1);
  for (const tokenHash of hashes) {
    if (keepHash && tokenHash === keepHash) continue;
    await kvDel(sessionKey(tokenHash));
    await kvZRem(indexKey, tokenHash);
  }
}
