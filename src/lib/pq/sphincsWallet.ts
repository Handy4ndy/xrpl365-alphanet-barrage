/**
 * Browser-side SLH-DSA-SHA2-128s (Sphincs) wallet for AlphaNet (QuantumSphincs).
 * Seeds never leave the browser. Family seed ("s...") with keyType stored on LabWallet.
 */
import { decodeSeed, deriveAddress, generateSeed } from "ripple-keypairs";
import { encode, encodeForSigning } from "ripple-binary-codec";
import { hexToBytes } from "./dilithium";
import { sphincsDeriveKeypair, sphincsSign } from "./sphincs";
import { hashSignedBlob } from "./pqWallet";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTx = Record<string, any>;

export class SphincsWallet {
  readonly keyType = "sphincs" as const;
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

  static generate(): SphincsWallet {
    const entropy = new Uint8Array(16);
    crypto.getRandomValues(entropy);
    const seed = generateSeed({ entropy, algorithm: "ecdsa-secp256k1" });
    return SphincsWallet.fromSeed(seed);
  }

  static fromSeed(seed: string): SphincsWallet {
    const decoded = decodeSeed(seed.trim());
    if (decoded.type === "ed25519") throw new Error("Sphincs seeds are family seeds, not sEd...");
    const kp = sphincsDeriveKeypair(decoded.bytes);
    return new SphincsWallet(seed.trim(), kp.publicKey, kp.privateKey);
  }

  verifyTransaction(): boolean {
    throw new Error("verifyTransaction is not supported for Sphincs wallets in the lab.");
  }

  getXAddress(): string {
    throw new Error("X-addresses are not supported for Sphincs wallets in the lab.");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sign(tx: AnyTx, definitions?: any): { tx_blob: string; hash: string } {
    const body: AnyTx = { ...tx, SigningPubKey: this.publicKey };
    delete body.TxnSignature;
    const signing = definitions ? encodeForSigning(body as never, definitions) : encodeForSigning(body as never);
    body.TxnSignature = sphincsSign(hexToBytes(signing), this.privateKey);
    const blob = definitions ? encode(body as never, definitions) : encode(body as never);
    return { tx_blob: blob, hash: hashSignedBlob(blob) };
  }
}
