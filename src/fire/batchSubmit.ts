/**
 * Submit 2–8 same-signer txs as one tfAllOrNothing Batch (AlphaNet-validated TTs only).
 * Emits one BarrageRecord per inner. Falls back to sequential runTxStep on refuse.
 */
import { encode, encodeForSigning } from "ripple-binary-codec";
import { hashSignedBlob } from "../lib/pq/pqWallet";
import {
  BATCH_MAX_INNERS,
  TF_BATCH_ALL_OR_NOTHING,
  TF_INNER_BATCH,
  batchGate,
} from "./batchAllowed";
import type { AnyTx, Built } from "./builders";
import { blankRecord, pickFee, runTxStep, type BarrageRecord, type EngineCtx } from "./engine";
import type { BarrageStep } from "./steps";

export type BatchItem = {
  step: BarrageStep;
  built: Exclude<Built, { skip: string }>;
};

function stripEmpty(tx: AnyTx): AnyTx {
  const out: AnyTx = {};
  for (const [k, v] of Object.entries(tx)) {
    if (v === undefined || v === null) continue;
    // Batch inners require SigningPubKey present as "" (and Fee "0").
    if (v === "" && k !== "SigningPubKey" && k !== "Fee") continue;
    out[k] = v;
  }
  return out;
}

async function sequenceFor(ctx: EngineCtx, address: string, force = false): Promise<number> {
  if (!force && ctx.seqs.has(address)) return ctx.seqs.get(address)!;
  const info = await ctx.rpc({ command: "account_info", account: address, ledger_index: "current" });
  const seq = Number(info?.account_data?.Sequence);
  if (!Number.isFinite(seq)) throw new Error(`Account not found on ${ctx.networkLabel || "AlphaNet"}.`);
  ctx.seqs.set(address, seq);
  return seq;
}

async function fetchInnerResults(
  ctx: EngineCtx,
  account: string,
  parentHash: string,
  expectN: number,
): Promise<Array<{ hash: string; tt: string; result: string }>> {
  const parent = parentHash.toUpperCase();
  const out: Array<{ hash: string; tt: string; result: string }> = [];
  try {
    const r = await ctx.rpc({
      command: "account_tx",
      account,
      ledger_index_min: -1,
      ledger_index_max: -1,
      limit: Math.max(20, expectN * 4),
    });
    for (const item of r?.transactions || []) {
      const t = item.tx || item.tx_json || item;
      const meta = item.meta || item.metaData || {};
      const parentId = String(meta.ParentBatchID || t.ParentBatchID || "").toUpperCase();
      if (parentId !== parent) continue;
      out.push({
        hash: String(t.hash || item.hash || "").toUpperCase(),
        tt: String(t.TransactionType || ""),
        result: String(meta.TransactionResult || ""),
      });
      if (out.length >= expectN) break;
    }
  } catch {
    /* empty */
  }
  return out;
}

/**
 * Run a Batch of prepared items. On temINVALID_INNER_BATCH / throw, falls back to runTxStep each.
 */
