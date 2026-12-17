import { Client, Wallet } from "xrpl";
import { faucetAccount, accountBalanceXrp } from "../net/alphanet";
import {
  BANK_FAUCET_MAX_HITS,
  BANK_FAUCET_XRP_AMOUNT,
  BANK_TARGET_XRP,
  EXPLORER_TX,
  NETWORK_ID,
  WS_URL,
} from "../net/constants";
import {
  ALPHA_KEY_TYPES,
  CLAWBACK_LANE,
  FUND_ON_CREATE,
  KEY_LABEL,
  LANE_NAMES,
  XRP,
  laneIdFor,
  readyFloorDrops,
  type BarrageKeyType,
  type CastWallet,
} from "./types";

const RESERVE_BASE = 1_000_000;
const RESERVE_INC = 200_000;
const SLACK = 5 * XRP;
/** Ledger balance target (not spendable). 10k faucet lands ~9990 spendable after base reserve. Do not re-hit for that. */
const BANK_LEDGER_TARGET_DROPS = BANK_TARGET_XRP * XRP;

/** tfAllOrNothing */
const TF_ALL_OR_NOTHING = 65536;
/** tfInnerBatchTxn */
const TF_INNER_BATCH = 0x40000000;

export type FundProgress = (text: string) => void | Promise<void>;

async function ledgerBalanceDrops(client: Client, address: string): Promise<number | null> {
  try {
    const info = await client.request({ command: "account_info", account: address, ledger_index: "validated" });
    const bal = Number(info.result.account_data.Balance);
    return Number.isFinite(bal) ? bal : null;
  } catch {
    return null;
  }
}

async function spendable(client: Client, address: string): Promise<number | null> {
  try {
    const info = await client.request({ command: "account_info", account: address, ledger_index: "validated" });
    const bal = Number(info.result.account_data.Balance);
    const oc = Number(info.result.account_data.OwnerCount || 0);
    return Number.isFinite(bal) ? bal - (RESERVE_BASE + RESERVE_INC * oc) : null;
  } catch {
    return null;
  }
}

async function waitLedgerBalance(
  client: Client,
  address: string,
  floor: number,
  prior: number | null,
): Promise<number | null> {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const bal = await ledgerBalanceDrops(client, address);
    if (bal != null && (prior === null || bal > prior || bal >= floor)) return bal;
  }
  return ledgerBalanceDrops(client, address);
}

async function waitSpendable(client: Client, address: string, floor: number, prior: number | null): Promise<number | null> {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    const s = await spendable(client, address);
    if (s != null && (prior === null || s > prior || s >= floor)) return s;
  }
  return spendable(client, address);
}

async function ensureBank(
  client: Client,
  bank: CastWallet,
  log: (t: string) => void | Promise<void>,
): Promise<void> {
  let bal = await ledgerBalanceDrops(client, bank.address);
  if (bal != null && bal >= BANK_LEDGER_TARGET_DROPS) {
    const s = await spendable(client, bank.address);
    await log(`Bank already ≈ ${(bal / XRP).toFixed(0)} XRP on ledger (spendable ${(s == null ? 0 : s / XRP).toFixed(0)}).`);
    return;
  }
  for (let hit = 0; hit < BANK_FAUCET_MAX_HITS && (bal == null || bal < BANK_LEDGER_TARGET_DROPS); hit++) {
    await log(`Faucet Bank hit ${hit + 1} for ${BANK_FAUCET_XRP_AMOUNT} XRP…`);
    const prior = bal;
    const r = await faucetAccount(bank.address, BANK_FAUCET_XRP_AMOUNT);
    if (!r.ok) throw new Error(r.error || "Bank faucet refused");
    bal = await waitLedgerBalance(client, bank.address, BANK_LEDGER_TARGET_DROPS, prior);
    if (bal != null && bal >= BANK_LEDGER_TARGET_DROPS) break;
  }
  if (bal == null || bal < BANK_LEDGER_TARGET_DROPS * 0.9) {
    throw new Error(`Bank only ≈ ${bal == null ? "?" : (bal / XRP).toFixed(0)} XRP. Need ~${BANK_TARGET_XRP}.`);
  }
  const s = await spendable(client, bank.address);
  await log(`Bank ≈ ${(bal / XRP).toFixed(0)} XRP on ledger (spendable ${(s == null ? 0 : s / XRP).toFixed(0)}).`);
}

