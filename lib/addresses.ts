import type { Coin } from "./types";

export interface AddressValidation {
  valid: boolean;
  normalized: string;
  error: string | null;
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_CONST = 1;
const BECH32M_CONST = 0x2bc830a3;

const LTC_BASE58_VERSIONS = new Set([0x30, 0x32, 0x05]); // L..., M..., 3...
const LTC_BECH32_PREFIX = /^ltc1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+$/;

export function base58Decode(value: string): Uint8Array | null {
  if (!value) return null;
  const bytes: number[] = [];
  for (const char of value) {
    const digit = BASE58_ALPHABET.indexOf(char);
    if (digit < 0) return null;
    let carry = digit;
    for (let i = 0; i < bytes.length; i += 1) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < value.length && value[i] === "1"; i += 1) {
    bytes.push(0);
  }
  return Uint8Array.from(bytes.reverse());
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(data));
  return new Uint8Array(digest);
}

async function isValidLtcLegacyAddress(address: string): Promise<boolean> {
  if (!/^[LM3][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(address)) return false;
  const decoded = base58Decode(address);
  if (!decoded || decoded.length !== 25) return false;
  if (!LTC_BASE58_VERSIONS.has(decoded[0])) return false;
  const payload = decoded.subarray(0, 21);
  const checksum = decoded.subarray(21);
  const first = await sha256(payload);
  const second = await sha256(first);
  for (let i = 0; i < 4; i += 1) {
    if (checksum[i] !== second[i]) return false;
  }
  return true;
}

function bech32Polymod(values: number[]): number {
  const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i += 1) {
      if ((top >>> i) & 1) chk ^= generators[i];
    }
  }
  return chk >>> 0;
}

function bech32HrpExpand(hrp: string): number[] {
  const result: number[] = [];
  for (let i = 0; i < hrp.length; i += 1) result.push(hrp.charCodeAt(i) >> 5);
  result.push(0);
  for (let i = 0; i < hrp.length; i += 1) result.push(hrp.charCodeAt(i) & 31);
  return result;
}

function convertBits(data: number[], from: number, to: number, pad: boolean): number[] | null {
  let acc = 0;
  let bits = 0;
  const result: number[] = [];
  const maxv = (1 << to) - 1;
  for (const value of data) {
    if (value < 0 || value >> from !== 0) return null;
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      result.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) result.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || ((acc << (to - bits)) & maxv) !== 0) {
    return null;
  }
  return result;
}

/** Validates Litecoin native SegWit (bech32) and Taproot (bech32m) addresses. */
function isValidLtcBech32Address(input: string): boolean {
  if (input.length < 14 || input.length > 90) return false;
  const lower = input.toLowerCase();
  const upper = input.toUpperCase();
  if (input !== lower && input !== upper) return false;
  if (!LTC_BECH32_PREFIX.test(lower)) return false;

  const separator = lower.lastIndexOf("1");
  if (separator < 1 || separator + 7 > lower.length) return false;
  const hrp = lower.slice(0, separator);
  if (hrp !== "ltc") return false;

  const data: number[] = [];
  for (const char of lower.slice(separator + 1)) {
    const index = BECH32_CHARSET.indexOf(char);
    if (index < 0) return false;
    data.push(index);
  }
  if (data.length < 7) return false;

  const polymod = bech32Polymod([...bech32HrpExpand(hrp), ...data]);
  const isBech32 = polymod === BECH32_CONST;
  const isBech32m = polymod === BECH32M_CONST;
  if (!isBech32 && !isBech32m) return false;

  const payload = data.slice(0, -6);
  if (payload.length === 0) return false;
  const witnessVersion = payload[0];
  const program = convertBits(payload.slice(1), 5, 8, false);
  if (!program) return false;
  if (program.length < 2 || program.length > 40) return false;

  if (witnessVersion === 0) {
    // SegWit v0 must use bech32 and be a 20-byte or 32-byte program.
    if (!isBech32) return false;
    return program.length === 20 || program.length === 32;
  }
  if (witnessVersion === 1) {
    // Taproot (SegWit v1) uses bech32m with a 32-byte program.
    if (!isBech32m) return false;
    return program.length === 32;
  }
  // LTC does not use future witness versions yet.
  return false;
}

function isValidSolanaAddress(address: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
  const decoded = base58Decode(address);
  return decoded !== null && decoded.length === 32;
}

/**
 * Async because Litecoin legacy Base58Check addresses need a double SHA-256.
 * Works in browsers and Node 20+ (Web Crypto is available in both).
 */
export async function validateWalletAddress(coin: Coin, rawAddress: string): Promise<AddressValidation> {
  const trimmed = rawAddress.trim();
  const label = coin === "LTC" ? "Litecoin (LTC)" : "Solana (SOL)";
  const baseError = `Enter a valid ${label} address.`;

  if (!trimmed) {
    return { valid: false, normalized: "", error: `Enter your ${label} wallet address.` };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, normalized: trimmed, error: "Wallet addresses cannot contain spaces." };
  }
  if (trimmed.length > 128) {
    return { valid: false, normalized: trimmed, error: baseError };
  }

  if (coin === "SOL") {
    if (!isValidSolanaAddress(trimmed)) {
      return { valid: false, normalized: trimmed, error: baseError };
    }
    return { valid: true, normalized: trimmed, error: null };
  }

  // LTC
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("ltc1") || lower.startsWith("LTC1".toLowerCase())) {
    if (!isValidLtcBech32Address(trimmed)) {
      return { valid: false, normalized: trimmed, error: baseError };
    }
    return { valid: true, normalized: lower, error: null };
  }
  if (!(await isValidLtcLegacyAddress(trimmed))) {
    return { valid: false, normalized: trimmed, error: baseError };
  }
  return { valid: true, normalized: trimmed, error: null };
}

/** Address comparison that respects Litecoin bech32 case-insensitivity. */
export function addressesEqual(coin: Coin, a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const left = a.trim();
  const right = b.trim();
  if (!left || !right) return false;
  if (coin === "LTC" && left.toLowerCase().startsWith("ltc1") && right.toLowerCase().startsWith("ltc1")) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}
