/**
 * FALCON-512 (FN-DSA) signing for AlphaNet "Falcon" keys.
 * Vendored from XRPLF/xrpl.js branch xrplf/falcon (ripple-keypairs signing-schemes/falcon):
 * keygen seed = SHAKE256("XRPL Falcon-512 key" || 16-byte family-seed entropy) → 48 bytes,
 * padded signatures only (666 bytes). Pure JS (@noble/post-quantum), no wasm.
 */
import { falcon512padded } from "@noble/post-quantum/falcon.js";
import { shake256 } from "@noble/hashes/sha3.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { bytesToHex, hexToBytes } from "./dilithium";

export const FALCON_PRIVATE_KEY_BYTES = 1281;
export const FALCON_PUBLIC_KEY_BYTES = 897;
export const FALCON_SIGNATURE_BYTES = 666;
const FALCON_KEYGEN_SEED_BYTES = 48;
const FALCON_SIGN_ENTROPY_BYTES = 48;
const FALCON_KEYGEN_DOMAIN = utf8ToBytes("XRPL Falcon-512 key");

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function falconKeygenSeed(entropy16: Uint8Array): Uint8Array {
  if (entropy16.length !== 16) throw new Error("Seed entropy must be 16 bytes");
  return shake256(concatBytes([FALCON_KEYGEN_DOMAIN, entropy16]), { dkLen: FALCON_KEYGEN_SEED_BYTES });
}

export function falconDeriveKeypair(entropy16: Uint8Array): {
  publicKey: string;
  privateKey: string;
} {
  const keys = falcon512padded.keygen(falconKeygenSeed(entropy16));
  return { publicKey: bytesToHex(keys.publicKey), privateKey: bytesToHex(keys.secretKey) };
}

export function falconSign(message: Uint8Array, privateKeyHex: string): string {
  if (privateKeyHex.length !== FALCON_PRIVATE_KEY_BYTES * 2) {
    throw new Error(`Falcon private key must be ${FALCON_PRIVATE_KEY_BYTES} bytes`);
  }
  const rnd = new Uint8Array(FALCON_SIGN_ENTROPY_BYTES);
  crypto.getRandomValues(rnd);
  return bytesToHex(falcon512padded.sign(message, hexToBytes(privateKeyHex), { extraEntropy: rnd }));
}

export function falconVerify(message: Uint8Array, signatureHex: string, publicKeyHex: string): boolean {
  if (publicKeyHex.length !== FALCON_PUBLIC_KEY_BYTES * 2) return false;
  // xrpld accepts only the padded form.
  if (signatureHex.length !== FALCON_SIGNATURE_BYTES * 2) return false;
  try {
    return falcon512padded.verify(hexToBytes(signatureHex), message, hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
}

export function isFalconPrivateKey(privateKeyHex: string): boolean {
  return privateKeyHex.length === FALCON_PRIVATE_KEY_BYTES * 2;
}

export { bytesToHex, hexToBytes };