type PayNeed = { dest: CastWallet; drops: string; floor: number; priorSpend: number | null };

async function needsForWallet(client: Client, w: CastWallet): Promise<PayNeed | null> {
  const floor = readyFloorDrops(w.name, w.keyType);
  const s = await spendable(client, w.address);
  if (s != null && s >= floor) return null;
  const need = Math.max(floor - (s ?? 0), RESERVE_BASE) + SLACK;
  return { dest: w, drops: String(Math.max(need, RESERVE_BASE + SLACK)), floor, priorSpend: s };
}

function txHashOf(result: { result: { hash?: string } }): string | undefined {
  const h = result.result.hash;
  return h && typeof h === "string" ? h : undefined;
}

function openExplorerTx(hash: string | undefined, open: boolean) {
  if (!open || !hash) return;
  try {
    window.open(EXPLORER_TX(hash), "_blank", "noopener,noreferrer");
  } catch {
    /* popup blocked */
  }
}

async function payOneFromBank(
  client: Client,
  bank: CastWallet,
  need: PayNeed,
  log: (t: string) => void | Promise<void>,
  openExplorer: boolean,
): Promise<string | undefined> {
  const bankWal = Wallet.fromSeed(bank.seed);
  await log(`Bank to ${need.dest.name} (${need.dest.keyType}): ${(Number(need.drops) / XRP).toFixed(0)} XRP`);
  const prepared = await client.autofill({
    TransactionType: "Payment",
    Account: bank.address,
    Destination: need.dest.address,
    Amount: need.drops,
    NetworkID: NETWORK_ID,
  });
  const signed = bankWal.sign(prepared);
  const result = await client.submitAndWait(signed.tx_blob);
  const code = (result.result.meta as { TransactionResult?: string } | undefined)?.TransactionResult;
  if (code !== "tesSUCCESS") {
    throw new Error(`Bank to ${need.dest.name} (${need.dest.keyType}): ${code || "failed"}`);
  }
  const hash = txHashOf(result);
  openExplorerTx(hash, openExplorer);
  return hash;
}

/**
 * One all-or-nothing Batch from Bank: inner Payments to every wallet in the set.
 * Falls back to single Payments if Batch is refused.
 */
async function batchPayFromBank(
  client: Client,
  bank: CastWallet,
  needs: PayNeed[],
  label: string,
  log: (t: string) => void | Promise<void>,
  openExplorer: boolean,
): Promise<{ submits: number; hashes: string[] }> {
  if (!needs.length) return { submits: 0, hashes: [] };
  if (needs.length === 1) {
    const hash = await payOneFromBank(client, bank, needs[0], log, openExplorer);
    return { submits: 1, hashes: hash ? [hash] : [] };
  }

  const bankWal = Wallet.fromSeed(bank.seed);
  const totalXrp = needs.reduce((n, x) => n + Number(x.drops), 0) / XRP;
  await log(`Batch fund ${label}: ${needs.length} wallets · ≈ ${totalXrp.toFixed(0)} XRP`);

  const info = await client.request({
    command: "account_info",
    account: bank.address,
    ledger_index: "validated",
  });
  const baseSeq = Number(info.result.account_data.Sequence);
  if (!Number.isFinite(baseSeq)) throw new Error("Bank Sequence missing");

  const RawTransactions = needs.map((n, i) => ({
    RawTransaction: {
      TransactionType: "Payment",
      Flags: TF_INNER_BATCH,
      Account: bank.address,
      Destination: n.dest.address,
      Amount: n.drops,
      Fee: "0",
      SigningPubKey: "",
      Sequence: baseSeq + 1 + i,
      NetworkID: NETWORK_ID,
    },
  }));

  const feeFloor = Math.max(1000, 12 * (2 + needs.length));
  try {
    const prepared = await client.autofill({
      TransactionType: "Batch",
      Account: bank.address,
      Flags: TF_ALL_OR_NOTHING,
      RawTransactions,
      NetworkID: NETWORK_ID,
      Fee: String(feeFloor),
      Sequence: baseSeq,
    } as never);
    const signed = bankWal.sign(prepared);
    const result = await client.submitAndWait(signed.tx_blob);
    const code = (result.result.meta as { TransactionResult?: string } | undefined)?.TransactionResult;
    if (code !== "tesSUCCESS") throw new Error(code || "Batch failed");
    const hash = txHashOf(result);
    openExplorerTx(hash, openExplorer);
    await log(`Batch fund ${label}: tesSUCCESS`);
    return { submits: 1, hashes: hash ? [hash] : [] };
  } catch (e) {
    await log(`Batch fund ${label} refused (${(e as Error).message || e}). Falling back to single Payments.`);
    const hashes: string[] = [];
    for (const n of needs) {
      const hash = await payOneFromBank(client, bank, n, log, openExplorer);
      if (hash) hashes.push(hash);
    }
    return { submits: needs.length, hashes };
  }
}

