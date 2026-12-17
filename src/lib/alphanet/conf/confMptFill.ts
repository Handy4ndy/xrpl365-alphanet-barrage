/**
 * Browser Confidential MPT fill using Barrage WebSocket Rpc (no xrpl Client / portal proxy).
 */
import {
  buildConvertBackProof,
  buildConvertPayload,
  buildSendProof,
  clawbackProve,
  elgamalDecryptAmount,
  getClawbackContextHash,
  getConvertBackContextHash,
  getSendContextHash,
  isCompressedPubkeyHex,
  toHex,
  fromHex,
} from "./mptCrypto";
import type { ConfMptKeyRecord } from "./confMptTypes";

export type Rpc = (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;

export type LocalFillResult = {
  fields: Record<string, string | number>;
  keys: ConfMptKeyRecord;
  notes: string[];
};

type LedgerObj = Record<string, unknown>;

function hexField(obj: LedgerObj | null, ...keys: string[]): string {
  if (!obj) return "";
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.length > 0) {
      return v.replace(/^0x/i, "").toUpperCase();
    }
  }
  return "";
}

async function accountSequence(rpc: Rpc, account: string): Promise<number> {
  const info = await rpc("account_info", { account, ledger_index: "current" });
  const seq = Number((info.account_data as LedgerObj | undefined)?.Sequence);
  if (!Number.isFinite(seq)) throw new Error("account_info missing Sequence");
  return seq;
}

async function findObject(
  rpc: Rpc,
  account: string,
  type: string,
  match: (o: LedgerObj) => boolean,
): Promise<LedgerObj | null> {
  const r = await rpc("account_objects", {
    account,
    type,
    ledger_index: "validated",
  });
  const list = (r.account_objects || []) as LedgerObj[];
  return list.find(match) || null;
}

async function issuanceObject(rpc: Rpc, issuerOrAny: string, issuanceId: string): Promise<LedgerObj | null> {
  const id = issuanceId.toUpperCase();
  try {
    const byId = await rpc("ledger_entry", { mpt_issuance: id, ledger_index: "validated" });
    const node = byId.node as LedgerObj | undefined;
    if (node) return node;
  } catch {
    /* fall through */
  }
  return findObject(rpc, issuerOrAny, "mpt_issuance", (o) => {
    const v = String(o.mpt_issuance_id || o.MPTokenIssuanceID || o.index || "");
    return v.toUpperCase() === id;
  });
}

async function mptokenObject(rpc: Rpc, account: string, issuanceId: string): Promise<LedgerObj | null> {
  const id = issuanceId.toUpperCase();
  try {
    const byId = await rpc("ledger_entry", {
      mptoken: { mpt_issuance_id: id, account },
      ledger_index: "validated",
    });
    const node = byId.node as LedgerObj | undefined;
    if (node) return node;
  } catch {
    /* fall through */
  }
  return findObject(rpc, account, "mptoken", (o) => {
    const v = String(o.MPTokenIssuanceID || o.mpt_issuance_id || "");
    return v.toUpperCase() === id;
  });
}

function resolvePlaintextBalance(
  storedBalance: unknown,
  holderSk: string,
  spendingCtHex: string,
  amountHint = 0,
): { balance: number; note?: string } {
  const stored = Number(storedBalance);
  const maxAmount = Math.min(
    1_000_000,
    Math.max(Number.isFinite(stored) ? stored : 0, amountHint, 64) + 10_000,
  );
  let live: number | null = null;
  try {
    live = elgamalDecryptAmount(holderSk, spendingCtHex, maxAmount);
  } catch {
    live = null;
  }
  if (live !== null) {
    if (Number.isFinite(stored) && stored >= 0 && stored !== live) {
      return {
        balance: live,
        note: `Synced plaintextBalance ${stored} -> ${live} from ConfidentialBalanceSpending (fixes post-Send desync).`,
      };
    }
    return { balance: live };
  }
  if (!Number.isFinite(stored) || stored < 0) {
    throw new Error(
      "Stored plaintextBalance required - Convert/Merge then Fill. could not decrypt spending.",
    );
  }
  return { balance: stored };
}

