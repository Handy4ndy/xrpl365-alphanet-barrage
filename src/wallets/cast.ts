import { Wallet } from "xrpl";
import { generateCastWallet } from "./generate";
import { clearLegacyBankSeed, listCastWallets, peekLegacyBankSeed, putCastWallets } from "./store";
import {
  ALPHA_KEY_TYPES,
  BANK_LANE,
  CLAWBACK_LANE,
  LANE_NAMES,
  laneIdFor,
  roleOf,
  type BarrageKeyType,
  type CastName,
  type CastRole,
  type CastWallet,
} from "./types";
import { fundCastFromBank, type FundProgress } from "./fundCast";

type Slot = { laneId: string; name: CastName; role: CastRole; keyType: BarrageKeyType };

function has(pool: CastWallet[], laneId: string, name: string): boolean {
  return pool.some((w) => w.laneId === laneId && w.name === name);
}

export function expectedCastCount(keyTypes: BarrageKeyType[] = ALPHA_KEY_TYPES): number {
  return 2 + keyTypes.length * LANE_NAMES.length;
}

/** Slots still empty for a full Barrage cast. */
export function missingCastSlots(have: CastWallet[], keyTypes: BarrageKeyType[] = ALPHA_KEY_TYPES): Slot[] {
  const out: Slot[] = [];
  if (!has(have, BANK_LANE, "Bank")) out.push({ laneId: BANK_LANE, name: "Bank", role: "O", keyType: "ed25519" });
  if (!has(have, CLAWBACK_LANE, "Clawback Issuer")) {
    out.push({ laneId: CLAWBACK_LANE, name: "Clawback Issuer", role: "O", keyType: "ed25519" });
  }
  for (const k of keyTypes) {
    const laneId = laneIdFor(k);
    for (const name of LANE_NAMES) {
      if (!has(have, laneId, name)) out.push({ laneId, name, role: roleOf(name), keyType: k });
    }
  }
  return out;
}

function walletForSlot(slot: Slot): CastWallet {
  if (slot.name === "Bank") {
    const legacy = peekLegacyBankSeed();
    if (legacy) {
      try {
        const w = Wallet.fromSeed(legacy);
        return {
          laneId: BANK_LANE,
          name: "Bank",
          role: "O",
          keyType: "ed25519",
          address: w.classicAddress,
          publicKey: w.publicKey,
          seed: w.seed!,
          createdAt: Date.now(),
        };
      } catch {
        /* fall through */
      }
    }
  }
  return generateCastWallet(slot.laneId, slot.name, slot.role, slot.keyType);
}

/**
 * One click: generate every missing cast wallet, persist to IndexedDB, faucet Bank to 10k,
 * Batch-fund Alice/Bob/Carol/Issuer per key lane from Bank (+ Clawback). ~8 Batches, not 30+ Payments.
 */
export async function createAndFundFullCast(onProgress?: FundProgress): Promise<{
  created: number;
  payments: number;
  wallets: CastWallet[];
}> {
  const log = async (t: string) => {
    await onProgress?.(t);
    // Let React paint the toast + table between heavy steps.
    await new Promise((r) => setTimeout(r, 40));
  };
  let pool = await listCastWallets();
  const slots = missingCastSlots(pool);
  let created = 0;

  if (slots.length) {
    await log(`Generating ${slots.length} wallet(s). Sphincs keys are slow…`);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      await log(`Generate ${i + 1}/${slots.length}: ${slot.name} · ${slot.keyType}`);
      const w = walletForSlot(slot);
      await putCastWallets([w]);
      created++;
    }
    clearLegacyBankSeed();
    pool = await listCastWallets();
    await log(`Wallet set complete (${pool.length}/${expectedCastCount()}).`);
  } else {
    await log(`Wallet set already complete (${pool.length}).`);
  }

  await log("Batch funding wallets from Bank (one Batch per key lane)…");
  const { payments } = await fundCastFromBank(pool, log);
  pool = await listCastWallets();
  await log(`Lab wallets ready. ${payments} Bank Batch/Payment submit(s).`);
  return { created, payments, wallets: pool };
}
