/**
 * Barrage engine: one step for one lane. Builds NetworkID, Sequence, Fee and
 * LastLedgerSequence, signs locally (first party, plus LoanSet counterparty), submits and
 * waits for validation. Pure TS (no React, no window) so the page and the CLI harness
 * run the same code. Never throws: failures come back as a record.
 */
import { encode, encodeForSigning, type XrplDefinitions } from "ripple-binary-codec";
import { hashSignedBlob } from "../lib/pq/pqWallet";
import type { BarrageKeyType } from "../wallets/types";
import type { AnyTx, Built } from "./builders";
import type { FireRole, FireWallet, PayloadSigner } from "./sign";
import type { BarrageBlock, BarrageStep } from "./steps";

export type BarrageRecordKind = "tx" | "rpc" | "setup";

export type BarrageRecord = {
  id: string;
  runId: string;
  laneId: string;
  keyType: BarrageKeyType;
  lap: number;
  stepId: string;
  block: BarrageBlock;
  kind: BarrageRecordKind;
  txType: string;
  role: FireRole | string;
  account: string;
  hash: string;
  submitResult: string;
  submitMessage: string;
  finalResult: string;
  validated: boolean;
  ledgerIndex: number | null;
  sequence: number | null;
  feeDrops: string;
  blobBytes: number;
  sigBytes: number;
  signMs: number;
  /** Round trip of the submit (or RPC) call. */
  submitMs: number | null;
  /**
   * Wall time from submit return until the first validated `tx` sighting.
   * Network close time (similar across key types). Not signing time.
   */
  validateMs: number | null;
  /** Wall clock when the submit (or RPC) went out. */
  at: number;
  /** Wall clock when the record finished. */
  doneAt: number;
  skipped: boolean;
  retries: number;
  error: string;
  note: string;
  tag?: "alpha";
  rail?: string;
  expected?: string;
  title?: string;
  outcome?: "ok" | "expected" | "leftover" | "accepted" | "unexpected" | "skipped" | "starved";
  area?: string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BarrageRpc = (req: Record<string, any>) => Promise<any>;

export type EngineCtx = {
  rpc: BarrageRpc;
  definitions: XrplDefinitions;
  networkId: number;
  sign: PayloadSigner;
  runId: string;
  laneId: string;
  keyType: BarrageKeyType;
  lap: number;
  /** Core uses O/H/T; Alpha rails use A/B/C/D labels. */
  wallets: Record<string, FireWallet>;
  /** Next Sequence per address (shared by the lane). */
  seqs: Map<string, number>;
  /** Shared fee and ledger cache (all lanes). */
  net: NetCache;
  /** Fee ceiling in drops (escalation guard). */
  maxFeeDrops?: number;
  validateTimeoutMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Network name for messages (default AlphaNet). */
  networkLabel?: string;
  /** UOV: called on terNO_PQ_KEY. Publish the key and return true to retry once. */
  onNoPqKey?: (w: FireWallet) => Promise<boolean>;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Shared short cache for fee and validated ledger so lanes do not hammer the node. */
export class NetCache {
  private feeAt = 0;
  private fee: AnyTx | null = null;
  private ledAt = 0;
  private led: { index: number; closeRipple: number } | null = null;
  private rpc: BarrageRpc;
  private ttlMs: number;
  private now: () => number;
  constructor(rpc: BarrageRpc, ttlMs = 1500, now: () => number = Date.now) {
    this.rpc = rpc;
    this.ttlMs = ttlMs;
    this.now = now;
  }
  async feeDrops(): Promise<{ open: number; base: number; min: number }> {
    if (!this.fee || this.now() - this.feeAt > this.ttlMs) {
      const f = await this.rpc({ command: "fee" });
      this.fee = f?.drops || {};
      this.feeAt = this.now();
    }
    const d = this.fee || {};
    return {
      open: Number(d.open_ledger_fee || 10),
      base: Number(d.base_fee || 10),
      min: Number(d.minimum_fee || 10),
    };
  }
  async validated(force = false): Promise<{ index: number; closeRipple: number }> {
    if (force || !this.led || this.now() - this.ledAt > this.ttlMs) {
      const l = await this.rpc({ command: "ledger", ledger_index: "validated" });
      const index = Number(l?.ledger_index || l?.ledger?.ledger_index || 0);
      const closeRipple = Number(l?.ledger?.close_time || 0);
      this.led = { index, closeRipple };
      this.ledAt = this.now();
    }
    return this.led!;
  }
}

/** Twice the open ledger fee, at least the floor, capped by the ceiling (unless the floor is higher). */
export function pickFee(
  f: { open: number; base: number; min: number },
  minFeeDrops = 0,
  maxFeeDrops = 10_000,
): string {
  const want = Math.max(f.open, f.base, f.min) * 2;
  const capped = Math.min(want, maxFeeDrops);
  return String(Math.max(capped, minFeeDrops, f.base));
}

/** Fee ceiling by key type. Large PQ blobs need headroom under load (telINSUF_FEE_P → cascade skips). */
export function maxFeeDropsForKey(keyType: string): number {
  if (keyType === "sphincs") return 100_000;
  if (keyType === "ml-dsa-65" || keyType === "dilithium") return 50_000;
  if (keyType === "falcon" || keyType === "uov") return 50_000;
  return 10_000;
}

/** LastLedgerSequence pad. Slow browser signers (Sphincs) need more ledgers after LLS is set. */
export function llsPadForKey(keyType: string): number {
  if (keyType === "sphincs") return 40;
  if (keyType === "ml-dsa-65" || keyType === "dilithium" || keyType === "uov") return 30;
  return 20;
}

const COUNTERPARTY_PREFIX = "43505400";

export function counterpartyPayload(tx: AnyTx, definitions: XrplDefinitions): string {
  const stx = encodeForSigning(tx as never, definitions);
  if (!stx.toUpperCase().startsWith("53545800")) throw new Error("Unexpected TxSign prefix");
  return COUNTERPARTY_PREFIX + stx.slice(8);
}

function stripEmpty(tx: AnyTx): AnyTx {
  const out: AnyTx = {};
  for (const [k, v] of Object.entries(tx)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

export function blankRecord(
  ctx: Pick<EngineCtx, "runId" | "laneId" | "keyType" | "lap">,
  step: Pick<BarrageStep, "id" | "block" | "txType"> & {
    kind: BarrageRecordKind;
    role?: FireRole | string;
    title?: string;
  },
  account: string,
): BarrageRecord {
  const now = Date.now();
  const role = (step.role === "O" || step.role === "H" || step.role === "T" ? step.role : "") as FireRole | "";
  return {
    id: `${ctx.runId}-${ctx.laneId}-${ctx.lap}-${step.id}-${Math.random().toString(36).slice(2, 7)}`,
    runId: ctx.runId,
    laneId: ctx.laneId,
    keyType: ctx.keyType,
    lap: ctx.lap,
    stepId: step.id,
    block: step.block,
    kind: step.kind,
    txType: step.txType,
    role,
    title: step.title || step.id,
    account,
    hash: "",
    submitResult: "",
    submitMessage: "",
    finalResult: "",
    validated: false,
    ledgerIndex: null,
    sequence: null,
    feeDrops: "",
    blobBytes: 0,
    sigBytes: 0,
    signMs: 0,
    submitMs: null,
    validateMs: null,
    at: now,
    doneAt: now,
    skipped: false,
    retries: 0,
    error: "",
    note: "",
  };
}

export function isRecordOk(r: BarrageRecord): boolean {
  if (r.skipped) return false;
  if (r.kind === "rpc" || r.kind === "setup") return r.finalResult === "ok" || r.finalResult === "tesSUCCESS";
  return r.validated && r.finalResult === "tesSUCCESS";
}

export function isRecordFailed(r: BarrageRecord): boolean {
  // Alpha runs: an expected error or a known leftover is a pass, not a failure.
  if (r.outcome === "expected" || r.outcome === "leftover") return false;
  return !r.skipped && !isRecordOk(r) && r.doneAt > 0 && (r.error !== "" || r.finalResult !== "");
}

async function sequenceFor(ctx: EngineCtx, address: string, force = false): Promise<number> {
  if (!force && ctx.seqs.has(address)) return ctx.seqs.get(address)!;
  const info = await ctx.rpc({ command: "account_info", account: address, ledger_index: "current" });
  const seq = Number(info?.account_data?.Sequence);
  if (!Number.isFinite(seq)) throw new Error(`Account not found on ${ctx.networkLabel || "AlphaNet"}. Fund it first.`);
  ctx.seqs.set(address, seq);
  return seq;
}

const isFinalReject = (r: string) => /^(tem|tef|tel)/.test(r);
const RESYNC = new Set(["tefPAST_SEQ", "terPRE_SEQ", "tefMAX_LEDGER"]);
const FEE_RETRY = new Set(["telINSUF_FEE_P", "telCAN_NOT_QUEUE_FEE", "telCAN_NOT_QUEUE"]);

/** Sign, submit and wait for one built step. */
export async function runTxStep(
  step: BarrageStep,
  built: Exclude<Built, { skip: string }>,
  ctx: EngineCtx,
): Promise<{ record: BarrageRecord; raw: AnyTx | null }> {
  const sleep = ctx.sleep || defaultSleep;
  const signer = ctx.wallets[step.role];
  // Delegated steps (Alpha runs): the tx Account is the delegator, the wallet signs as Delegate.
  const from = built.fromAccount || signer.address;
  const ticketed = built.tx.TicketSequence !== undefined && built.tx.TicketSequence !== null;
  const rec = blankRecord(ctx, { ...step, kind: "tx" }, from);
  let raw: AnyTx | null = null;
  let healed = false;
  let feeFloor = built.minFeeDrops || 0;
  // Clawback bursts and parallel-lane load can leave a stale Sequence; force a ledger refresh.
  const forceSeqAlways =
    String(built.tx.TransactionType || step.txType) === "PaymentChannelClawback";
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      rec.retries = attempt;
      // Confidential proofs bind Sequence at build time. Prefer that Sequence on the
      // first attempt so we do not resign a mismatched proof (tecBAD_PROOF).
      const boundSeq = Number(built.tx.Sequence);
      const hasBoundSeq =
        !ticketed &&
        attempt === 0 &&
        Number.isFinite(boundSeq) &&
        boundSeq > 0 &&
        Boolean(built.tx.ZKProof || built.tx.EncryptedVotes);
      const seq = hasBoundSeq
        ? boundSeq
        : await sequenceFor(
            ctx,
            from,
            forceSeqAlways || (attempt > 0 && RESYNC.has(rec.submitResult)),
          );
      if (hasBoundSeq) ctx.seqs.set(from, boundSeq);
      const f = await ctx.net.feeDrops();
      const feeCap = ctx.maxFeeDrops ?? maxFeeDropsForKey(ctx.keyType);
      const llsPad = llsPadForKey(ctx.keyType);
      // Fresh ledger right before we bind LLS (cache can be stale under parallel lanes).
      const led = await ctx.net.validated(true);
      const tx: AnyTx = stripEmpty({
        ...built.tx,
        Account: from,
        NetworkID: ctx.networkId,
        // A ticketed tx must carry Sequence 0 so the ticket is consumed.
        Sequence: ticketed ? 0 : seq,
        Fee: pickFee(f, feeFloor, feeCap),
        LastLedgerSequence: led.index + llsPad,
        SigningPubKey: signer.publicKey,
      });
      if (tx.Flags === undefined) tx.Flags = 0;
      rec.sequence = seq;
      rec.feeDrops = String(tx.Fee);

      const signOnce = async () => {
        const payload = encodeForSigning(tx as never, ctx.definitions);
        tx.TxnSignature = await ctx.sign(payload, signer);
        if (built.cosign) {
          const cp = ctx.wallets[built.cosign];
          const cpSig = await ctx.sign(counterpartyPayload(tx, ctx.definitions), cp);
          tx.CounterpartySignature = { SigningPubKey: cp.publicKey, TxnSignature: cpSig };
        }
      };

      const t0 = Date.now();
      await signOnce();
      // Slow PQ sign can burn several ledgers after LLS was chosen. Refresh and re-sign.
      if (Date.now() - t0 > 1200) {
        const led2 = await ctx.net.validated(true);
        const newLls = led2.index + llsPad;
        if (newLls > Number(tx.LastLedgerSequence || 0)) {
          tx.LastLedgerSequence = newLls;
          await signOnce();
        }
      }
      const blob = encode(tx as never, ctx.definitions);
      rec.signMs = Date.now() - t0;
      rec.blobBytes = blob.length / 2;
      rec.sigBytes = String(tx.TxnSignature || "").length / 2;
      rec.hash = hashSignedBlob(blob);

      rec.at = Date.now();
      const sub = await ctx.rpc({ command: "submit", tx_blob: blob });
      const submittedAt = Date.now();
      rec.submitMs = submittedAt - rec.at;
      rec.submitResult = String(sub?.engine_result || "");
      rec.submitMessage = String(sub?.engine_result_message || "");
      const serverHash = String(sub?.tx_json?.hash || "");
      if (serverHash) rec.hash = serverHash.toUpperCase();

      if (rec.submitResult === "terNO_PQ_KEY") {
        // Not applied and no sequence used. Republish the UOV key and retry once.
        ctx.seqs.delete(from);
        if (ctx.onNoPqKey && !healed) {
          healed = true;
          const pubWallet =
            ctx.wallets[step.role] ||
            Object.values(ctx.wallets).find((w) => w.address === from);
          if (pubWallet && (await ctx.onNoPqKey(pubWallet))) {
            rec.note = "terNO_PQ_KEY: key republished with PQKeySet, retried once (healed).";
            continue;
          }
        }
        rec.finalResult = rec.submitResult;
        rec.error = "terNO_PQ_KEY: the UOV key is not on ledger and the republish did not succeed.";
        rec.doneAt = Date.now();
        return { record: rec, raw: sub };
      }
      if (RESYNC.has(rec.submitResult)) {
        ctx.seqs.delete(from);
        // Brief pause so account_info catches up after a racing apply.
        await sleep(400 + attempt * 200);
        continue;
      }
      if (FEE_RETRY.has(rec.submitResult)) {
        // Raise floor so the next attempt clears telINSUF_FEE_P under load.
        feeFloor = Math.max(feeFloor * 2, Number(tx.Fee || 0) * 2, f.open * 4);
        await sleep(1500);
        continue;
      }
      if (isFinalReject(rec.submitResult)) {
        rec.finalResult = rec.submitResult;
        rec.error = rec.submitMessage || rec.submitResult;
        rec.doneAt = Date.now();
        return { record: rec, raw: sub };
      }
      // tes, tec and ter (queued) consume the sequence once applied.
      if (ticketed) ctx.seqs.delete(from);
      else ctx.seqs.set(from, seq + 1);

      const lls = Number(tx.LastLedgerSequence);
      const deadline = Date.now() + (ctx.validateTimeoutMs ?? 90_000);
      // Poll immediately first. A leading sleep padded every validateMs by ~pollMs.
      let firstPoll = true;
      while (Date.now() < deadline) {
        if (!firstPoll) await sleep(ctx.pollMs ?? 750);
        firstPoll = false;
        let got: AnyTx | null = null;
        try {
          got = await ctx.rpc({ command: "tx", transaction: rec.hash });
        } catch {
          got = null;
        }
        if (got?.validated) {
          raw = got;
          rec.validated = true;
          rec.validateMs = Date.now() - submittedAt;
          rec.ledgerIndex = Number(got.ledger_index) || null;
          const meta = got.meta || got.metaData;
          rec.finalResult = String(meta?.TransactionResult || "");
          if (rec.finalResult !== "tesSUCCESS") rec.error = rec.finalResult;
          rec.doneAt = Date.now();
          return { record: rec, raw };
        }
        const v = await ctx.net.validated().catch(() => null);
        if (v && v.index > lls + 1) break;
      }
      ctx.seqs.delete(from);
      rec.error = `Not validated by LastLedgerSequence ${lls} (submit said ${rec.submitResult || "nothing"}).`;
      rec.doneAt = Date.now();
      return { record: rec, raw };
    }
    rec.finalResult = rec.submitResult;
    rec.error = rec.submitMessage || rec.submitResult || "Gave up after retries.";
    rec.doneAt = Date.now();
    return { record: rec, raw };
  } catch (e) {
    const err = e as Error & { data?: AnyTx };
    rec.error = String(err?.data?.error_message || err?.data?.error || err?.message || e);
    rec.doneAt = Date.now();
    ctx.seqs.delete(from);
    return { record: rec, raw };
  }
}

/** Read-only RPC step (Observe): times the round trip, checks the answer. */
export async function runRpcStep(step: BarrageStep, ctx: EngineCtx): Promise<BarrageRecord> {
  const w = ctx.wallets[step.role];
  const rec = blankRecord(ctx, { ...step, kind: "rpc" }, w.address);
  try {
    rec.at = Date.now();
    const res = await ctx.rpc({ command: step.txType, account: w.address, ledger_index: "validated" });
    rec.submitMs = Date.now() - rec.at;
    rec.ledgerIndex = Number(res?.ledger_index || res?.ledger_current_index) || null;
    if (step.txType === "account_info") {
      const bal = res?.account_data?.Balance;
      rec.finalResult = bal ? "ok" : "missing";
      rec.note = bal ? `Balance ${bal} drops, OwnerCount ${res?.account_data?.OwnerCount ?? "?"}` : "";
    } else {
      const lines = Array.isArray(res?.lines) ? res.lines : null;
      rec.finalResult = lines ? "ok" : "missing";
      rec.note = lines ? `${lines.length} trust line(s)` : "";
    }
    if (rec.finalResult !== "ok") rec.error = "Unexpected response";
  } catch (e) {
    const err = e as Error & { data?: AnyTx };
    rec.error = String(err?.data?.error_message || err?.data?.error || err?.message || e);
  }
  rec.doneAt = Date.now();
  return rec;
}
