// Browser-side Dilithium (ML-DSA-44) wallet for AlphaNet. Stock xrpl Wallet and
// ripple-keypairs 2.0.0 cannot handle these keys, so this mirrors the small part of the
// Wallet surface the lab uses: classicAddress, publicKey, privateKey, seed, sign().
// Seeds never leave the browser. A Dilithium seed is a normal family seed ("s..."), so the
// key type is stored on the LabWallet and registered here by seed (see registerPqSeeds).
import { ECDSA, Wallet } from "xrpl";
import { decodeSeed, deriveAddress, generateSeed, sign as kpSign } from "ripple-keypairs";
import { encode, encodeForSigning } from "ripple-binary-codec";
import { sha512 } from "@noble/hashes/sha2.js";
import {
  bytesToHex,
  dilithiumDeriveKeypair,
  dilithiumSign,
  hexToBytes,
  isDilithiumPrivateKey,
} from "./dilithium";
import { UovWallet } from "./uovWallet";
import { FalconWallet } from "./falconWallet";
import { isFalconPrivateKey, falconSign } from "./falcon";
import { Mldsa65Wallet } from "./mldsa65Wallet";
import { isMldsa65PrivateKey, mldsa65Sign } from "./mldsa65";
import { SphincsWallet } from "./sphincsWallet";
import { isSphincsPrivateKey, sphincsSign } from "./sphincs";

/**
 * AlphaNet founder PQ keys beyond Dilithium: uov, falcon, ml-dsa-65, sphincs.
 * Devnet offers no key type picker at all. `shrincs` lands when WASM signing is ready.
 */
export type LabKeyType =
  | "ed25519"
  | "secp256k1"
  | "dilithium"
  | "uov"
  | "falcon"
  | "ml-dsa-65"
  | "sphincs";
export const LAB_KEY_TYPES: LabKeyType[] = ["ed25519", "secp256k1", "dilithium"];

export function labKeyTypeLabel(t: LabKeyType): string {
  if (t === "dilithium") return "Dilithium (quantum)";
  if (t === "uov") return "UOV (quantum)";
  if (t === "falcon") return "Falcon (quantum)";
  if (t === "ml-dsa-65") return "ML-DSA-65 (quantum)";
  if (t === "sphincs") return "Sphincs (quantum)";
  if (t === "secp256k1") return "secp256k1";
  return "Ed25519";
}

