// UOV (Unbalanced Oil and Vinegar, OV-Ip with a compressed public key) for the practice
// network's QuantumUOV amendment. Mirrors the xrpl.js PR #3641 ripple-keypairs scheme
// (see uov/ov.ts for provenance): 16 byte seed entropy -> SHA-512-half -> 32 byte UOV seed.
// Key form   = 0xF0 || 0x01 || 46,591 byte public key (46,593 bytes, published once by PQKeySet).
// Reference  = 0xF1 || RIPEMD160(SHA256(key form)) (21 bytes, the SigningPubKey on every tx).
// These are key material formats of the scheme, not ledger codes: every transaction type and
// field code comes from the node's server_definitions. The key form is never Base58 encoded.
import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { encodeAccountID } from "ripple-address-codec";
import * as ov from "./uov/ov";
import { bytesToHex, hexToBytes, sha512Half } from "./dilithium";

export const UOV_KEY_FORM_PREFIX = 0xf0;
export const UOV_ACCOUNT_REFERENCE_PREFIX = 0xf1;
export const UOV_TYPE_OV_IP = 0x01;
export const UOV_PUBLIC_KEY_BYTES = ov.PUBLIC_KEY_BYTES; // 46,591
export const UOV_KEY_FORM_BYTES = 2 + ov.PUBLIC_KEY_BYTES; // 46,593
export const UOV_REFERENCE_BYTES = 21;
export const UOV_SIGNATURE_BYTES = 135;
export const UOV_PRIVATE_KEY_BYTES = 2 + ov.SEED_BYTES;

export type UovKeys = {
  /** 0xF0 || 0x01 || 32 byte seed, hex. Secret. */
  privateKey: string;
  /** 21 byte account reference (F1...), hex. Safe to show. */
  reference: string;
  /** 46,593 byte key form, hex. Only for PQKeySet. Never stored, never Base58. */
  keyForm: string;
};

export function isUovReference(hex: unknown): boolean {
  return typeof hex === "string" && /^F1[0-9A-F]{40}$/i.test(hex);
}

export function isUovKeyForm(hex: unknown): boolean {
  return (
    typeof hex === "string" &&
    hex.length === UOV_KEY_FORM_BYTES * 2 &&
    hex.slice(0, 4).toUpperCase() === "F001"
  );
}

export function uovReferenceOf(keyForm: Uint8Array): Uint8Array {
  const ref = new Uint8Array(UOV_REFERENCE_BYTES);
  ref[0] = UOV_ACCOUNT_REFERENCE_PREFIX;
  ref.set(ripemd160(sha256(keyForm)), 1);
  return ref;
}

/** Keys of a 32 byte UOV seed (as xrpld does for a UOV seed). */
export function uovKeysFromSeed32(seed32: Uint8Array): UovKeys {
  if (seed32.length !== ov.SEED_BYTES) throw new Error(`UOV seed must be ${ov.SEED_BYTES} bytes`);
  const keyForm = new Uint8Array(UOV_KEY_FORM_BYTES);
  keyForm[0] = UOV_KEY_FORM_PREFIX;
  keyForm[1] = UOV_TYPE_OV_IP;
  keyForm.set(ov.publicKeyFromSeed(seed32), 2);
  return {
    privateKey: bytesToHex(new Uint8Array([UOV_KEY_FORM_PREFIX, UOV_TYPE_OV_IP])) + bytesToHex(seed32),
    reference: bytesToHex(uovReferenceOf(keyForm)),
    keyForm: bytesToHex(keyForm),
  };
}

/** Keys from the 16 byte entropy of a family seed (SHA-512-half to the 32 byte UOV seed). */
export function uovDeriveKeypair(entropy16: Uint8Array): UovKeys {
  if (entropy16.length !== 16) throw new Error("Seed entropy must be 16 bytes");
  return uovKeysFromSeed32(sha512Half(entropy16));
}

function seedOfPrivateKey(privateKeyHex: string): Uint8Array {
  const b = hexToBytes(privateKeyHex);
  if (b.length !== UOV_PRIVATE_KEY_BYTES || b[0] !== UOV_KEY_FORM_PREFIX || b[1] !== UOV_TYPE_OV_IP) {
    throw new Error("UOV private key must be 0xF0, 0x01 and the 32 byte seed");
  }
  return b.subarray(2);
}

/** 135 byte UOV signature over the message, with a random 16 byte salt. */
export function uovSign(message: Uint8Array, privateKeyHex: string, salt?: Uint8Array): string {
  const s = salt ?? crypto.getRandomValues(new Uint8Array(ov.SALT_BYTES));
  return bytesToHex(ov.sign(seedOfPrivateKey(privateKeyHex), message, s));
}

/** Verify needs the key form; a reference names a ledger key and cannot verify. */
export function uovVerify(message: Uint8Array, signatureHex: string, keyFormHex: string): boolean {
  if (!isUovKeyForm(keyFormHex)) return false;
  try {
    return ov.verify(hexToBytes(keyFormHex).subarray(2), message, hexToBytes(signatureHex));
  } catch {
    return false;
  }
}

/**
 * Classic address of a UOV account. The AccountID of an F1 reference is its 20 byte key id
 * (xrpld and xrpl.js #3641), NOT RIPEMD160(SHA256(reference)) as for a classical public key.
 */
export function uovAddressOf(referenceHex: string): string {
  if (!isUovReference(referenceHex)) throw new Error("Not a UOV account reference.");
  return encodeAccountID(hexToBytes(referenceHex).subarray(1));
}
