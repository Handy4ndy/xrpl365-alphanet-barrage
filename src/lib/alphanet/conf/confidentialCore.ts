/**
 * AlphaNet confidential MPT and voting builders for Barrage (adapted from Devnet confidentialCore).
 * Uses ./mptCrypto, ./mptBytes, ./ballotProver. ElGamal secrets live in the caller's ConfKeyStore
 * (per-lane MemoryKeyStore). Nothing here logs a secret.
 *
 * Honesty notes (AlphaNet rippled): HolderKeyUpdate and MirrorUpdate ZKProofs are NOT verified yet
 * (placeholders). Lattice (Lether) proofs are not in this path.
 */
import { elgamalDecryptAmount, elgamalEncrypt, generateElGamalKeypair, pokSkProve } from "./mptCrypto";
import { be16, be32, concat, fromHex, intOf, ptMul, ptParse, ptSer, randomScalar, sha512Half, toHex } from "./mptBytes";
import { decodeAccountID } from "ripple-address-codec";
import { recordProofBinding } from "./proofBindings";
import { BALLOT_MAX_OPTIONS_THIS_BUILD, buildBallotCreate, buildBallotFinalize, buildBallotVote, ballotDigest, tallyCiphertexts } from "./ballotProver";

export type KeyPair = { sk: string; pk: string };
/** Minimal key store: candidate key pairs per slot, newest last. */
export interface ConfKeyStore {
  list(slot: string): KeyPair[];
  add(slot: string, k: KeyPair): void;
}
export type Rpc = (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;

export const slotIssuer = (issuanceId: string) => `issuer:${issuanceId.toUpperCase()}`;
export const slotHolder = (account: string, issuanceId: string) => `holder:${account.trim()}:${issuanceId.toUpperCase()}`;
export const slotTally = (ballotId: string) => `tally:${ballotId.toUpperCase()}`;

const norm = (h: unknown) => String(h || "").replace(/^0x/i, "").toUpperCase();
const MAX_SLOT = 6;

export class MemoryKeyStore implements ConfKeyStore {
  private m = new Map<string, KeyPair[]>();
  list(slot: string): KeyPair[] {
    return [...(this.m.get(slot) || [])];
  }
  add(slot: string, k: KeyPair): void {
    const cur = (this.m.get(slot) || []).filter((x) => norm(x.pk) !== norm(k.pk));
    cur.push({ sk: norm(k.sk), pk: norm(k.pk) });
    this.m.set(slot, cur.slice(-MAX_SLOT));
  }
  clear(): void {
    this.m.clear();
  }
}

/** The stored key pair whose public key is the one on ledger (or null). */
export function pickKey(store: ConfKeyStore, slot: string, ledgerPk: unknown): KeyPair | null {
  const pk = norm(ledgerPk);
  if (!pk) return null;
  return store.list(slot).find((k) => norm(k.pk) === pk) || null;
}

/** Simple JSON-RPC helpers. */
export async function accountSeq(rpc: Rpc, account: string): Promise<number> {
  const r = await rpc("account_info", { account, ledger_index: "current" });
  const s = Number((r.account_data as Record<string, unknown> | undefined)?.Sequence);
  if (!Number.isFinite(s)) throw new Error("Could not read the account Sequence.");
  return s;
}
export async function mptokenOf(rpc: Rpc, account: string, issuanceId: string): Promise<Record<string, unknown> | null> {
  const r = await rpc("ledger_entry", { mptoken: { mpt_issuance_id: issuanceId.toUpperCase(), account }, ledger_index: "validated" });
  return (r.node as Record<string, unknown>) || null;
}
export async function issuanceOf(rpc: Rpc, issuanceId: string): Promise<Record<string, unknown> | null> {
  const r = await rpc("ledger_entry", { mpt_issuance: issuanceId.toUpperCase(), ledger_index: "validated" });
  return (r.node as Record<string, unknown>) || null;
}
export async function ballotOf(rpc: Rpc, ballotId: string): Promise<Record<string, unknown> | null> {
  const r = await rpc("ledger_entry", { index: ballotId.toUpperCase(), ledger_index: "validated" });
  return (r.node as Record<string, unknown>) || null;
}
/** Close time (ripple seconds) of the newest validated ledger; the node checks ballot windows against it. */
export async function ledgerCloseTime(rpc: Rpc): Promise<number> {
  const r = await rpc("ledger", { ledger_index: "validated" });
  const l = (r.ledger || {}) as Record<string, unknown>;
  return Number(l.close_time || 0);
}

/** Wait until the validated ledger close time reaches `target` (ripple seconds). */
export async function waitForLedgerTime(rpc: Rpc, target: number, onStatus?: (s: string) => void, maxSec = 240): Promise<void> {
  const t0 = Date.now();
  for (;;) {
    const now = await ledgerCloseTime(rpc);
    if (now >= target) return;
    if ((Date.now() - t0) / 1000 > maxSec) throw new Error("Timed out waiting for the ledger clock.");
    onStatus?.(`Waiting for the ledger clock (${target - now}s to go)...`);
    await new Promise((r) => setTimeout(r, Math.min(5000, Math.max(2000, (target - now) * 500))));
  }
}

export type Built = { fields: Record<string, unknown>; notes: string[] };

/** New (or rotated) issuer ElGamal key for MPTokenIssuanceSet. */
export function buildIssuerKey(store: ConfKeyStore, issuanceId: string): Built {
  const k = generateElGamalKeypair();
  store.add(slotIssuer(issuanceId), k);
  return { fields: { MPTokenIssuanceID: issuanceId.toUpperCase(), IssuerEncryptionKey: norm(k.pk) }, notes: ["New issuer ElGamal key generated in this browser."] };
}

/** Context used for the placeholder proofs (not verified by this node build). */
function placeholderContext(tt: number, account: string, issuanceId: string, seq: number): Uint8Array {
  return sha512Half(concat(be16(tt), Uint8Array.from(decodeAccountID(account)), fromHex(issuanceId), be32(seq)));
}

/**
 * The shared elgamalDecryptAmount throws for an encryption of 0 with a non zero r (C2 - sk C1 is the
 * point at infinity, which cannot be serialized). The node writes exactly that "canonical zero" to the
 * inbox after MergeInbox, so check for it here instead of changing the Devnet file.
 */
function isEncryptionOfZero(sk: string, ct: string): boolean {
  try {
    const b = fromHex(ct.slice(0, 132));
    const skC1 = ptMul(ptParse(b.subarray(0, 33)), intOf(fromHex(sk)));
    return !!skC1 && toHex(ptSer(skC1)).toUpperCase() === toHex(b.subarray(33, 66)).toUpperCase();
  } catch {
    return false;
  }
}
const decrypt = (sk: string, ct: string, max: number): number | null => {
  if (isEncryptionOfZero(sk, ct)) return 0;
  try {
    return elgamalDecryptAmount(sk, ct.slice(0, 132), max);
  } catch {
    return null;
  }
};

/**
 * ConfidentialMPTHolderKeyUpdate, rotation mode (tfHolderKeyRotation 0x10000). Decrypts the holder's
 * spending and inbox balances with the current key and re-encrypts them under a new key.
 */
export async function buildHolderKeyRotate(rpc: Rpc, store: ConfKeyStore, account: string, issuanceId: string, maxAmount = 100_000): Promise<Built> {
  const id = issuanceId.toUpperCase();
  const mpt = await mptokenOf(rpc, account, id);
  if (!mpt || !mpt.HolderEncryptionKey) throw new Error("No registered HolderEncryptionKey for this holder. Convert first (tecNO_PERMISSION otherwise).");
  const cur = pickKey(store, slotHolder(account, id), mpt.HolderEncryptionKey);
  if (!cur) throw new Error("This browser does not hold the current holder ElGamal secret, so the balances cannot be re-encrypted.");
  const spend = decrypt(cur.sk, String(mpt.ConfidentialBalanceSpending || ""), maxAmount);
  const inbox = decrypt(cur.sk, String(mpt.ConfidentialBalanceInbox || ""), maxAmount);
  if (spend === null || inbox === null) throw new Error("Could not decrypt the current confidential balances.");
  const seq = await accountSeq(rpc, account);
  const nk = generateElGamalKeypair();
  store.add(slotHolder(account, id), nk);
  const pk = fromHex(nk.pk);
  const proof = pokSkProve(nk.sk, nk.pk, placeholderContext(93, account, id, seq));
  return {
    fields: {
      Flags: 0x10000,
      MPTokenIssuanceID: id,
      HolderEncryptionKey: norm(nk.pk),
      ConfidentialBalanceSpending: toHex(elgamalEncrypt(spend, pk, randomScalar())).toUpperCase(),
      ConfidentialBalanceInbox: toHex(elgamalEncrypt(inbox, pk, randomScalar())).toUpperCase(),
      ZKProof: toHex(proof).toUpperCase(),
      Sequence: seq,
    },
    notes: [`Re-encrypted spending ${spend} and inbox ${inbox} under a new holder key.`, "ZKProof is a placeholder (64 byte proof of possession): AlphaNet does not verify HolderKeyUpdate proofs yet."],
  };
}

/**
 * ConfidentialMPTMirrorUpdate, issuer mode: after the issuer rotated IssuerEncryptionKey, re-encrypt one
 * holder's IssuerEncryptedBalance under the new key. Needs the old issuer secret to read the amount.
 */
export async function buildMirrorUpdateIssuer(rpc: Rpc, store: ConfKeyStore, issuer: string, holder: string, issuanceId: string, maxAmount = 100_000): Promise<Built> {
  const id = issuanceId.toUpperCase();
  const iss = await issuanceOf(rpc, id);
  const mpt = await mptokenOf(rpc, holder, id);
  if (!iss || !iss.IssuerEncryptionKey) throw new Error("The issuance has no IssuerEncryptionKey.");
  if (!mpt || !mpt.IssuerEncryptedBalance) throw new Error("The holder has no IssuerEncryptedBalance (tecNO_PERMISSION).");
  if (Number(mpt.IssuerKeyMirrorEpoch || 0) === Number(iss.IssuerKeyEpoch || 0)) {
    throw new Error("The holder mirror is already current. the node only allows MirrorUpdate after the issuer key rotates (tecNO_PERMISSION).");
  }
  const curPk = norm(iss.IssuerEncryptionKey);
  const ct = String(mpt.IssuerEncryptedBalance);
  let amount: number | null = null;
  for (const k of store.list(slotIssuer(id)).reverse()) {
    if (norm(k.pk) === curPk) continue;
    amount = decrypt(k.sk, ct, maxAmount);
    if (amount !== null) break;
  }
  if (amount === null) throw new Error("This browser does not hold the previous issuer secret, so the mirror amount cannot be read.");
  const seq = await accountSeq(rpc, issuer);
  const placeholder = toHex(concat(randomScalar(), randomScalar(), randomScalar(), randomScalar())).toUpperCase();
  return {
    fields: {
      MPTokenIssuanceID: id,
      Holder: holder,
      IssuerEncryptedAmount: toHex(elgamalEncrypt(amount, fromHex(curPk), randomScalar())).toUpperCase(),
      ZKProof: placeholder,
      Sequence: seq,
    },
    notes: [`Mirror re-encrypted under the new issuer key (amount ${amount}).`, "ZKProof is a 128 byte placeholder: AlphaNet does not verify MirrorUpdate proofs yet."],
  };
}

export type BallotCreateOpts = { owner: string; issuanceId: string; optionCount: number; openInSec: number; closeInSec: number; question: string };

/** BallotCreate in token mode (issuer only). Returns the ballot id too. */
export async function buildBallotCreateTx(rpc: Rpc, store: ConfKeyStore, o: BallotCreateOpts): Promise<Built & { ballotId: string }> {
  if (o.optionCount > BALLOT_MAX_OPTIONS_THIS_BUILD) {
    throw new Error(`Ballots are limited to ${BALLOT_MAX_OPTIONS_THIS_BUILD} options on this AlphaNet build: votes for more options cannot be proven (the node verifier takes 1 or 2 values).`);
  }
  const seq = await accountSeq(rpc, o.owner);
  const now = await ledgerCloseTime(rpc);
  const b = buildBallotCreate(o.owner, seq);
  store.add(slotTally(b.ballotId), b.tally);
  recordProofBinding(b.fields.ZKProof, { tt: "BallotCreate", account: o.owner, sequence: seq, ballotId: b.ballotId });
  return {
    ballotId: b.ballotId,
    fields: {
      MPTokenIssuanceID: o.issuanceId.toUpperCase(),
      Digest: ballotDigest(o.question),
      OptionCount: o.optionCount,
      TallyPublicKey: b.fields.TallyPublicKey,
      OpenTime: now + o.openInSec,
      CloseTime: now + o.closeInSec,
      ZKProof: b.fields.ZKProof,
      Sequence: seq,
    },
    notes: [`Ballot ${b.ballotId.slice(0, 12)}... tally key kept in this browser.`],
  };
}

/** BallotCastVote. `votes` defaults to splitting the voter weight: all but `minority` on option 0. */
export async function buildBallotVoteTx(rpc: Rpc, voter: string, ballotId: string, opts: { votes?: number[]; minority?: number; onStatus?: (s: string) => void; wait?: boolean } = {}): Promise<Built> {
  const ballot = await ballotOf(rpc, ballotId);
  if (!ballot) throw new Error("Ballot not found (tecNO_ENTRY).");
  const n = Number(ballot.OptionCount || 0);
  if (n > BALLOT_MAX_OPTIONS_THIS_BUILD) throw new Error(`This ballot has ${n} options. this AlphaNet build can only verify votes for 2.`);
  if (opts.wait) await waitForLedgerTime(rpc, Number(ballot.OpenTime || 0), opts.onStatus);
  let votes = opts.votes;
  if (!votes) {
    const id = String(ballot.MPTokenIssuanceID || "");
    const mpt = id ? await mptokenOf(rpc, voter, id) : null;
    const weight = Number(mpt?.MPTAmount || 0);
    if (!(weight > 0)) throw new Error("The voter holds no public MPT, so its vote weight is 0 (tecNO_ENTRY).");
    const minority = Math.min(opts.minority ?? 100, Math.floor(weight / 2));
    votes = [weight - minority, minority];
  }
  const seq = await accountSeq(rpc, voter);
  const v = buildBallotVote({ voter, ballotId, sequence: seq, tallyPk: String(ballot.TallyPublicKey), votes });
  recordProofBinding(v.ZKProof, { tt: "BallotCastVote", account: voter, sequence: seq, ballotId });
  return { fields: { BallotID: ballotId.toUpperCase(), EncryptedVotes: v.EncryptedVotes, ZKProof: v.ZKProof, BlindingFactor: v.BlindingFactor, Sequence: seq }, notes: [`Votes ${votes.join(" / ")} encrypted to the tally key.`] };
}

/** BallotFinalize: decrypt the on-ledger tally with the stored tally key and prove each result. */
export async function buildBallotFinalizeTx(rpc: Rpc, store: ConfKeyStore, account: string, ballotId: string, opts: { onStatus?: (s: string) => void; wait?: boolean; maxAmount?: number } = {}): Promise<Built> {
  const ballot = await ballotOf(rpc, ballotId);
  if (!ballot) throw new Error("Ballot not found (tecNO_ENTRY).");
  if (opts.wait) await waitForLedgerTime(rpc, Number(ballot.CloseTime || 0) + 1, opts.onStatus);
  const tally = pickKey(store, slotTally(ballotId), ballot.TallyPublicKey);
  if (!tally) throw new Error("This browser does not hold the tally secret for this ballot.");
  const cts = tallyCiphertexts(ballot);
  const results = cts.map((ct) => {
    const m = decrypt(tally.sk, ct, opts.maxAmount ?? 100_000);
    if (m === null) throw new Error("Could not decrypt the tally.");
    return m;
  });
  const seq = await accountSeq(rpc, account);
  const f = buildBallotFinalize({ account, ballotId, sequence: seq, tally, tallyCts: cts, results });
  recordProofBinding(f.ZKProof, { tt: "BallotFinalize", account, sequence: seq, ballotId });
  return { fields: { BallotID: ballotId.toUpperCase(), Results: f.Results, ZKProof: f.ZKProof, Sequence: seq }, notes: [`Tally ${results.join(" / ")} proven with the tally key.`] };
}

/** Record what a base confidential proof (Convert, Send, ConvertBack, Clawback) was bound to, for Review. */
export async function recordBaseBinding(rpc: Rpc, tt: string, account: string, issuanceId: string, zk: unknown, sequence?: number): Promise<void> {
  if (!zk) return;
  const seq = sequence ?? (await accountSeq(rpc, account));
  let version: number | undefined;
  if (tt === "ConfidentialMPTSend" || tt === "ConfidentialMPTConvertBack") {
    const mpt = await mptokenOf(rpc, account, issuanceId).catch(() => null);
    version = Number(mpt?.ConfidentialBalanceVersion || 0);
  }
  recordProofBinding(zk, { tt, account, issuanceId: issuanceId.toUpperCase(), sequence: seq, version });
}
