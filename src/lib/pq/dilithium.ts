// ML-DSA-44 (FIPS 204) signing scheme for AlphaNet "Dilithium" keys.
// Vendored from the xrpl.js PR #3640 ripple-keypairs scheme (xrplf/quantum branch):
// empty context, key generation seed = SHA-512-half of the 16 byte seed entropy,
// hedged signing with 32 random bytes. Pure JS (@noble/post-quantum), no wasm.
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { sha512 } from "@noble/hashes/sha2.js";

export const DILITHIUM_PRIVATE_KEY_BYTES = 2560;
export const DILITHIUM_PUBLIC_KEY_BYTES = 1312;
export const DILITHIUM_SIGNATURE_BYTES = 2420;
const SIGN_ENTROPY_BYTES = 32;

export function bytesToHex(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s.toUpperCase();
}

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.trim();
  if (h.length % 2 !== 0 || /[^0-9a-fA-F]/.test(h)) throw new Error("Invalid hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function sha512Half(data: Uint8Array): Uint8Array {
  return sha512(data).slice(0, 32);
}

export function dilithiumDeriveKeypair(entropy16: Uint8Array): {
  publicKey: string;
  privateKey: string;
} {
  if (entropy16.length !== 16) throw new Error("Seed entropy must be 16 bytes");
  const keys = ml_dsa44.keygen(sha512Half(entropy16));
  return { publicKey: bytesToHex(keys.publicKey), privateKey: bytesToHex(keys.secretKey) };
}

export function dilithiumSign(message: Uint8Array, privateKeyHex: string): string {
  if (privateKeyHex.length !== DILITHIUM_PRIVATE_KEY_BYTES * 2) {
    throw new Error(`Dilithium private key must be ${DILITHIUM_PRIVATE_KEY_BYTES} bytes`);
  }
  const rnd = new Uint8Array(SIGN_ENTROPY_BYTES);
  crypto.getRandomValues(rnd);
  return bytesToHex(
    ml_dsa44.sign(message, hexToBytes(privateKeyHex), { extraEntropy: rnd }),
  );
}

export function dilithiumVerify(
  message: Uint8Array,
  signatureHex: string,
  publicKeyHex: string,
): boolean {
  if (publicKeyHex.length !== DILITHIUM_PUBLIC_KEY_BYTES * 2) return false;
  try {
    return ml_dsa44.verify(hexToBytes(signatureHex), message, hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
}

export function isDilithiumPrivateKey(privateKeyHex: string): boolean {
  return privateKeyHex.length === DILITHIUM_PRIVATE_KEY_BYTES * 2;
}
