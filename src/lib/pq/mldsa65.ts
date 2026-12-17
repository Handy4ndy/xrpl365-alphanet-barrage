/**
 * ML-DSA-65 (FIPS 204) signing for AlphaNet keys (`ml-dsa-65` / QuantumMLDSA65).
 * Same seed pattern as portal Dilithium (ML-DSA-44): SHA-512-half of the 16-byte family-seed
 * entropy, empty context, hedged sign with 32 random bytes. Pure JS (@noble/post-quantum).
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex, hexToBytes, sha512Half } from "./dilithium";

export const MLDSA65_PRIVATE_KEY_BYTES = 4032;
export const MLDSA65_PUBLIC_KEY_BYTES = 1952;
export const MLDSA65_SIGNATURE_BYTES = 3309;
const SIGN_ENTROPY_BYTES = 32;

export function mldsa65DeriveKeypair(entropy16: Uint8Array): {
  publicKey: string;
  privateKey: string;
} {
  if (entropy16.length !== 16) throw new Error("Seed entropy must be 16 bytes");
  const keys = ml_dsa65.keygen(sha512Half(entropy16));
  return { publicKey: bytesToHex(keys.publicKey), privateKey: bytesToHex(keys.secretKey) };
}

export function mldsa65Sign(message: Uint8Array, privateKeyHex: string): string {
  if (privateKeyHex.length !== MLDSA65_PRIVATE_KEY_BYTES * 2) {
    throw new Error(`ML-DSA-65 private key must be ${MLDSA65_PRIVATE_KEY_BYTES} bytes`);
  }
  const rnd = new Uint8Array(SIGN_ENTROPY_BYTES);
  crypto.getRandomValues(rnd);
  return bytesToHex(ml_dsa65.sign(message, hexToBytes(privateKeyHex), { extraEntropy: rnd }));
}

export function mldsa65Verify(message: Uint8Array, signatureHex: string, publicKeyHex: string): boolean {
  if (publicKeyHex.length !== MLDSA65_PUBLIC_KEY_BYTES * 2) return false;
  try {
    return ml_dsa65.verify(hexToBytes(signatureHex), message, hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
}

export function isMldsa65PrivateKey(privateKeyHex: string): boolean {
  return privateKeyHex.length === MLDSA65_PRIVATE_KEY_BYTES * 2;
}
