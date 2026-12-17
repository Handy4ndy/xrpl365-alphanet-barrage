/**
 * AlphaNet signing: secp256k1, Ed25519, Dilithium (ML-DSA-44), UOV, Falcon, ML-DSA-65, Sphincs.
 * Reuses the portal signers. Seeds and private keys stay in the browser; nothing here logs them.
 */
import { ECDSA, Wallet } from "xrpl";
import { decodeSeed, sign as kpSign } from "ripple-keypairs";
import { PqWallet, walletFromSeed, type LabKeyType, type LabSigner } from "../pq/pqWallet";
import { UovWallet } from "../pq/uovWallet";
import { FalconWallet } from "../pq/falconWallet";
import { Mldsa65Wallet } from "../pq/mldsa65Wallet";
import { SphincsWallet } from "../pq/sphincsWallet";
import { dilithiumSign, hexToBytes, sha512Half } from "../pq/dilithium";
import { falconSign } from "../pq/falcon";
import { mldsa65Sign } from "../pq/mldsa65";
import { sphincsSign } from "../pq/sphincs";
import { uovDeriveKeypair, uovSign } from "../pq/uov";

export const ALPHANET_KEY_TYPES: LabKeyType[] = [
  "ed25519",
  "secp256k1",
  "dilithium",
  "uov",
  "falcon",
  "ml-dsa-65",
  "sphincs",
];

/** Short tag for pickers and badges. */
export function keyTypeTag(t: string | undefined): string {
  if (t === "dilithium") return "Dilithium";
  if (t === "uov") return "UOV";
  if (t === "falcon") return "Falcon";
  if (t === "ml-dsa-65") return "ML-DSA-65";
  if (t === "sphincs") return "Sphincs";
  if (t === "secp256k1") return "secp256k1";
  return "Ed25519";
}

/** Longer label: what the key is and what it needs. */
export function keyTypeLong(t: string | undefined): string {
  if (t === "dilithium") return "Dilithium (ML-DSA-44), post quantum, needs the Quantum amendment";
  if (t === "uov") return "UOV, post quantum, needs QuantumUOV and a one time PQKeySet";
  if (t === "falcon") return "Falcon (FALCON-512), post quantum, needs the QuantumFalcon amendment";
  if (t === "ml-dsa-65") return "ML-DSA-65, post quantum, needs the QuantumMLDSA65 amendment";
  if (t === "sphincs") return "Sphincs (SLH-DSA-SHA2-128s), post quantum, needs the QuantumSphincs amendment";
  if (t === "secp256k1") return "secp256k1 (classic)";
  return "Ed25519 (classic)";
}

/** Key type of a stored wallet row: keyType when set, else the seed prefix (sEd is Ed25519, other family seeds secp256k1). */
export function keyTypeOfRow(row: { seed?: string; keyType?: string } | undefined): LabKeyType {
  if (!row) return "ed25519";
  if (
    row.keyType === "dilithium" ||
    row.keyType === "uov" ||
    row.keyType === "falcon" ||
    row.keyType === "ml-dsa-65" ||
    row.keyType === "sphincs" ||
    row.keyType === "secp256k1" ||
    row.keyType === "ed25519"
  ) {
    return row.keyType;
  }
  return String(row.seed || "").trim().startsWith("sEd") ? "ed25519" : "secp256k1";
}

/** Workbench account picker label on AlphaNet: "Alice · Dilithium". */
export function alphanetAccountLabel(row: { label?: string; seed?: string; keyType?: string }): string {
  return `${(row.label || "Wallet").trim()} · ${keyTypeTag(keyTypeOfRow(row))}`;
}

