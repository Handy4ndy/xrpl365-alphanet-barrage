/**
 * Browser-side Falcon (FALCON-512) wallet for AlphaNet.
 * Seeds never leave the browser. A Falcon seed is a normal family seed ("s..."), so the
 * key type must be stored on the LabWallet (same trap as Dilithium).
 */
import { decodeSeed, deriveAddress, generateSeed } from "ripple-keypairs";
import { encode, encodeForSigning } from "ripple-binary-codec";
import { falconDeriveKeypair, falconSign, hexToBytes } from "./falcon";
import { hashSignedBlob } from "./pqWallet";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTx = Record<string, any>;

export class FalconWallet {
  readonly keyType = "falcon" as const;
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

  static generate(): FalconWallet {
    const entropy = new Uint8Array(16);
    crypto.getRandomValues(entropy);
    const seed = generateSeed({ entropy, algorithm: "ecdsa-secp256k1" });
    return FalconWallet.fromSeed(seed);
  }

  static fromSeed(seed: string): FalconWallet {
    const decoded = decodeSeed(seed.trim());
    if (decoded.type === "ed25519") throw new Error("Falcon seeds are family seeds, not sEd...");
    const kp = falconDeriveKeypair(decoded.bytes);
    return new FalconWallet(seed.trim(), kp.publicKey, kp.privateKey);
  }

  verifyTransaction(): boolean {
    throw new Error("verifyTransaction is not supported for Falcon wallets in the lab.");
  }

  getXAddress(): string {
    throw new Error("X-addresses are not supported for Falcon wallets in the lab.");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sign(tx: AnyTx, definitions?: any): { tx_blob: string; hash: string } {
    const body: AnyTx = { ...tx, SigningPubKey: this.publicKey };
    delete body.TxnSignature;
    const signing = definitions ? encodeForSigning(body as never, definitions) : encodeForSigning(body as never);
    body.TxnSignature = falconSign(hexToBytes(signing), this.privateKey);
    const blob = definitions ? encode(body as never, definitions) : encode(body as never);
    return { tx_blob: blob, hash: hashSignedBlob(blob) };
  }
}