export async function fillConvertLocal(opts: {
  rpc: Rpc;
  account: string;
  issuanceId: string;
  amount?: string;
  stored: ConfMptKeyRecord;
}): Promise<LocalFillResult> {
  const issuanceId = opts.issuanceId.replace(/^0x/i, "").toUpperCase();
  const account = opts.account.trim();
  const rpc = opts.rpc;
  let issuerPk = String(opts.stored.issuerPublicKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  if (!isCompressedPubkeyHex(issuerPk)) {
    const iss = await issuanceObject(rpc, account, issuanceId);
    issuerPk = hexField(iss, "IssuerEncryptionKey");
  }
  if (!isCompressedPubkeyHex(issuerPk)) {
    throw new Error(
      "Issuance has no IssuerEncryptionKey. Set the issuer key first (issuerKey step).",
    );
  }
  const sequence = await accountSequence(rpc, account);
  let amount = Number(opts.amount);
  if (!Number.isFinite(amount)) {
    const mpt = await mptokenObject(rpc, account, issuanceId);
    const pub = Number(mpt?.MPTAmount ?? 0);
    amount = Number.isFinite(pub) ? pub : 0;
  }
  const existing =
    opts.stored.holderSecretKey && isCompressedPubkeyHex(opts.stored.holderPublicKey)
      ? {
          sk: opts.stored.holderSecretKey.replace(/^0x/i, "").toUpperCase(),
          pk: opts.stored.holderPublicKey!.replace(/^0x/i, "").toUpperCase(),
        }
      : null;
  const payload = await buildConvertPayload({
    accountClassic: account,
    issuanceIdHex: issuanceId,
    sequence,
    amount,
    issuerPubKeyHex: issuerPk,
    existingKeypair: existing,
  });
  return {
    fields: {
      MPTokenIssuanceID: issuanceId,
      MPTAmount: String(amount),
      HolderEncryptedAmount: payload.HolderEncryptedAmount,
      IssuerEncryptedAmount: payload.IssuerEncryptedAmount,
      BlindingFactor: payload.BlindingFactor,
      HolderEncryptionKey: payload.HolderEncryptionKey,
      ZKProof: payload.ZKProof,
      // Same Sequence the proof was bound to (do not re-fetch and overwrite).
      Sequence: sequence,
    },
    keys: {
      holderSecretKey: payload.sk,
      holderPublicKey: payload.pk,
      issuerPublicKey: issuerPk,
      plaintextBalance: String(amount),
    },
    notes: [
      "Browser ElGamal + Schnorr PoK.",
      amount === 0
        ? "Amount 0 is dest opt-in (registers HolderEncryptionKey)."
        : `Converting public ${amount} MPT.`,
    ],
  };
}

export async function fillClawbackLocal(opts: {
  rpc: Rpc;
  account: string;
  issuanceId: string;
  holder: string;
  amount?: string;
  stored: ConfMptKeyRecord;
}): Promise<LocalFillResult> {
  const issuanceId = opts.issuanceId.replace(/^0x/i, "").toUpperCase();
  const account = opts.account.trim();
  const holder = opts.holder.trim();
  const issuerSk = String(opts.stored.issuerSecretKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  let issuerPk = String(opts.stored.issuerPublicKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  if (!issuerSk || !isCompressedPubkeyHex(issuerPk)) {
    throw new Error(
      "Issuer ElGamal secret missing. Run issuerKey in this lane first and keep the session keys.",
    );
  }
  const rpc = opts.rpc;
  const sequence = await accountSequence(rpc, account);
  const holderMpt = await mptokenObject(rpc, holder, issuanceId);
  const issuerBal = hexField(holderMpt, "IssuerEncryptedBalance");
  if (!issuerBal || issuerBal.length < 132) {
    throw new Error("Holder has no IssuerEncryptedBalance to claw. Convert + Merge first.");
  }
  const iss = await issuanceObject(rpc, account, issuanceId);
  const ledgerPk = hexField(iss, "IssuerEncryptionKey");
  if (isCompressedPubkeyHex(ledgerPk) && ledgerPk !== issuerPk) {
    throw new Error(
      "Stored issuer key does not match on-ledger IssuerEncryptionKey. Clawback needs the exact secret from issuerKey.",
    );
  }
  if (isCompressedPubkeyHex(ledgerPk)) issuerPk = ledgerPk;

  let liveAmt: number | null = null;
  try {
    liveAmt = elgamalDecryptAmount(issuerSk, issuerBal.slice(0, 132), 1_000_000);
  } catch {
    throw new Error(
      "Cannot decrypt IssuerEncryptedBalance with stored issuer secret (wrong key or corrupt CT).",
    );
  }
  const requested = Number(opts.amount);
  const amount = liveAmt;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("amount must be a positive integer");
  }
  const amountNote =
    Number.isFinite(requested) && requested > 0 && requested !== liveAmt
      ? `MPTAmount ${requested} synced to IssuerEncryptedBalance ${liveAmt}.`
      : `Claw amount ${amount} synced from IssuerEncryptedBalance.`;
  const ct66 = fromHex(issuerBal.slice(0, 132));
  const ctx = getClawbackContextHash(account, issuanceId, sequence, holder);
  const proof = clawbackProve({
    issuerSkHex: issuerSk,
    issuerPkHex: issuerPk,
    amount,
    ciphertext66: ct66,
    contextHash: ctx,
  });
  return {
    fields: {
      MPTokenIssuanceID: issuanceId,
      Holder: holder,
      MPTAmount: String(amount),
      ZKProof: toHex(proof),
      Sequence: sequence,
    },
    keys: {
      issuerSecretKey: issuerSk,
      issuerPublicKey: issuerPk,
    },
    notes: [`Browser clawback sigma ${proof.length} bytes.`, amountNote],
  };
}

export async function fillSendLocal(opts: {
  rpc: Rpc;
  account: string;
  issuanceId: string;
  destination: string;
  amount?: string;
  stored: ConfMptKeyRecord;
}): Promise<LocalFillResult> {
  const issuanceId = opts.issuanceId.replace(/^0x/i, "").toUpperCase();
  const account = opts.account.trim();
  const dest = opts.destination.trim();
  const holderSk = String(opts.stored.holderSecretKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  const holderPk = String(opts.stored.holderPublicKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  if (!holderSk || !isCompressedPubkeyHex(holderPk)) {
    throw new Error("Holder ElGamal secret missing. Convert first so the holder key is stored.");
  }
  const amount = Number(opts.amount ?? "1");
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("amount must be a positive integer");
  }
  const rpc = opts.rpc;
  const sequence = await accountSequence(rpc, account);
  const mpt = await mptokenObject(rpc, account, issuanceId);
  const spending = hexField(mpt, "ConfidentialBalanceSpending");
  const version = Number(mpt?.ConfidentialBalanceVersion || 0);
  if (!spending) {
    throw new Error("No ConfidentialBalanceSpending - Convert then MergeInbox first.");
  }
  if (!version) {
    throw new Error(
      "ConfidentialBalanceVersion is 0 - MergeInbox first so proofs bind the live version.",
    );
  }
  const resolved = resolvePlaintextBalance(opts.stored.plaintextBalance, holderSk, spending, amount);
  const balance = resolved.balance;
  if (amount > balance) {
    throw new Error(`amount ${amount} exceeds live plaintextBalance ${balance}`);
  }
  let issuerPk = String(opts.stored.issuerPublicKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  if (!isCompressedPubkeyHex(issuerPk)) {
    const issuerAddr = String(mpt?.Issuer || account);
    const iss = await issuanceObject(rpc, issuerAddr, issuanceId);
    issuerPk = hexField(iss, "IssuerEncryptionKey");
  }
  if (!isCompressedPubkeyHex(issuerPk)) {
    throw new Error("Could not read IssuerEncryptionKey from the issuance.");
  }
  const destMpt = await mptokenObject(rpc, dest, issuanceId);
  const destPk = hexField(destMpt, "HolderEncryptionKey");
  if (!isCompressedPubkeyHex(destPk)) {
    throw new Error("Destination has no HolderEncryptionKey - they must Convert (amount 0) first.");
  }
  const ctx = getSendContextHash(account, issuanceId, sequence, dest, version);
  const proved = buildSendProof({
    holderSkHex: holderSk,
    holderPkHex: holderPk,
    destPkHex: destPk,
    issuerPkHex: issuerPk,
    amount,
    balance,
    spendingCtHex: spending,
    contextHashHex: toHex(ctx),
  });
  return {
    fields: {
      MPTokenIssuanceID: issuanceId,
      Destination: dest,
      ...proved,
      Sequence: sequence,
    },
    keys: {
      holderSecretKey: holderSk,
      holderPublicKey: holderPk,
      issuerPublicKey: issuerPk,
      plaintextBalance: String(balance),
    },
    notes: [
      `Browser mpt-crypto send_proof ${proved.ZKProof.length / 2} bytes.`,
      ...(resolved.note ? [resolved.note] : []),
    ],
  };
}

export async function fillConvertBackLocal(opts: {
  rpc: Rpc;
  account: string;
  issuanceId: string;
  amount?: string;
  stored: ConfMptKeyRecord;
}): Promise<LocalFillResult> {
  const issuanceId = opts.issuanceId.replace(/^0x/i, "").toUpperCase();
  const account = opts.account.trim();
  const holderSk = String(opts.stored.holderSecretKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  const holderPk = String(opts.stored.holderPublicKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  if (!holderSk || !isCompressedPubkeyHex(holderPk)) {
    throw new Error("Holder ElGamal secret missing. Convert first so the holder key is stored.");
  }
  const amount = Number(opts.amount ?? "1");
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("amount must be a positive integer");
  }
  const rpc = opts.rpc;
  const sequence = await accountSequence(rpc, account);
  const mpt = await mptokenObject(rpc, account, issuanceId);
  const spending = hexField(mpt, "ConfidentialBalanceSpending");
  const version = Number(mpt?.ConfidentialBalanceVersion || 0);
  if (!spending) {
    throw new Error("No ConfidentialBalanceSpending - Convert then MergeInbox first.");
  }
  if (!version) {
    throw new Error(
      "ConfidentialBalanceVersion is 0 - MergeInbox first so proofs bind the live version.",
    );
  }
  const resolved = resolvePlaintextBalance(opts.stored.plaintextBalance, holderSk, spending, amount);
  const balance = resolved.balance;
  if (amount > balance) {
    throw new Error(`amount ${amount} exceeds live plaintextBalance ${balance}`);
  }
  let issuerPk = String(opts.stored.issuerPublicKey || "")
    .replace(/^0x/i, "")
    .toUpperCase();
  if (!isCompressedPubkeyHex(issuerPk)) {
    const issuerAddr = String(mpt?.Issuer || account);
    const iss = await issuanceObject(rpc, issuerAddr, issuanceId);
    issuerPk = hexField(iss, "IssuerEncryptionKey");
  }
  if (!isCompressedPubkeyHex(issuerPk)) {
    throw new Error("Could not read IssuerEncryptionKey from the issuance.");
  }
  const ctx = getConvertBackContextHash(account, issuanceId, sequence, version);
  const proved = buildConvertBackProof({
    holderSkHex: holderSk,
    holderPkHex: holderPk,
    issuerPkHex: issuerPk,
    amount,
    balance,
    spendingCtHex: spending,
    contextHashHex: toHex(ctx),
  });
  return {
    fields: {
      MPTokenIssuanceID: issuanceId,
      ...proved,
      Sequence: sequence,
    },
    keys: {
      holderSecretKey: holderSk,
      holderPublicKey: holderPk,
      issuerPublicKey: issuerPk,
      plaintextBalance: String(balance),
    },
    notes: [
      `Browser mpt-crypto convert_back_proof ${proved.ZKProof.length / 2} bytes.`,
      ...(resolved.note ? [resolved.note] : []),
    ],
  };
}
