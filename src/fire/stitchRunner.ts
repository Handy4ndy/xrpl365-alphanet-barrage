/**
 * One-lane core pathway runner (founder stitch). Takes an existing O/H/T trio;
 * no wallet generation, no portal faucet.
 */
import type { XrplDefinitions } from "ripple-binary-codec";
import type { BarrageKeyType } from "../wallets/types";
import { BATCH_MAX_INNERS, batchGate } from "./batchAllowed";
import { runBatchOrFallback, type BatchItem } from "./batchSubmit";
import { afterStep, buildStep, retryableAfterWait, retryableEscrowCreateStale, type Artifacts, type BuildCtx } from "./builders";
import { fetchTxRaw, txSequence, type ResumeDoneMap } from "./resume";
import {
  NetCache,
  blankRecord,
  isRecordOk,
  runRpcStep,
  runTxStep,
  type BarrageRecord,
  type BarrageRpc,
  type EngineCtx,
} from "./engine";
import type { FireRole, FireWallet, PayloadSigner } from "./sign";
import { coreAreaLabel } from "./areas";
import { BARRAGE_STEPS, type BarrageStep } from "./steps";

const XRP = 1_000_000;
const FIRE_ROLES: FireRole[] = ["O", "H", "T"];

/** Spendable floor per role before a lap (drops). */
export const LAP_NEEDS: Record<FireRole, number> = { O: 12 * XRP, H: 4 * XRP, T: 2 * XRP };
/** Top-up amounts sent from the Owner (drops). */
export const TOPUP_SEND: Record<FireRole, number> = { O: 0, H: 10 * XRP, T: 5 * XRP };
/** Owner must hold this before the first lap funds Holder and Issuer (25 + 10 + lap). */
export const FIRST_LAP_OWNER = 40 * XRP;

const RESERVE_CODES = new Set([
  "tecINSUFFICIENT_RESERVE",
  "tecUNFUNDED",
  "tecUNFUNDED_PAYMENT",
  "tecUNFUNDED_OFFER",
  "tecINSUF_RESERVE_LINE",
  "tecINSUF_RESERVE_OFFER",
  "tecNO_DST_INSUF_XRP",
  "terINSUF_FEE_B",
  "tecINSUFFICIENT_FUNDS",
]);

export function isReserveCode(code: string): boolean {
  return RESERVE_CODES.has(code);
}

export function spendable(balanceDrops: number, ownerCount: number, reserve: { base: number; inc: number }): number {
  return balanceDrops - (reserve.base + reserve.inc * ownerCount);
}

export type TopUpPlan =
  | { kind: "ok" }
  | { kind: "send"; to: FireRole; drops: number }
  | { kind: "starved"; why: string };

/**
 * Reserve-aware top-up for one lane. Holder and Issuer refill from Owner.
 * No faucet — cast is pre-funded from Bank.
 */
export function planTopUp(spend: Record<FireRole, number | null>, firstLap: boolean): TopUpPlan {
  const oNeed = firstLap && (spend.H === null || spend.T === null) ? FIRST_LAP_OWNER : LAP_NEEDS.O;
  const o = spend.O;
  if (o === null || o < oNeed) {
    return { kind: "starved", why: "Owner spendable is too low. Fund the cast from Wallets first." };
  }
  for (const r of ["H", "T"] as FireRole[]) {
    const v = spend[r];
    if (v === null) continue;
    if (v < LAP_NEEDS[r]) {
      if (o - TOPUP_SEND[r] >= LAP_NEEDS.O) return { kind: "send", to: r, drops: TOPUP_SEND[r] };
      return { kind: "starved", why: "Owner cannot refill the lane. Fund the cast from Wallets first." };
    }
  }
  return { kind: "ok" };
}

