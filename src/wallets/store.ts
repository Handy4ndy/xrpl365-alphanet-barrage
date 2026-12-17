import { hasIdb, idbAll, idbDone, openBarrageDb, STORE_WALLETS } from "../persist/idb";
import type { CastWallet } from "./types";

const LEGACY_BANK_KEY = "xb365-bank-seed-v1";

export async function listCastWallets(): Promise<CastWallet[]> {
  if (!hasIdb()) return [];
  const db = await openBarrageDb();
  return idbAll<CastWallet>(db.transaction(STORE_WALLETS).objectStore(STORE_WALLETS).getAll());
}

export async function putCastWallets(rows: CastWallet[]): Promise<void> {
  if (!hasIdb() || !rows.length) return;
  const db = await openBarrageDb();
  const tx = db.transaction(STORE_WALLETS, "readwrite");
  const store = tx.objectStore(STORE_WALLETS);
  for (const row of rows) store.put(row);
  await idbDone(tx);
}

export async function clearCastWallets(): Promise<void> {
  if (!hasIdb()) return;
  const db = await openBarrageDb();
  const tx = db.transaction(STORE_WALLETS, "readwrite");
  tx.objectStore(STORE_WALLETS).clear();
  await idbDone(tx);
  try {
    localStorage.removeItem(LEGACY_BANK_KEY);
  } catch {
    /* ignore */
  }
}

/** One-time: lift Phase 0 localStorage Bank into IndexedDB if present. */
export function peekLegacyBankSeed(): string | null {
  try {
    return localStorage.getItem(LEGACY_BANK_KEY);
  } catch {
    return null;
  }
}

export function clearLegacyBankSeed(): void {
  try {
    localStorage.removeItem(LEGACY_BANK_KEY);
  } catch {
    /* ignore */
  }
}
