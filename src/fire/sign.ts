/**
 * Payload signing for CastWallet / FireWallet. Classic via ripple-keypairs;
 * PQ via src/lib/pq.
 */
import { ECDSA, Wallet } from "xrpl";
import { sign as kpSign } from "ripple-keypairs";
import { decodeSeed } from "ripple-keypairs";
import { dilithiumSign, hexToBytes } from "../lib/pq/dilithium";
import { falconSign } from "../lib/pq/falcon";
import { FalconWallet } from "../lib/pq/falconWallet";
import { mldsa65Sign } from "../lib/pq/mldsa65";
import { Mldsa65Wallet } from "../lib/pq/mldsa65Wallet";
import { PqWallet } from "../lib/pq/pqWallet";
import { sphincsSign } from "../lib/pq/sphincs";
import { SphincsWallet } from "../lib/pq/sphincsWallet";
import { uovAddressOf, uovDeriveKeypair, uovSign } from "../lib/pq/uov";
import type { BarrageKeyType, CastRole, CastWallet } from "../wallets/types";

export type FireRole = CastRole;

export type FireWallet = {
  laneId: string;
  /** Core O/H/T; Alpha rails may use A/B/C/D as the map key/role. */
  role: FireRole | string;
  keyType: BarrageKeyType;
  address: string;
  publicKey: string;
  seed: string;
  createdAt?: number;
  name?: string;
};

/** Signs a signing payload (hex, already prefixed) and returns the signature hex. */
export type PayloadSigner = (payloadHex: string, w: FireWallet) => Promise<string>;

export function castToFireWallet(w: CastWallet, role: FireRole): FireWallet {
  return {
    laneId: w.laneId,
    role,
    keyType: w.keyType,
    address: w.address,
    publicKey: w.publicKey,
    seed: w.seed,
    createdAt: w.createdAt,
    name: w.name,
  };
}

/** Map Alice/Bob/Issuer (or O/H/T) cast wallets for one key lane. */
export function trioFromCast(wallets: CastWallet[], keyType: BarrageKeyType): Record<FireRole, FireWallet> | null {
  const laneId = `${keyType}-1`;
  const alice = wallets.find((w) => w.laneId === laneId && w.name === "Alice");
  const bob = wallets.find((w) => w.laneId === laneId && w.name === "Bob");
  const issuer = wallets.find((w) => w.laneId === laneId && w.name === "Issuer");
  if (!alice || !bob || !issuer) return null;
  return {
    O: castToFireWallet(alice, "O"),
    H: castToFireWallet(bob, "H"),
    T: castToFireWallet(issuer, "T"),
  };
}

const privCache = new Map<string, string>();

export function privateKeyFor(w: FireWallet): string {
  const hit = privCache.get(w.seed);
  if (hit) return hit;
  let priv: string;
  let addr: string;
  if (w.keyType === "uov") {
    const k = uovDeriveKeypair(decodeSeed(w.seed).bytes);
    priv = k.privateKey;
    addr = uovAddressOf(k.reference);
  } else if (w.keyType === "dilithium") {
    const pq = PqWallet.fromSeed(w.seed);
    priv = pq.privateKey;
    addr = pq.classicAddress;
  } else if (w.keyType === "falcon") {
    const f = FalconWallet.fromSeed(w.seed);
    priv = f.privateKey;
    addr = f.classicAddress;
  } else if (w.keyType === "ml-dsa-65") {
    const m = Mldsa65Wallet.fromSeed(w.seed);
    priv = m.privateKey;
    addr = m.classicAddress;
  } else if (w.keyType === "sphincs") {
    const s = SphincsWallet.fromSeed(w.seed);
    priv = s.privateKey;
    addr = s.classicAddress;
  } else {
    const wal = Wallet.fromSeed(w.seed, {
      algorithm: w.keyType === "secp256k1" ? ECDSA.secp256k1 : ECDSA.ed25519,
    });
    priv = wal.privateKey;
    addr = wal.classicAddress;
  }
  if (addr !== w.address) throw new Error(`Stored ${w.keyType} wallet does not match its seed.`);
  privCache.set(w.seed, priv);
  return priv;
}

/** Classic keys sign inline. Dilithium uses the injected signer when provided; other PQ signs inline. */
export function makePayloadSigner(
  dilithium?: (payloadHex: string, privateKeyHex: string) => Promise<string>,
  uov?: (payloadHex: string, privateKeyHex: string) => Promise<string>,
): PayloadSigner {
  return async (payloadHex, w) => {
    const priv = privateKeyFor(w);
    if (w.keyType === "dilithium") {
      if (dilithium) return dilithium(payloadHex, priv);
      return dilithiumSign(hexToBytes(payloadHex), priv);
    }
    if (w.keyType === "falcon") return falconSign(hexToBytes(payloadHex), priv);
    if (w.keyType === "ml-dsa-65") return mldsa65Sign(hexToBytes(payloadHex), priv);
    if (w.keyType === "sphincs") return sphincsSign(hexToBytes(payloadHex), priv);
    if (w.keyType === "uov") return uov ? uov(payloadHex, priv) : uovSign(hexToBytes(payloadHex), priv);
    return kpSign(payloadHex, priv);
  };
}