async function verifyNeeds(
  client: Client,
  needs: PayNeed[],
  log: (t: string) => void | Promise<void>,
): Promise<void> {
  for (const n of needs) {
    const s = await waitSpendable(client, n.dest.address, n.floor, n.priorSpend);
    if (s == null || s < n.floor) {
      throw new Error(`${n.dest.name} (${n.dest.keyType}) not funded after Batch`);
    }
    await log(`${n.dest.name} (${n.dest.keyType}) funded ≈ ${(s / XRP).toFixed(0)} XRP.`);
  }
}

export type FundCastOpts = {
  /** Open Labs explorer `/tx/…` for each successful Bank Batch/Payment (initial setup). */
  openExplorer?: boolean;
};

/** Fund every Fire-ready role from Bank (Alice/Bob/Carol/Issuer × keys + Clawback). */
export async function fundCastFromBank(
  wallets: CastWallet[],
  onProgress?: FundProgress,
  opts: FundCastOpts = {},
): Promise<{ payments: number; hashes: string[] }> {
  const log = async (t: string) => {
    await onProgress?.(t);
  };
  const openExplorer = Boolean(opts.openExplorer);
  const bank = wallets.find((w) => w.name === "Bank");
  if (!bank) throw new Error("Bank wallet missing");

  const client = new Client(WS_URL, { connectionTimeout: 20_000 });
  await client.connect();
  let payments = 0;
  const hashes: string[] = [];
  try {
    await ensureBank(client, bank, log);

    const ensureBankSpend = async (needDrops: number) => {
      let bankSpend = await spendable(client, bank.address);
      if (bankSpend == null || bankSpend < needDrops + RESERVE_BASE) {
        await ensureBank(client, bank, log);
        bankSpend = await spendable(client, bank.address);
      }
      if (bankSpend == null || bankSpend < needDrops + RESERVE_BASE) {
        throw new Error("Bank spendable too low to fund lab wallets");
      }
    };

    // One Batch per key lane: Alice + Bob + Carol + Issuer together.
    for (const keyType of ALPHA_KEY_TYPES) {
      const laneId = laneIdFor(keyType);
      const laneWallets = LANE_NAMES.map((name) => wallets.find((w) => w.laneId === laneId && w.name === name)).filter(
        (w): w is CastWallet => Boolean(w),
      );
      const needs: PayNeed[] = [];
      for (const w of laneWallets) {
        if (!FUND_ON_CREATE.includes(w.name)) continue;
        const n = await needsForWallet(client, w);
        if (n) needs.push(n);
        else await log(`${w.name} (${KEY_LABEL[keyType as BarrageKeyType]}) already at floor.`);
      }
      if (!needs.length) continue;
      const sum = needs.reduce((a, n) => a + Number(n.drops), 0);
      await ensureBankSpend(sum);
      const r = await batchPayFromBank(client, bank, needs, KEY_LABEL[keyType], log, openExplorer);
      payments += r.submits;
      hashes.push(...r.hashes);
      await verifyNeeds(client, needs, log);
    }

    // Clawback Issuer alone (or one-wallet Batch → single Payment).
    const claw = wallets.find((w) => w.laneId === CLAWBACK_LANE && w.name === "Clawback Issuer");
    if (claw) {
      const n = await needsForWallet(client, claw);
      if (n) {
        await ensureBankSpend(Number(n.drops));
        const r = await batchPayFromBank(client, bank, [n], "Clawback Issuer", log, openExplorer);
        payments += r.submits;
        hashes.push(...r.hashes);
        await verifyNeeds(client, [n], log);
      } else {
        await log("Clawback Issuer already at floor.");
      }
    }
  } finally {
    await client.disconnect().catch(() => undefined);
  }
  return { payments, hashes };
}

export async function balanceMap(addresses: string[]): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  await Promise.all(
    addresses.map(async (a) => {
      out[a] = await accountBalanceXrp(a);
    }),
  );
  return out;
}
