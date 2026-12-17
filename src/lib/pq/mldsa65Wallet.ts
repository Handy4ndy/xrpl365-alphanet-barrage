/**
 * Browser-side ML-DSA-65 wallet for AlphaNet (QuantumMLDSA65).
 * Seeds never leave the browser. Family seed ("s...") with keyType stored on LabWallet.
 */
import { decodeSeed, deriveAddress, generateSeed } from "ripple-keypairs";
import { encode, encodeForSigning } from "ripple-binary-codec";
import { hexToBytes } from "./dilithium";
import { mldsa65DeriveKeypair, mldsa65Sign } from "./mldsa65";
import { hashSignedBlob } from "./pqWallet";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTx = Record<string, any>;

export class Mldsa65Wallet {
  readonly keyType = "ml-dsa-65" as const;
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

  static generate(): Mldsa65Wallet {
    const entropy = new Uint8Array(16);
    crypto.getRandomValues(entropy);
    const seed = generateSeed({ entropy, algorithm: "ecdsa-secp256k1" });
    return Mldsa65Wallet.fromSeed(seed);
  }

  static fromSeed(seed: string): Mldsa65Wallet {
    const decoded = decodeSeed(seed.trim());
    if (decoded.type === "ed25519") throw new Error("ML-DSA-65 seeds are family seeds, not sEd...");
    const kp = mldsa65DeriveKeypair(decoded.bytes);
    return new Mldsa65Wallet(seed.trim(), kp.publicKey, kp.privateKey);
  }

  verifyTransaction(): boolean {
    throw new Error("verifyTransaction is not supported for ML-DSA-65 wallets in the lab.");
  }

  getXAddress(): string {
    throw new Error("X-addresses are not supported for ML-DSA-65 wallets in the lab.");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sign(tx: AnyTx, definitions?: any): { tx_blob: string; hash: string } {
    const body: AnyTx = { ...tx, SigningPubKey: this.publicKey };
    delete body.TxnSignature;
    const signing = definitions ? encodeForSigning(body as never, definitions) : encodeForSigning(body as never);
    body.TxnSignature = mldsa65Sign(hexToBytes(signing), this.privateKey);
    const blob = definitions ? encode(body as never, definitions) : encode(body as never);
    return { tx_blob: blob, hash: hashSignedBlob(blob) };
  }
}
