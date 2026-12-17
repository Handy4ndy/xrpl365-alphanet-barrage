/**
 * PREIMAGE-SHA-256 crypto-conditions for XRPL EscrowCreate / EscrowFinish.
 * Same DER encoding as the lab TEST harness (and five-bells-condition).
 */
import { sha256 } from "@noble/hashes/sha2.js";

export type PreimageSha256Pair = {
  preimageHex: string;
  condition: string;
  fulfillment: string;
};

function derLen(n: number): Uint8Array {
  if (n < 128) return new Uint8Array([n]);
  throw new Error(`unsupported DER length ${n}`);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function hex(u: Uint8Array): string {
  return Array.from(u)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export function generatePreimageSha256(preimageLength = 32): PreimageSha256Pair {
  const preimage = new Uint8Array(preimageLength);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(preimage);
  } else {
    throw new Error("No CSPRNG available");
  }
  const fingerprint = sha256(preimage);
  const cost = preimage.length;

  const conditionInner = concat(
    new Uint8Array([0x80, 0x20]),
    fingerprint,
    new Uint8Array([0x81]),
    derLen(1),
    new Uint8Array([cost]),
  );
  const condition = concat(
    new Uint8Array([0xa0]),
    derLen(conditionInner.length),
    conditionInner,
  );

  const fulfillmentInner = concat(
    new Uint8Array([0x80]),
    derLen(preimage.length),
    preimage,
  );
  const fulfillment = concat(
    new Uint8Array([0xa0]),
    derLen(fulfillmentInner.length),
    fulfillmentInner,
  );

  return {
    preimageHex: hex(preimage),
    condition: hex(condition),
    fulfillment: hex(fulfillment),
  };
}