export async function runBatchOrFallback(
  items: BatchItem[],
  ctx: EngineCtx,
): Promise<Array<{ record: BarrageRecord; raw: AnyTx | null; batched: boolean }>> {
  if (items.length < 2) {
    const one = items[0]!;
    const r = await runTxStep(one.step, one.built, ctx);
    return [{ ...r, batched: false }];
  }
  if (items.length > BATCH_MAX_INNERS) {
    const head = await runBatchOrFallback(items.slice(0, BATCH_MAX_INNERS), ctx);
    const tail = await runBatchOrFallback(items.slice(BATCH_MAX_INNERS), ctx);
    return [...head, ...tail];
  }

  for (const it of items) {
    const tt = String(it.built.tx.TransactionType || it.step.txType);
    const gate = batchGate(tt, it.built.tx as Record<string, unknown>, {
      cosignBy: it.built.cosign,
      fromAccount: it.built.fromAccount,
    });
    if (gate !== "ok") {
      const all = [];
      for (const x of items) {
        const r = await runTxStep(x.step, x.built, ctx);
        all.push({ ...r, batched: false });
      }
      return all;
    }
  }

  const signer = ctx.wallets[items[0]!.step.role];
  const from = items[0]!.built.fromAccount || signer.address;
  for (const it of items) {
    const f = it.built.fromAccount || ctx.wallets[it.step.role].address;
    if (f !== from) {
      const all = [];
      for (const x of items) {
        const r = await runTxStep(x.step, x.built, ctx);
        all.push({ ...r, batched: false });
      }
      return all;
    }
  }

  const sleep = ctx.sleep || ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const records = items.map((it) =>
    blankRecord(ctx, { ...it.step, kind: "tx" }, from),
  );

  try {
    const baseSeq = await sequenceFor(ctx, from, true);
    const f = await ctx.net.feeDrops();
    const led = await ctx.net.validated();
    const minFee = Math.max(
      1000,
      12 * (2 + items.length),
      ...items.map((it) => it.built.minFeeDrops || 0),
    );

    const RawTransactions = items.map((it, i) => {
      const inner = stripEmpty({
        ...(it.built.tx as AnyTx),
        Account: from,
        NetworkID: ctx.networkId,
        Flags: Number((it.built.tx as AnyTx).Flags || 0) | TF_INNER_BATCH,
        Fee: "0",
        SigningPubKey: "",
        Sequence: baseSeq + 1 + i,
      });
      delete inner.TxnSignature;
      delete inner.LastLedgerSequence;
      return { RawTransaction: inner };
    });

    const outer: AnyTx = stripEmpty({
      TransactionType: "Batch",
      Account: from,
      Flags: TF_BATCH_ALL_OR_NOTHING,
      RawTransactions,
      NetworkID: ctx.networkId,
      Sequence: baseSeq,
      Fee: pickFee(f, minFee, ctx.maxFeeDrops ?? 50_000),
      LastLedgerSequence: led.index + 25,
      SigningPubKey: signer.publicKey,
    });

    const t0 = Date.now();
    const payload = encodeForSigning(outer as never, ctx.definitions);
    outer.TxnSignature = await ctx.sign(payload, signer);
    const blob = encode(outer as never, ctx.definitions);
    const signMs = Date.now() - t0;
    const blobBytes = blob.length / 2;
    let hash = hashSignedBlob(blob);

    const at = Date.now();
    const sub = await ctx.rpc({ command: "submit", tx_blob: blob });
    const submittedAt = Date.now();
    const submitMs = submittedAt - at;
    const submitResult = String(sub?.engine_result || "");
    const submitMessage = String(sub?.engine_result_message || "");
    const serverHash = String(sub?.tx_json?.hash || "");
    if (serverHash) hash = serverHash.toUpperCase();

    if (/temINVALID_INNER_BATCH|temMALFORMED|temINVALID/i.test(submitResult)) {
      ctx.seqs.delete(from);
      const all = [];
      for (const x of items) {
        const r = await runTxStep(x.step, x.built, ctx);
        all.push({ ...r, batched: false });
      }
      return all;
    }

    if (/^te[fl]/i.test(submitResult) && submitResult !== "tesSUCCESS") {
      // Hard reject of outer — fall back
      ctx.seqs.delete(from);
      const all = [];
      for (const x of items) {
        const r = await runTxStep(x.step, x.built, ctx);
        all.push({ ...r, batched: false });
      }
      return all;
    }

    // Outer Seq N + N inners (N+1…N+n) → next Sequence is N+1+n.
    ctx.seqs.set(from, baseSeq + 1 + items.length);

    const lls = Number(outer.LastLedgerSequence);
    const deadline = Date.now() + (ctx.validateTimeoutMs ?? 90_000);
    let validated = false;
    let outerMetaResult = "";
    let firstPoll = true;
    while (Date.now() < deadline) {
      if (!firstPoll) await sleep(ctx.pollMs ?? 750);
      firstPoll = false;
      try {
        const got = await ctx.rpc({ command: "tx", transaction: hash });
        if (got?.validated) {
          validated = true;
          outerMetaResult = String(got.meta?.TransactionResult || got.metaData?.TransactionResult || "");
          break;
        }
      } catch {
        /* poll */
      }
      const v = await ctx.net.validated().catch(() => null);
      if (v && v.index > lls + 1) break;
    }

    if (!validated || outerMetaResult !== "tesSUCCESS") {
      ctx.seqs.delete(from);
      for (let i = 0; i < records.length; i++) {
        const rec = records[i]!;
        rec.submitResult = submitResult;
        rec.submitMessage = submitMessage;
        rec.hash = hash;
        rec.signMs = signMs;
        rec.blobBytes = blobBytes;
        rec.submitMs = submitMs;
        rec.finalResult = outerMetaResult || submitResult || "tecFAILED_BATCH";
        rec.error = `Batch outer did not validate (${rec.finalResult}).`;
        rec.note = "batch-outer";
        rec.doneAt = Date.now();
      }
      return records.map((record) => ({ record, raw: null as AnyTx | null, batched: true }));
    }

    // Confirm inners via ParentBatchID (outer tesSUCCESS alone is not enough).
    let inners = await fetchInnerResults(ctx, from, hash, items.length);
    if (inners.length < items.length) {
      await sleep(1500);
      inners = await fetchInnerResults(ctx, from, hash, items.length);
    }

    if (inners.length < items.length) {
      // Nothing applied (classic fee-only outer) — fall back to singles.
      ctx.seqs.delete(from);
      const all = [];
      for (const x of items) {
        const r = await runTxStep(x.step, x.built, ctx);
        all.push({ ...r, batched: false });
      }
      return all;
    }

    // account_tx is newest-first — reverse to creation order (matches inner Sequences).
    const ordered = [...inners].reverse();
    const validateMs = Date.now() - submittedAt;
    const out: Array<{ record: BarrageRecord; raw: AnyTx | null; batched: boolean }> = [];
    for (let i = 0; i < items.length; i++) {
      const rec = records[i]!;
      const chosen = ordered[i];
      rec.submitResult = "tesSUCCESS";
      rec.submitMessage = submitMessage;
      rec.hash = chosen?.hash || hash;
      rec.signMs = signMs;
      rec.blobBytes = Math.round(blobBytes / items.length);
      rec.sigBytes = 0;
      rec.submitMs = submitMs;
      rec.validateMs = validateMs;
      rec.validated = true;
      rec.finalResult = chosen?.result || "tesSUCCESS";
      rec.sequence = baseSeq + 1 + i;
      rec.feeDrops = String(outer.Fee);
      rec.note = `batch ${i + 1}/${items.length} · outer ${hash.slice(0, 8)}…`;
      if (rec.finalResult !== "tesSUCCESS") {
        rec.error = rec.finalResult;
      }
      rec.doneAt = Date.now();

      let raw: AnyTx | null = null;
      if (chosen?.hash) {
        try {
          const got = await ctx.rpc({ command: "tx", transaction: chosen.hash });
          if (got) raw = got as AnyTx;
        } catch {
          /* optional for afterStep / alpha runs */
        }
      }
      out.push({ record: rec, raw, batched: true });
    }
    return out;
  } catch (e) {
    ctx.seqs.delete(from);
    const msg = (e as Error)?.message || String(e);
    if (/temINVALID_INNER_BATCH|Invalid inner batch/i.test(msg)) {
      const all = [];
      for (const x of items) {
        const r = await runTxStep(x.step, x.built, ctx);
        all.push({ ...r, batched: false });
      }
      return all;
    }
    for (const rec of records) {
      rec.error = msg.slice(0, 300);
      rec.doneAt = Date.now();
    }
    return records.map((record) => ({ record, raw: null, batched: true }));
  }
}