/** Steps for one lap, in order, after amendment and timed filters. */
export function lapPlan(
  firstLap: boolean,
  includeTimed: boolean,
  enabled: Set<string> | null | undefined,
  networkLabel = "AlphaNet",
): { step: BarrageStep; skip?: string }[] {
  const timedOnly = new Set(["esc-4", "adv-te-5", "adv-te-6", "adv-ln-3", "adv-ln-4", "adv-ln-5", "adv-ln-6"]);
  return BARRAGE_STEPS.filter((s) => firstLap || !s.firstLapOnly).map((step) => {
    if (step.amendment && enabled && !enabled.has(step.amendment)) {
      return { step, skip: `${step.amendment} is not enabled on ${networkLabel}.` };
    }
    if (!includeTimed && timedOnly.has(step.id)) return { step, skip: "Timed steps are off for this run." };
    return { step };
  });
}

export type LaneState = "queued" | "setup" | "running" | "waiting" | "done" | "starved" | "aborted" | "failed";

export type StitchDeps = {
  rpc: BarrageRpc;
  definitions: XrplDefinitions;
  networkId: number;
  sign: PayloadSigner;
  onRecord: (r: BarrageRecord) => void;
  onProgress?: (e: {
    state: LaneState;
    lap: number;
    stepId?: string;
    text?: string;
    waitEndsAtMs?: number;
    pathIndex?: number;
    pathTotal?: number;
    pathLabel?: string;
  }) => void;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  nowUnix?: () => number;
  enabled?: Set<string> | null;
  reserve?: { base: number; inc: number };
  pollMs?: number;
  networkLabel?: string;
  includeTimed?: boolean;
  has?: (amendment: string) => boolean;
  /** Publish UOV PQKeySet before this wallet's first submit. */
  beforeStep?: (w: FireWallet, ctx: EngineCtx) => Promise<void>;
  onNoPqKey?: (w: FireWallet, ctx: EngineCtx) => Promise<boolean>;
  /**
   * Continue: stepIds already on the Reel for this lane+lap.
   * Those steps are not re-submitted (and do not append duplicate Reel rows).
   */
  resumeDone?: ResumeDoneMap;
  /** Continue after Alpha started: skip the whole core pathway. */
  skipCore?: boolean;
};

class Aborted extends Error {
  constructor() {
    super("Aborted");
    this.name = "Aborted";
  }
}

export type StitchSummary = {
  keyType: BarrageKeyType;
  state: LaneState;
  laps: number;
};

