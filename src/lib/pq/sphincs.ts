/**
 * SLH-DSA-SHA2-128s (FIPS 205 / "sphincs") for AlphaNet QuantumSphincs.
 * Keygen matches xrpld: SHAKE256("XRPL SLH-DSA-SHA2-128s key" || 16-byte family-seed entropy).
 * SigningPubKey is header 0xF5 + 32-byte noble public key (33 bytes). Pure JS (@noble/post-quantum).
 */
import { slh_dsa_sha2_128s } from "@noble/post-quantum/slh-dsa.js";
import { shake256 } from "@noble/hashes/sha3.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { bytesToHex, hexToBytes } from "./dilithium";

export const SPHINCS_RAW_PUBLIC_KEY_BYTES = 32;
export const SPHINCS_PUBLIC_KEY_BYTES = 33; // 0xF5 + raw
export const SPHINCS_PRIVATE_KEY_BYTES = 64;
export const SPHINCS_SIGNATURE_BYTES = 7856;
export const SPHINCS_HEADER = 0xf5;
const KEYGEN_SEED_BYTES = 48;
const KEYGEN_DOMAIN = utf8ToBytes("XRPL SLH-DSA-SHA2-128s key");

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

export function sphincsKeygenSeed(entropy16: Uint8Array): Uint8Array {
  if (entropy16.length !== 16) throw new Error("Seed entropy must be 16 bytes");
  return shake256(concatBytes([KEYGEN_DOMAIN, entropy16]), { dkLen: KEYGEN_SEED_BYTES });
}

/** XRPL SigningPubKey hex (33 bytes with 0xF5 header). */
export function sphincsDeriveKeypair(entropy16: Uint8Array): {
  publicKey: string;
  privateKey: string;
} {
  const keys = slh_dsa_sha2_128s.keygen(sphincsKeygenSeed(entropy16));
  if (keys.publicKey.length !== SPHINCS_RAW_PUBLIC_KEY_BYTES) {
    throw new Error(`Unexpected SLH-DSA public key length ${keys.publicKey.length}`);
  }
  const withHeader = new Uint8Array(SPHINCS_PUBLIC_KEY_BYTES);
  withHeader[0] = SPHINCS_HEADER;
  withHeader.set(keys.publicKey, 1);
  return { publicKey: bytesToHex(withHeader), privateKey: bytesToHex(keys.secretKey) };
}

export function sphincsSign(message: Uint8Array, privateKeyHex: string): string {
  if (privateKeyHex.length !== SPHINCS_PRIVATE_KEY_BYTES * 2) {
    throw new Error(`Sphincs private key must be ${SPHINCS_PRIVATE_KEY_BYTES} bytes`);
  }
  return bytesToHex(slh_dsa_sha2_128s.sign(message, hexToBytes(privateKeyHex)));
}

export function sphincsVerify(message: Uint8Array, signatureHex: string, publicKeyHex: string): boolean {
  if (publicKeyHex.length !== SPHINCS_PUBLIC_KEY_BYTES * 2) return false;
  if (signatureHex.length !== SPHINCS_SIGNATURE_BYTES * 2) return false;
  const pk = hexToBytes(publicKeyHex);
  if (pk[0] !== SPHINCS_HEADER) return false;
  try {
    return slh_dsa_sha2_128s.verify(hexToBytes(signatureHex), message, pk.slice(1));
  } catch {
    return false;
  }
}

export function isSphincsPrivateKey(privateKeyHex: string): boolean {
  return privateKeyHex.length === SPHINCS_PRIVATE_KEY_BYTES * 2;
}