/** A fresh keypair of the given type: address and seed only (the seed never leaves the browser). */
export function generateKey(t: LabKeyType): { address: string; seed: string; keyType: LabKeyType } {
  if (t === "dilithium") {
    const q = PqWallet.generate();
    return { address: q.classicAddress, seed: q.seed, keyType: t };
  }
  if (t === "uov") {
    const u = UovWallet.generate();
    return { address: u.classicAddress, seed: u.seed, keyType: t };
  }
  if (t === "falcon") {
    const f = FalconWallet.generate();
    return { address: f.classicAddress, seed: f.seed, keyType: t };
  }
  if (t === "ml-dsa-65") {
    const m = Mldsa65Wallet.generate();
    return { address: m.classicAddress, seed: m.seed, keyType: t };
  }
  if (t === "sphincs") {
    const s = SphincsWallet.generate();
    return { address: s.classicAddress, seed: s.seed, keyType: t };
  }
  const w = Wallet.generate(t === "secp256k1" ? ECDSA.secp256k1 : ECDSA.ed25519);
  return { address: w.classicAddress, seed: w.seed!, keyType: t };
}

export function signerOf(seed: string, t: LabKeyType | undefined, address?: string): LabSigner {
  return walletFromSeed(seed, t, address);
}

/** SigningPubKey of a key: classic 33 bytes, Dilithium 1312, Falcon 897, ML-DSA-65 1952, Sphincs 33, or UOV 21-byte reference. */
export function publicKeyOf(seed: string, t: LabKeyType | undefined, address?: string): string {
  return signerOf(seed, t, address).publicKey;
}

/**
 * PublicKey for PaymentChannelCreate / claims.
 * AlphaNet accepts classic Ed25519/secp256k1 (and Dilithium/Falcon/ML-DSA-65/Sphincs) channel keys; a UOV 21-byte signing
 * reference is temMALFORMED. For UOV wallets, derive a deterministic Ed25519 claim key from the seed
 * so Create/Fund/Clawback recipes can run on the UOV lane without skipping.
 */
export function channelClaimPublicKey(seed: string, t: LabKeyType | undefined, address?: string): string {
  const kt = t ?? keyTypeOfRow({ seed });
  if (kt !== "uov") return publicKeyOf(seed, kt, address);
  const ent = sha512Half(new TextEncoder().encode(`xrpdev:paychan-claim:${seed.trim()}`)).slice(0, 16);
  return Wallet.fromEntropy(ent, { algorithm: ECDSA.ed25519 }).publicKey;
}

/** The 46,593 byte UOV key form a PQKeySet publishes, derived from the seed (never stored). */
export function uovKeyFormOf(seed: string): string {
  return UovWallet.fromSeed(seed).keyForm;
}

/**
 * Sign an arbitrary signing payload (hex) with a key of any type, e.g. a counterparty or multisign payload.
 * Returns the SigningPubKey and TxnSignature to put in the inner object.
 */
export function signPayload(seed: string, t: LabKeyType | undefined, payloadHex: string, address?: string): { SigningPubKey: string; TxnSignature: string } {
  const kt = t ?? keyTypeOfRow({ seed });
  if (kt === "uov") {
    const keys = uovDeriveKeypair(decodeSeed(seed.trim()).bytes);
    return { SigningPubKey: keys.reference, TxnSignature: uovSign(hexToBytes(payloadHex), keys.privateKey) };
  }
  if (kt === "dilithium") {
    const q = PqWallet.fromSeed(seed);
    return { SigningPubKey: q.publicKey, TxnSignature: dilithiumSign(hexToBytes(payloadHex), q.privateKey) };
  }
  if (kt === "falcon") {
    const f = FalconWallet.fromSeed(seed);
    return { SigningPubKey: f.publicKey, TxnSignature: falconSign(hexToBytes(payloadHex), f.privateKey) };
  }
  if (kt === "ml-dsa-65") {
    const m = Mldsa65Wallet.fromSeed(seed);
    return { SigningPubKey: m.publicKey, TxnSignature: mldsa65Sign(hexToBytes(payloadHex), m.privateKey) };
  }
  if (kt === "sphincs") {
    const s = SphincsWallet.fromSeed(seed);
    return { SigningPubKey: s.publicKey, TxnSignature: sphincsSign(hexToBytes(payloadHex), s.privateKey) };
  }
  const w = signerOf(seed, kt, address) as Wallet;
  return { SigningPubKey: w.publicKey, TxnSignature: kpSign(payloadHex, w.privateKey) };
}
