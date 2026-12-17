// Browser-side UOV wallet for the /pqc lab (practice Network ID 21380 only). Same shape as
// PqWallet: classicAddress, publicKey (the F1 account reference), seed, sign(). Seeds never
// leave the browser. A UOV seed is a normal family seed ("s..."), so the key type must be
// stored with the wallet. Not part of LabKeyType: the main portal never offers UOV.
import { decodeSeed, generateSeed } from "ripple-keypairs";
import { encode, encodeForSigning, type XrplDefinitions } from "ripple-binary-codec";
import { hexToBytes } from "./dilithium";
import { hashSignedBlob } from "./pqWallet";
import { uovAddressOf, uovDeriveKeypair, uovSign, type UovKeys } from "./uov";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTx = Record<string, any>;

export class UovWallet {
  readonly keyType = "uov" as const;
  readonly seed: string;
  /** 21 byte account reference (F1 || key id), hex. This is the SigningPubKey. */
  readonly publicKey: string;
  readonly classicAddress: string;
  readonly address: string;
  private readonly keys: UovKeys;

  private constructor(seed: string, keys: UovKeys) {
    this.seed = seed;
    this.keys = keys;
    this.publicKey = keys.reference;
    // AccountID = the key id inside the reference (not a hash of the reference).
    this.classicAddress = uovAddressOf(keys.reference);
    this.address = this.classicAddress;
  }

  static generate(): UovWallet {
    const entropy = new Uint8Array(16);
    crypto.getRandomValues(entropy);
    // xrpld encodes a UOV seed as a family seed, like secp256k1.
    return UovWallet.fromSeed(generateSeed({ entropy, algorithm: "ecdsa-secp256k1" }));
  }

  static fromSeed(seed: string): UovWallet {
    const s = seed.trim();
    const decoded = decodeSeed(s);
    if (decoded.type === "ed25519") throw new Error("UOV seeds are family seeds, not sEd...");
    return new UovWallet(s, uovDeriveKeypair(decoded.bytes));
  }

  /** The 46,593 byte key form (hex) for PQKeySet. Derived from the seed, never stored. */
  get keyForm(): string {
    return this.keys.keyForm;
  }

  /**
   * Sign a tx JSON with the node's definitions (required: the stock codec has no PQKeySet).
   * SigningPubKey is always the 21 byte reference, including on PQKeySet (the key signs it).
   */
  sign(tx: AnyTx, definitions: XrplDefinitions): { tx_blob: string; hash: string } {
    if (!definitions) throw new Error("UOV signing needs the node's server_definitions.");
    const body: AnyTx = { ...tx, SigningPubKey: this.publicKey };
    delete body.TxnSignature;
    const signing = encodeForSigning(body as never, definitions);
    body.TxnSignature = uovSign(hexToBytes(signing), this.keys.privateKey);
    const blob = encode(body as never, definitions);
    return { tx_blob: blob, hash: hashSignedBlob(blob) };
  }
}

export function isUovWallet(w: unknown): w is UovWallet {
  return w instanceof UovWallet;
}
