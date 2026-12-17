/** Shared bytes / scalar helpers for XRPLF mpt-crypto JS (XLS-0096). */
import * as secp from "@noble/secp256k1";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 as sha256n, sha512 as sha512n } from "@noble/hashes/sha2.js";

export const N = secp.Point.CURVE().n;
export type Bytes = Uint8Array;
export type Pt = ReturnType<typeof secp.Point.fromBytes>;

export function utf8(s: string): Bytes {
  return new TextEncoder().encode(s);
}

export function toHex(bytes: Bytes): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export function fromHex(hex: string): Bytes {
  const t = String(hex || "")
    .trim()
    .replace(/^0x/i, "");
  if (!t || t.length % 2) throw new Error("odd hex");
  const out = new Uint8Array(t.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(t.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function asBytes(x: Uint8Array | ArrayBuffer): Bytes {
  return x instanceof Uint8Array ? x : new Uint8Array(x);
}

export function concat(...parts: Bytes[]): Bytes {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function be16(v: number): Bytes {
  return new Uint8Array([(v >>> 8) & 0xff, v & 0xff]);
}

export function be32(v: number): Bytes {
  const n = v >>> 0;
  return new Uint8Array([
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
  ]);
}

export function sha256(...parts: Bytes[]): Bytes {
  return asBytes(sha256n(concat(...parts)));
}

export function sha512Half(buf: Bytes): Bytes {
  return asBytes(sha512n(buf)).subarray(0, 32);
}

export function ser32(n: bigint): Bytes {
  const x = ((n % N) + N) % N;
  const b = asBytes(secp.etc.numberToBytesBE(x));
  if (b.length === 32) return b;
  const out = new Uint8Array(32);
  out.set(b, 32 - b.length);
  return out;
}

export function intOf(b: Bytes): bigint {
  return BigInt("0x" + toHex(b));
}

/** Reduce 32-byte hash to Z_n. Zero stays zero (mpt-crypto reduce32). */
export function reduce32(hash32: Bytes): Bytes {
  return ser32(intOf(hash32) % N);
}

/** PoK challenge: never emit 0. */
export function reduce32Nz(hash32: Bytes): Bytes {
  let x = intOf(hash32) % N;
  if (x === 0n) x = 1n;
  return ser32(x);
}

export function addMod(a: bigint, b: bigint): bigint {
  return (a + b) % N;
}

export function mulMod(a: bigint, b: bigint): bigint {
  return (a * b) % N;
}

export function subMod(a: bigint, b: bigint): bigint {
  return (a - b + N) % N;
}

export function negMod(a: bigint): bigint {
  return a % N === 0n ? 0n : N - (a % N);
}

export function invMod(a: bigint): bigint {
  return secp.etc.invert(a % N, N);
}

export function isZero(b: Bytes): boolean {
  return b.every((x) => x === 0);
}

export function u64Scalar(v: number | bigint): Bytes {
  const n = BigInt(v);
  const out = new Uint8Array(32);
  let x = n;
  for (let i = 0; i < 8; i++) {
    out[31 - i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

export function twoPowI(i: number): Bytes {
  const out = new Uint8Array(32);
  out[31 - (i >> 3)] = 1 << (i & 7);
  return out;
}

export function randomScalar(): Bytes {
  for (;;) {
    const s = asBytes(secp.utils.randomSecretKey());
    const n = intOf(s) % N;
    if (n !== 0n) return ser32(n);
  }
}

export function ptSer(p: Pt): Bytes {
  return asBytes(p.toBytes(true));
}

export function ptParse(b: Bytes): Pt {
  return secp.Point.fromBytes(b);
}

export function ptMul(p: Pt, s: bigint): Pt | null {
  const n = ((s % N) + N) % N;
  if (n === 0n) return null;
  return p.multiply(n);
}

export function ptAdd(a: Pt | null, b: Pt | null): Pt | null {
  if (!a) return b;
  if (!b) return a;
  return a.add(b);
}

export function gMul(s: bigint): Pt | null {
  const n = ((s % N) + N) % N;
  if (n === 0n) return null;
  return secp.Point.BASE.multiply(n);
}

export function msm(points: Pt[], scalars: bigint[]): Pt | null {
  let acc: Pt | null = null;
  for (let i = 0; i < points.length; i++) {
    const term = ptMul(points[i]!, scalars[i]!);
    acc = ptAdd(acc, term);
  }
  return acc;
}

export function hmacSha256(key: Bytes, msg: Bytes): Bytes {
  return asBytes(hmac(sha256n, key, msg));
}

/** HKDF-style deterministic nonces (mpt-crypto generate_deterministic_nonces). */
export function deterministicNonces(
  k: number,
  witness: Bytes,
  statementHash: Bytes,
  domain: Bytes,
): Bytes[] {
  const salt = randomScalar();
  const preamble = concat(
    utf8("MPT1"),
    be32(k),
    be32(witness.length),
    be32(domain.length),
  );
  const ikm = concat(preamble, witness, statementHash, domain);
  const prk = hmacSha256(salt, ikm);
  const out: Bytes[] = [];
  let prev: Bytes = new Uint8Array(32);
  for (let i = 0; i < k; i++) {
    const counter = new Uint8Array([i + 1]);
    let accepted: Bytes | null = null;
    for (let sub = 0; sub < 256; sub++) {
      const parts: Bytes[] = [];
      if (i > 0) parts.push(prev);
      parts.push(counter);
      if (sub > 0) parts.push(new Uint8Array([sub]));
      const raw = hmacSha256(prk, concat(...parts));
      const red = reduce32(raw);
      if (!isZero(red)) {
        accepted = red;
        break;
      }
    }
    if (!accepted) throw new Error("nonce derivation failed");
    out.push(accepted);
    prev = accepted;
  }
  return out;
}

/**
 * NUMS hash-to-curve matching mpt-crypto: SHA256(tag||curve||label||idx||ctr)
 * then compressed prefix 0x02 only (even Y).
 */
export function hashToPointNums(label: string, index: number): Pt {
  const tag = utf8("MPT_BULLETPROOF_V1_NUMS");
  const curve = utf8("secp256k1");
  const lab = utf8(label);
  const idx = be32(index);
  for (let ctr = 0; ctr < 0xffffffff; ctr++) {
    const h = sha256(tag, curve, lab, idx, be32(ctr));
    try {
      return ptParse(concat(new Uint8Array([0x02]), h));
    } catch {
      /* not on curve */
    }
  }
  throw new Error("NUMS point not found");
}

let cachedH: Pt | null = null;
export function hGenerator(): Pt {
  if (!cachedH) cachedH = hashToPointNums("H", 0);
  return cachedH;
}

const genCache = new Map<string, Pt[]>();
export function generatorVector(label: string, n: number): Pt[] {
  const key = `${label}:${n}`;
  const hit = genCache.get(key);
  if (hit) return hit;
  const vec: Pt[] = [];
  for (let i = 0; i < n; i++) vec.push(hashToPointNums(label, i));
  genCache.set(key, vec);
  return vec;
}

export function pedersen(amount: number | bigint, rho: Bytes): Bytes {
  const rH = ptMul(hGenerator(), intOf(rho));
  const vG = gMul(BigInt(amount));
  const p = ptAdd(vG, rH);
  if (!p) throw new Error("pedersen infinity");
  return ptSer(p);
}