export function isLabKeyType(v: unknown): v is LabKeyType {
  return (
    v === "ed25519" ||
    v === "secp256k1" ||
    v === "dilithium" ||
    v === "uov" ||
    v === "falcon" ||
    v === "ml-dsa-65" ||
    v === "sphincs"
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTx = Record<string, any>;

/** Hash of a signed tx blob: sha512-half over prefix 54584E00 + blob bytes. */
export function hashSignedBlob(blobHex: string): string {
  const body = hexToBytes(blobHex);
  const buf = new Uint8Array(4 + body.length);
  buf.set([0x54, 0x58, 0x4e, 0x00], 0);
  buf.set(body, 4);
  return bytesToHex(sha512(buf).slice(0, 32));
}

export class PqWallet {
  readonly keyType = "dilithium" as const;
  readonly publicKey: string;
  readonly privateKey: string;
  readonly seed: string;
  readonly classicAddress: string;
  readonly address: string;

  private constructor(seed: string, publicKey: string, privateKey: string) {
    this.seed = seed;
    this.publicKey = publicKey;
    this.privateKey = privateKey;
    this.classicAddress = deriveAddress(publicKey);
    this.address = this.classicAddress;
  }

  static generate(): PqWallet {
    const entropy = new Uint8Array(16);
    crypto.getRandomValues(entropy);
    // A Dilithium seed is a family seed, encoded as for secp256k1.
    const seed = generateSeed({ entropy, algorithm: "ecdsa-secp256k1" });
    return PqWallet.fromSeed(seed);
  }

  static fromSeed(seed: string): PqWallet {
    const decoded = decodeSeed(seed.trim());
    if (decoded.type === "ed25519") throw new Error("Dilithium seeds are family seeds, not sEd...");
    const kp = dilithiumDeriveKeypair(decoded.bytes);
    return new PqWallet(seed.trim(), kp.publicKey, kp.privateKey);
  }

  /** Shape parity with xrpl Wallet so a LabSigner can stand in for it; not used by the lab. */
  verifyTransaction(): boolean {
    throw new Error("verifyTransaction is not supported for Dilithium wallets in the lab.");
  }

  getXAddress(): string {
    throw new Error("X-addresses are not supported for Dilithium wallets in the lab.");
  }

  /** Sign a tx JSON. Pass the network's XrplDefinitions on AlphaNet-only tx types. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sign(tx: AnyTx, definitions?: any): { tx_blob: string; hash: string } {
    const body: AnyTx = { ...tx, SigningPubKey: this.publicKey };
    delete body.TxnSignature;
    const signing = definitions ? encodeForSigning(body as never, definitions) : encodeForSigning(body as never);
    body.TxnSignature = dilithiumSign(hexToBytes(signing), this.privateKey);
    const blob = definitions ? encode(body as never, definitions) : encode(body as never);
    return { tx_blob: blob, hash: hashSignedBlob(blob) };
  }
}

/** Any lab signer: stock Wallet or AlphaNet PQ wallets. */
export type LabSigner = Wallet | PqWallet | UovWallet | FalconWallet | Mldsa65Wallet | SphincsWallet;

export function isPqWallet(w: unknown): w is PqWallet {
  return w instanceof PqWallet;
}

/** True for Dilithium, Falcon, UOV, ML-DSA-65, or Sphincs (post quantum signers). */
export function isPqSigner(w: unknown): w is PqWallet | UovWallet | FalconWallet | Mldsa65Wallet | SphincsWallet {
  return (
    w instanceof PqWallet ||
    w instanceof UovWallet ||
    w instanceof FalconWallet ||
    w instanceof Mldsa65Wallet ||
    w instanceof SphincsWallet
  );
}

const pqSeeds = new Set<string>();
const pqAddresses = new Set<string>();
const uovSeeds = new Set<string>();
const uovAddresses = new Set<string>();
const falconSeeds = new Set<string>();
const falconAddresses = new Set<string>();
const mldsa65Seeds = new Set<string>();
const mldsa65Addresses = new Set<string>();
const sphincsSeeds = new Set<string>();
const sphincsAddresses = new Set<string>();

/** True when this classic address belongs to a registered PQ wallet. */
export function isPqAddress(address: unknown): boolean {
  return (
    typeof address === "string" &&
    (pqAddresses.has(address.trim()) ||
      uovAddresses.has(address.trim()) ||
      falconAddresses.has(address.trim()) ||
      mldsa65Addresses.has(address.trim()) ||
      sphincsAddresses.has(address.trim()))
  );
}

/** PQ scheme name or "" for a registered address. */
export function pqKeyNameForAddress(address: unknown): string {
  if (typeof address !== "string") return "";
  const a = address.trim();
  if (uovAddresses.has(a)) return "UOV";
  if (falconAddresses.has(a)) return "Falcon";
  if (mldsa65Addresses.has(a)) return "ML-DSA-65";
  if (sphincsAddresses.has(a)) return "Sphincs";
  if (pqAddresses.has(a)) return "Dilithium";
  return "";
}

export function isRegisteredUovSeed(seed: string): boolean {
  return uovSeeds.has(seed.trim());
}

/** Remember which seeds are PQ (call whenever wallets are generated, imported or loaded). */
export function registerPqSeeds(
  wallets: Array<{ seed?: string; keyType?: string; address?: string }>,
): void {
  for (const w of wallets) {
    if (w?.keyType === "dilithium" && typeof w.seed === "string" && w.seed) {
      pqSeeds.add(w.seed.trim());
      if (w.address) pqAddresses.add(w.address.trim());
    }
    if (w?.keyType === "uov" && typeof w.seed === "string" && w.seed) {
      uovSeeds.add(w.seed.trim());
      if (w.address) uovAddresses.add(w.address.trim());
    }
    if (w?.keyType === "falcon" && typeof w.seed === "string" && w.seed) {
      falconSeeds.add(w.seed.trim());
      if (w.address) falconAddresses.add(w.address.trim());
    }
    if (w?.keyType === "ml-dsa-65" && typeof w.seed === "string" && w.seed) {
      mldsa65Seeds.add(w.seed.trim());
      if (w.address) mldsa65Addresses.add(w.address.trim());
    }
    if (w?.keyType === "sphincs" && typeof w.seed === "string" && w.seed) {
      sphincsSeeds.add(w.seed.trim());
      if (w.address) sphincsAddresses.add(w.address.trim());
    }
  }
}

export function isRegisteredPqSeed(seed: string): boolean {
  const s = seed.trim();
  return pqSeeds.has(s) || uovSeeds.has(s) || falconSeeds.has(s) || mldsa65Seeds.has(s) || sphincsSeeds.has(s);
}

/**
 * xrpl Wallet.fromSeed(seed) with no algorithm treats a family seed as Ed25519
 * (SigningPubKey starts 0xED). Wallet.generate(ECDSA.secp256k1) stores a secp
 * address derived with { algorithm: secp256k1 }, so a bare fromSeed would
 * overwrite Account with a different, unfunded address (actNotFound).
 */
function stockAlgorithm(
  seed: string,
  keyType?: LabKeyType,
  storedAddress?: string,
): ECDSA {
  const s = seed.trim();
  if (keyType === "ed25519" || s.startsWith("sEd")) return ECDSA.ed25519;
  if (keyType === "secp256k1") return ECDSA.secp256k1;
  if (storedAddress) {
    const want = storedAddress.trim();
    const secpAddr = Wallet.fromSeed(s, { algorithm: ECDSA.secp256k1 }).classicAddress;
    if (secpAddr === want) return ECDSA.secp256k1;
    const edAddr = Wallet.fromSeed(s, { algorithm: ECDSA.ed25519 }).classicAddress;
    if (edAddr === want) return ECDSA.ed25519;
  }
  // Family seeds encode secp256k1. Canonical default, including AlphaNet secp wallets.
  return ECDSA.secp256k1;
}

/**
 * The one place a lab seed becomes a signer. PQ when keyType says so or when the seed
 * was registered; everything else the stock Wallet as before.
 * Pass keyType and, when you have it, the stored classic address.
 */
export function walletFromSeed(
  seed: string,
  keyType?: LabKeyType,
  storedAddress?: string,
): LabSigner {
  const s = seed.trim();
  const classicLike =
    keyType !== "dilithium" &&
    keyType !== "falcon" &&
    keyType !== "ml-dsa-65" &&
    keyType !== "sphincs";
  if (keyType === "uov" || (classicLike && uovSeeds.has(s))) return UovWallet.fromSeed(s);
  if (keyType === "falcon" || falconSeeds.has(s)) return FalconWallet.fromSeed(s);
  if (keyType === "ml-dsa-65" || mldsa65Seeds.has(s)) return Mldsa65Wallet.fromSeed(s);
  if (keyType === "sphincs" || sphincsSeeds.has(s)) return SphincsWallet.fromSeed(s);
  if (keyType === "dilithium" || pqSeeds.has(s)) return PqWallet.fromSeed(s);
  return Wallet.fromSeed(s, { algorithm: stockAlgorithm(s, keyType, storedAddress) });
}

/**
 * Resolve a signer for submit. Uses keyType and the stored address on a matching
 * wallet row so secp256k1 and Dilithium still work when the in-memory seed
 * registry was not primed, and so legacy family-seed rows keep the address
 * they were saved with.
 */
export function resolveLabSigner(
  seed: string,
  wallets?: Array<{ seed?: string; keyType?: string; address?: string }>,
): LabSigner {
  if (wallets?.length) registerPqSeeds(wallets);
  const s = seed.trim();
  const row = wallets?.find((w) => typeof w.seed === "string" && w.seed.trim() === s);
  const keyType: LabKeyType | undefined = isLabKeyType(row?.keyType) ? row.keyType : undefined;
  return walletFromSeed(s, keyType, row?.address);
}

/**
 * Drop-in for ripple-keypairs sign(messageHex, privateKey): routes by private key size,
 * so PQ keys sign with their schemes and every other key is unchanged.
 */
export function signWithKey(messageHex: string, privateKeyHex: string): string {
  if (isDilithiumPrivateKey(privateKeyHex)) return dilithiumSign(hexToBytes(messageHex), privateKeyHex);
  if (isFalconPrivateKey(privateKeyHex)) return falconSign(hexToBytes(messageHex), privateKeyHex);
  if (isMldsa65PrivateKey(privateKeyHex)) return mldsa65Sign(hexToBytes(messageHex), privateKeyHex);
  if (isSphincsPrivateKey(privateKeyHex)) return sphincsSign(hexToBytes(messageHex), privateKeyHex);
  return kpSign(messageHex, privateKeyHex);
}

/** Why a tx cannot be signed by a Dilithium wallet in v1, or "" when it can. */
export function pqUnsupportedReason(tx: AnyTx): string {
  const tt = String(tx?.TransactionType || "");
  if (tt === "Batch") return "Batch";
  if (tx?.Signers || tx?.BatchSigners) return "multi-signing";
  if (tx?.Sponsor || tx?.SponsorSignature) return "sponsorship co-signing";
  if (tx?.Delegate) return "Delegate";
  if (tx?.CounterpartySignature || tt === "LoanSet") return "LoanSet counterparty signing";
  return "";
}

/**
 * v1 limits: Dilithium wallets sign single-signed transactions only.
 * Throws a clear message for Batch, multisign, sponsor co-sign, Delegate and LoanSet counterparty flows.
 */
export function assertPqSupportsTx(signer: unknown, tx: AnyTx): void {
  if (!isPqSigner(signer)) return;
  // A transaction that arrives fully signed with its CounterpartySignature (Launchpad co-signed steps,
  // each wallet signing with its own key) is submitted as is; AlphaNet accepts Dilithium and UOV here (wave 6).
  const presignedCpt =
    String(tx?.TransactionType || "") !== "LoanSet" &&
    typeof tx?.TxnSignature === "string" &&
    tx?.CounterpartySignature &&
    typeof tx.CounterpartySignature === "object" &&
    typeof tx.CounterpartySignature.TxnSignature === "string";
  if (presignedCpt && !tx?.Signers && !tx?.BatchSigners && !tx?.Sponsor && !tx?.SponsorSignature && !tx?.Delegate) return;
  const why = pqUnsupportedReason(tx);
  if (why) {
    const name =
      signer instanceof UovWallet
        ? "UOV"
        : signer instanceof FalconWallet
          ? "Falcon"
          : signer instanceof Mldsa65Wallet
            ? "ML-DSA-65"
            : signer instanceof SphincsWallet
              ? "Sphincs"
              : "Dilithium";
    throw new Error(
      `${name} (quantum) wallets do not support ${why} yet. Use an Ed25519 or secp256k1 wallet for this transaction.`,
    );
  }
}

/**
 * Stock Wallet for flows Dilithium does not support in v1 (Batch, co-sign, sponsor, Resubmit).
 * Throws a clear error when the seed belongs to a registered Dilithium wallet.
 */
export function stockWalletFromSeed(seed: string, flow: string): Wallet {
  if (isRegisteredPqSeed(seed)) {
    throw new Error(
      `Quantum (Dilithium or UOV) wallets do not support ${flow} yet. Use an Ed25519 or secp256k1 wallet for this.`,
    );
  }
  return walletFromSeed(seed) as Wallet;
}