/** Run one core pathway lap (or more if caller loops). */
export async function runStitchLane(
  runId: string,
  keyType: BarrageKeyType,
  wallets: Record<FireRole, FireWallet>,
  lap: number,
  deps: StitchDeps,
  net?: NetCache,
): Promise<StitchSummary> {
  const sleep = deps.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const nowUnix = deps.nowUnix || (() => Date.now() / 1000);
  const reserve = deps.reserve || { base: 1 * XRP, inc: 200_000 };
  const cache = net || new NetCache(deps.rpc);
  const laneId = wallets.O.laneId;
  const summary: StitchSummary = { keyType, state: "setup", laps: 0 };
  const seqs = new Map<string, number>();

  const ev = (
    state: LaneState,
    stepId?: string,
    text?: string,
    waitEndsAtMs?: number,
    path?: { pathIndex?: number; pathTotal?: number; pathLabel?: string },
  ) => {
    summary.state = state;
    deps.onProgress?.({ state, lap, stepId, text, waitEndsAtMs, ...path });
  };
  const checkAbort = () => {
    if (deps.signal?.aborted) throw new Aborted();
  };
  const sleepAbortable = async (ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      checkAbort();
      await sleep(Math.min(500, end - Date.now()));
    }
  };

  const eng: EngineCtx = {
    rpc: deps.rpc,
    definitions: deps.definitions,
    networkId: deps.networkId,
    sign: deps.sign,
    runId,
    laneId,
    keyType,
    lap,
    wallets,
    seqs,
    net: cache,
    pollMs: deps.pollMs,
    sleep,
    networkLabel: deps.networkLabel,
  };
  if (deps.onNoPqKey) {
    const heal = deps.onNoPqKey;
    eng.onNoPqKey = (w) => heal(w, eng);
  }

  const balances = async (): Promise<Record<FireRole, number | null>> => {
    const out: Record<FireRole, number | null> = { O: null, H: null, T: null };
    for (const r of FIRE_ROLES) {
      try {
        const info = await deps.rpc({ command: "account_info", account: wallets[r].address, ledger_index: "validated" });
        const bal = Number(info?.account_data?.Balance);
        const oc = Number(info?.account_data?.OwnerCount || 0);
        out[r] = Number.isFinite(bal) ? spendable(bal, oc, reserve) : null;
      } catch {
        out[r] = null;
      }
    }
    return out;
  };

  const topUp = async (firstLap: boolean): Promise<boolean> => {
    for (let round = 0; round < 4; round++) {
      checkAbort();
      const spend = await balances();
      const plan = planTopUp(spend, firstLap);
      if (plan.kind === "ok") return true;
      if (plan.kind === "starved") {
        ev("starved", undefined, plan.why);
        return false;
      }
      ev("setup", `topup-${plan.to}`, `Refilling ${plan.to} from Owner`);
      const step: BarrageStep = {
        id: `topup-${plan.to.toLowerCase()}`,
        source: "auto top-up",
        block: "setup",
        kind: "tx",
        txType: "Payment",
        title: "Top-up",
        role: "O",
      };
      const { record } = await runTxStep(
        step,
        { tx: { TransactionType: "Payment", Destination: wallets[plan.to].address, Amount: String(plan.drops) } },
        eng,
      );
      record.note = `Auto top-up ${plan.drops / XRP} XRP to ${plan.to}`;
      record.outcome = isRecordOk(record) ? "ok" : "unexpected";
      deps.onRecord(record);
      if (record.finalResult !== "tesSUCCESS") return false;
    }
    return true;
  };

  /** Clear DepositAuth left by adv-id-4 so a later lap can receive payments. */
  const clearDepositAuth = async (): Promise<void> => {
    try {
      const info = await deps.rpc({ command: "account_info", account: wallets.O.address, ledger_index: "validated" });
      const flags = Number(info?.account_data?.Flags || 0) >>> 0;
      const lsfDepositAuth = 0x01000000;
      if (!(flags & lsfDepositAuth)) return;
      const step: BarrageStep = {
        id: "tidy-deposit-auth",
        source: "tidy",
        block: "setup",
        kind: "tx",
        txType: "AccountSet",
        title: "Clear DepositAuth",
        role: "O",
      };
      const { record } = await runTxStep(step, { tx: { TransactionType: "AccountSet", ClearFlag: 9 } }, eng);
      record.outcome = isRecordOk(record) ? "ok" : "unexpected";
      deps.onRecord(record);
    } catch {
      /* best effort */
    }
  };

  const runTag = runId.replace(/[^A-Za-z0-9]/g, "").slice(-6);

  try {
    ev("setup", undefined, "Checking lane accounts");
    checkAbort();
    const spend0 = await balances();
    const firstLap = spend0.H === null || spend0.T === null;
    if (deps.skipCore) {
      ev("running", undefined, "Core already done (resuming Alpha)");
      summary.state = "done";
      summary.laps = 1;
      return summary;
    }

    if (!(await topUp(firstLap))) {
      ev("starved", undefined, "Lane stopped: not enough XRP.");
      return summary;
    }
    ev("running");
    const art: Artifacts = {};
    const bctx: BuildCtx = { lap, runTag, wallets, art, nowUnix, has: deps.has };
    const deferred: { step: BarrageStep; notBefore: number }[] = [];
    const resumeDone = deps.resumeDone;

    const runOne = async (step: BarrageStep): Promise<void> => {
      if (step.kind === "rpc") {
        const rec = await runRpcStep(step, eng);
        rec.title = step.title;
        rec.outcome = isRecordOk(rec) ? "ok" : "unexpected";
        deps.onRecord(rec);
        return;
      }
      const notes: string[] = [];
      for (let attempt = 0; attempt < 4; attempt++) {
        const built = buildStep(step.id, bctx);
        if ("skip" in built) {
          const r = blankRecord(eng, { ...step, kind: "tx" }, wallets[step.role as FireRole].address);
          r.skipped = true;
          r.note = built.skip;
          r.outcome = "skipped";
          deps.onRecord(r);
          return;
        }
        if (built.notBeforeUnix && nowUnix() < built.notBeforeUnix) {
          await waitUntil(built.notBeforeUnix, step.id);
        }
        const signer = wallets[step.role as FireRole];
        if (signer && deps.beforeStep) await deps.beforeStep(signer, eng);
        const { record, raw } = await runTxStep(step, built, eng);
        record.title = step.title;
        const code = record.finalResult || record.submitResult;
        const gated = Boolean(built.notBeforeUnix);
        if (attempt < 3 && ((gated && retryableAfterWait(code)) || retryableEscrowCreateStale(step.txType, code || ""))) {
          notes.push(`${code} ${record.hash.slice(0, 8)}`);
          await sleepAbortable(retryableEscrowCreateStale(step.txType, code || "") ? 1500 : 8000);
          continue;
        }
        if (isReserveCode(code) && attempt === 0) {
          notes.push(`${code} ${record.hash.slice(0, 8)}, topped up`);
          if (await topUp(false)) continue;
        }
        record.retries = Math.max(record.retries, attempt);
        if (notes.length) record.note = [record.note, `Earlier: ${notes.join(". ")}`].filter(Boolean).join(" ");
        if (record.finalResult === "tesSUCCESS") afterStep(step.id, bctx, { sequence: record.sequence || 0, raw });
        if (record.skipped) record.outcome = "skipped";
        else if (isRecordOk(record)) record.outcome = "ok";
        else if (isReserveCode(code)) record.outcome = "starved";
        else record.outcome = "unexpected";
        deps.onRecord(record);
        return;
      }
    };

    const runReadyDeferred = async (): Promise<void> => {
      for (let i = 0; i < deferred.length; ) {
        checkAbort();
        if (nowUnix() >= deferred[i].notBefore) {
          const d = deferred.splice(i, 1)[0];
          ev("running", d.step.id, undefined, undefined, pathOf(d.step));
          await runOne(d.step);
        } else i++;
      }
    };

    const waitUntil = async (unix: number, stepId: string): Promise<void> => {
      const endsAt = Math.round(unix * 1000);
      ev("waiting", stepId, undefined, endsAt);
      while (nowUnix() < unix) {
        checkAbort();
        await runReadyDeferred();
        await sleepAbortable(Math.min(1000, Math.max(100, (unix - nowUnix()) * 1000)));
      }
      ev("running", stepId);
    };

    const plan = lapPlan(firstLap, deps.includeTimed !== false, deps.enabled, deps.networkLabel);
    const pathOf = (step: BarrageStep) => {
      const same = plan.filter((p) => p.step.block === step.block);
      const pathIndex = same.findIndex((p) => p.step.id === step.id) + 1;
      return {
        pathIndex,
        pathTotal: same.length,
        pathLabel: coreAreaLabel(step.block),
      };
    };
    for (let pi = 0; pi < plan.length; pi++) {
      const { step, skip } = plan[pi]!;
      checkAbort();
      await runReadyDeferred();
      if (resumeDone?.has(step.id)) {
        const prior = resumeDone.get(step.id)!;
        ev("running", step.id, undefined, undefined, pathOf(step));
        // Rebuild ephemeral art (escrow windows, etc.) then hydrate IDs from the prior hash.
        const built = buildStep(step.id, bctx);
        if (prior.hash && !("skip" in built)) {
          const raw = await fetchTxRaw(deps.rpc, prior.hash);
          if (raw) afterStep(step.id, bctx, { sequence: txSequence(raw), raw });
        }
        continue;
      }
      if (skip) {
        const r = blankRecord(eng, { ...step, kind: step.kind === "rpc" ? "rpc" : "tx" }, wallets[step.role as FireRole].address);
        r.skipped = true;
        r.note = skip;
        r.outcome = "skipped";
        r.title = step.title;
        deps.onRecord(r);
        continue;
      }
      if (step.firstLapOnly) {
        const target = step.id === "xp-4" ? "H" : "T";
        const spendNow = await balances();
        if (spendNow[target] !== null) {
          const r = blankRecord(eng, { ...step, kind: "tx" }, wallets[step.role as FireRole].address);
          r.skipped = true;
          r.note = `${target === "H" ? "Holder" : "Issuer"} is already funded (reused lane).`;
          r.outcome = "skipped";
          r.title = step.title;
          deps.onRecord(r);
          continue;
        }
      }
      ev("running", step.id, undefined, undefined, pathOf(step));
      if (step.deferred) {
        const built = buildStep(step.id, bctx);
        if ("skip" in built) {
          await runOne(step);
          continue;
        }
        deferred.push({ step, notBefore: built.notBeforeUnix || 0 });
        continue;
      }
      if (step.kind === "rpc") {
        await runOne(step);
        continue;
      }

      // Batch consecutive same-signer allowlisted core txs (e.g. dex OfferCreates, xp-4+fund-t).
      const headBuilt = buildStep(step.id, bctx);
      if ("skip" in headBuilt) {
        await runOne(step);
        continue;
      }
      if (headBuilt.notBeforeUnix) {
        await runOne(step);
        continue;
      }
      const headGate = batchGate(step.txType, headBuilt.tx as Record<string, unknown>, {
        waitSec: 0,
        expected: "tesSUCCESS",
        cosignBy: headBuilt.cosign,
        fromAccount: headBuilt.fromAccount,
      });
      const batchItems: BatchItem[] = [];
      if (headGate === "ok") {
        batchItems.push({ step, built: headBuilt });
        for (let j = pi + 1; j < plan.length && batchItems.length < BATCH_MAX_INNERS; j++) {
          const next = plan[j]!;
          if (next.skip || next.step.kind === "rpc" || next.step.deferred) break;
          if (next.step.role !== step.role) break;
          if (next.step.firstLapOnly) {
            const target = next.step.id === "xp-4" ? "H" : "T";
            const spendNow = await balances();
            if (spendNow[target] !== null) break;
          }
          const nb = buildStep(next.step.id, bctx);
          if ("skip" in nb || nb.notBeforeUnix) break;
          const g = batchGate(next.step.txType, nb.tx as Record<string, unknown>, {
            waitSec: 0,
            expected: "tesSUCCESS",
            cosignBy: nb.cosign,
            fromAccount: nb.fromAccount,
          });
          if (g !== "ok") break;
          batchItems.push({ step: next.step, built: nb });
        }
      }

      if (batchItems.length >= 2) {
        const signer = wallets[step.role as FireRole];
        if (signer && deps.beforeStep) await deps.beforeStep(signer, eng);
        const results = await runBatchOrFallback(batchItems, eng);
        for (let i = 0; i < results.length; i++) {
          const { record, raw } = results[i]!;
          const st = batchItems[i]!.step;
          record.title = st.title;
          if (record.finalResult === "tesSUCCESS") afterStep(st.id, bctx, { sequence: record.sequence || 0, raw });
          if (record.skipped) record.outcome = "skipped";
          else if (isRecordOk(record)) record.outcome = "ok";
          else if (isReserveCode(record.finalResult || record.submitResult || "")) record.outcome = "starved";
          else record.outcome = "unexpected";
          deps.onRecord(record);
        }
        pi += batchItems.length - 1;
        continue;
      }

      await runOne(step);
    }
    while (deferred.length) {
      const next = Math.min(...deferred.map((d) => d.notBefore));
      if (nowUnix() < next) await waitUntil(next, deferred.find((d) => d.notBefore === next)!.step.id);
      await runReadyDeferred();
    }
    await clearDepositAuth();
    summary.laps = lap;
    ev("done");
  } catch (e) {
    if (e instanceof Aborted) {
      ev("aborted", undefined, "Aborted");
    } else {
      ev("failed", undefined, (e as Error)?.message || String(e));
    }
  }
  return summary;
}
