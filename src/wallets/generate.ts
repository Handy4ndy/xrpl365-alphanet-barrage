import { ECDSA, Wallet } from "xrpl";
import { PqWallet } from "../lib/pq/pqWallet";
import { UovWallet } from "../lib/pq/uovWallet";
import { FalconWallet } from "../lib/pq/falconWallet";
import { Mldsa65Wallet } from "../lib/pq/mldsa65Wallet";
import { SphincsWallet } from "../lib/pq/sphincsWallet";
import type { BarrageKeyType, CastName, CastRole, CastWallet } from "./types";

export function generateCastWallet(
  laneId: string,
  name: CastName,
  role: CastRole,
  keyType: BarrageKeyType,
): CastWallet {
  const createdAt = Date.now();
  if (keyType === "uov") {
    const u = UovWallet.generate();
    return { laneId, name, role, keyType, address: u.classicAddress, publicKey: u.publicKey, seed: u.seed, createdAt };
  }
  if (keyType === "dilithium") {
    const pq = PqWallet.generate();
    return { laneId, name, role, keyType, address: pq.classicAddress, publicKey: pq.publicKey, seed: pq.seed, createdAt };
  }
  if (keyType === "falcon") {
    const f = FalconWallet.generate();
    return { laneId, name, role, keyType, address: f.classicAddress, publicKey: f.publicKey, seed: f.seed, createdAt };
  }
  if (keyType === "ml-dsa-65") {
    const m = Mldsa65Wallet.generate();
    return { laneId, name, role, keyType, address: m.classicAddress, publicKey: m.publicKey, seed: m.seed, createdAt };
  }
  if (keyType === "sphincs") {
    const s = SphincsWallet.generate();
    return { laneId, name, role, keyType, address: s.classicAddress, publicKey: s.publicKey, seed: s.seed, createdAt };
  }
  const w = keyType === "secp256k1" ? Wallet.generate(ECDSA.secp256k1) : Wallet.generate(ECDSA.ed25519);
  return {
    laneId,
    name,
    role,
    keyType,
    address: w.classicAddress,
    publicKey: w.publicKey,
    seed: w.seed!,
    createdAt,
  };
}
