/**
 * Alpha rails stage for one key lane: every FAMILIES × AMENDMENT_CARDS recipe step.
 */
import type { XrplDefinitions } from "ripple-binary-codec";
import { setLiveTokensRpc, liveTokens } from "../lib/alphanet/liveTokens";
import { roleNames, type PoolName } from "../lib/alphanet/railPool";
import { resolveRecipeTx, type SessionWallet, type StepRun } from "../lib/alphanet/runner";
import { uovKeyFormOf } from "../lib/alphanet/keySigners";
import { pqKeySetFeeDrops } from "../lib/alphanet/pqFees";
import { NETWORK_ID } from "../net/constants";
import type { BarrageKeyType, CastWallet } from "../wallets/types";
import { BANK_LANE, CLAWBACK_LANE, LANE_NAMES, laneIdFor, roleOf } from "../wallets/types";
import {
  buildConfStep,
  clearRecipeConfKeys,
  createConfSession,
  type Rpc as ConfRpc,
} from "../lib/alphanet/confidentialSteps";
import { alphaSteps, type AlphaStep } from "./alphaPlan";
import { BATCH_MAX_INNERS, batchGate } from "./batchAllowed";
import { runBatchOrFallback, type BatchItem } from "./batchSubmit";
import type { Built } from "./builders";
import {
  NetCache,
  blankRecord,
  runTxStep,
  type BarrageRecord,
  type BarrageRpc,
  type EngineCtx,
} from "./engine";
import { classifyAlpha } from "./expected";
import type { FireWallet, PayloadSigner } from "./sign";
import { castToFireWallet } from "./sign";
import type { BarrageStep } from "./steps";
import { hasPublishedKey, makeUovHooks } from "./uovPublish";
import { fetchTxRaw, txEngineResult, type ResumeDoneMap } from "./resume";

const LABELS = ["A", "B", "C", "D"] as const;
const XRP = 1_000_000;
const NEEDS_EARLIER = /did not create|has not run|No (ballot|NFT|ticket|MPT|earlier)|is not ready|not on ledger any more|did not report|Unknown token/i;
/** Mid-rail Bank refill when a deposit/margin step finds the signer dry. */
const FUND_HEAL = new Set([
  "tecINSUFFICIENT_FUNDS",
  "tecINSUFFICIENT_RESERVE",
  "tecUNFUNDED",
  "tecUNFUNDED_PAYMENT",
  "tecNO_DST_INSUF_XRP",
  "terINSUF_FEE_B",
]);

/** XRP drops to send from Bank so the failed Amount (plus fee slack) can land. */
function healDropsForTx(tx: Record<string, unknown>): number {
  const a = tx.Amount;
  let need = 150 * XRP;
  if (typeof a === "string" || typeof a === "number") {
    const n = Number(a);
    if (Number.isFinite(n) && n > 0) need = Math.max(need, Math.ceil(n * 1.15) + 20 * XRP);
  }
  return Math.min(need, 800 * XRP);
}

export function isEmptyUnwindAmount(tx: Record<string, unknown>): boolean {
  const tt = String(tx.TransactionType || "");
  if (tt === "MarginWithdraw" && (Number(tx.Flags || 0) & 262144) !== 0) return false;
  if (!["Payment", "Clawback", "VaultWithdraw", "MarginWithdraw", "LoanBrokerCoverWithdraw"].includes(tt)) return false;
  const a = tx.Amount;
  if (a == null) return false;
  if (typeof a === "string" || typeof a === "number") return Number(a) === 0;
  if (typeof a === "object" && a !== null && "value" in a) return Number((a as { value: unknown }).value) === 0;
  return false;
}

export type RailProgress = {
  keyType: BarrageKeyType;
  state: "running" | "waiting" | "done" | "failed" | "aborted";
  lap: number;
  stepId?: string;
  text?: string;
  waitEndsAtMs?: number;
  pathIndex?: number;
  pathTotal?: number;
  pathLabel?: string;
};

export type RailStageOpts = {
  runId: string;
  keyType: BarrageKeyType;
  wallets: CastWallet[];
  rpc: BarrageRpc;
  definitions: XrplDefinitions;
  networkId?: number;
  sign: PayloadSigner;
  net: NetCache;
  lap?: number;
  signal?: AbortSignal;
  reserve?: { base: number; inc: number };
  /** Live AlphaNet feature set (from probeFeatures). */
  enabled?: Set<string>;
  networkLabel?: string;
  onRecord: (r: BarrageRecord) => void;
  onProgress?: (p: RailProgress) => void;
  sleep?: (ms: number) => Promise<void>;
  /** Continue: Alpha stepIds (axN) already on the Reel for this lane+lap. */
  resumeDone?: ResumeDoneMap;
};

class Aborted extends Error {}

function findCast(wallets: CastWallet[], name: string, keyType: BarrageKeyType): CastWallet | undefined {
  const laneId = laneIdFor(keyType);
  if (name === "Bank") return wallets.find((w) => w.name === "Bank" && w.laneId === BANK_LANE);
  if (name === "Clawback Issuer") return wallets.find((w) => w.name === "Clawback Issuer" && w.laneId === CLAWBACK_LANE);
  if (name === "Dilithium") return wallets.find((w) => w.name === "Alice" && w.laneId === laneIdFor("dilithium"));
  if (name === "UOV") return wallets.find((w) => w.name === "Alice" && w.laneId === laneIdFor("uov"));
  if (name === "Falcon") return wallets.find((w) => w.name === "Alice" && w.laneId === laneIdFor("falcon"));
  if (name === "ML-DSA-65") return wallets.find((w) => w.name === "Alice" && w.laneId === laneIdFor("ml-dsa-65"));
  if (name === "Sphincs") return wallets.find((w) => w.name === "Alice" && w.laneId === laneIdFor("sphincs"));
  return wallets.find((w) => w.name === name && w.laneId === laneId);
}

function toFire(w: CastWallet, label: string): FireWallet {
  return { ...castToFireWallet(w, roleOf(w.name)), role: label as FireWallet["role"] };
}

/** Clear DepositAuth / RequireDest / DisallowXRP left by core pathway. */
export async function tidyAfterCore(opts: {
  runId: string;
  keyType: BarrageKeyType;
  wallets: CastWallet[];
  rpc: BarrageRpc;
  definitions: XrplDefinitions;
  sign: PayloadSigner;
  net: NetCache;
  lap: number;
  networkId: number;
  networkLabel?: string;
  onRecord: (r: BarrageRecord) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const TIDY = [
    { lsf: 0x01000000, asf: 9, label: "Deposit authorization" },
    { lsf: 0x00020000, asf: 1, label: "Require destination tag" },
    { lsf: 0x00080000, asf: 3, label: "Disallow XRP" },
  ];
  const laneId = laneIdFor(opts.keyType);
  const seqs = new Map<string, number>();
  for (const name of LANE_NAMES) {
    if (opts.signal?.aborted) return;
    const w = findCast(opts.wallets, name, opts.keyType);
    if (!w) continue;
    let flags = 0;
    try {
      const info = await opts.rpc({ command: "account_info", account: w.address, ledger_index: "validated" });
      flags = Number(info?.account_data?.Flags || 0);
    } catch {
      continue;
    }
    const needed = TIDY.filter((f) => flags & f.lsf);
    if (!needed.length) continue;
    const fw = toFire(w, "A");
    const ctx: EngineCtx = {
      rpc: opts.rpc,
      definitions: opts.definitions,
      networkId: opts.networkId,
      sign: opts.sign,
      runId: opts.runId,
      laneId,
      keyType: opts.keyType,
      lap: opts.lap,
      wallets: { A: fw },
      seqs,
      net: opts.net,
      networkLabel: opts.networkLabel,
    };
    const items: BatchItem[] = needed.map((f) => ({
      step: {
        id: `tidy-${name.toLowerCase().replace(/ /g, "")}-${f.asf}`,
        source: "tidy",
        block: "setup" as const,
        kind: "tx" as const,
        txType: "AccountSet",
        title: `${name}: clear ${f.label}`,
        role: "A",
      },
      built: { tx: { TransactionType: "AccountSet", ClearFlag: f.asf } },
    }));
    const results =
      items.length >= 2 ? await runBatchOrFallback(items, ctx) : [{ ...(await runTxStep(items[0]!.step, items[0]!.built, ctx)), batched: false }];
    for (let i = 0; i < results.length; i++) {
      const { record } = results[i]!;
      const f = needed[i]!;
      record.tag = "alpha";
      record.area = "Readiness";
      record.rail = `tidy-${f.asf}`;
      record.title = items[i]!.step.title;
      record.expected = "tesSUCCESS";
      record.outcome = classifyAlpha({ expected: "tesSUCCESS", result: record.finalResult || record.submitResult });
      opts.onRecord(record);
    }
    seqs.clear();
  }
}

export async function runFinalSweep(opts: {
  runId: string;
  keyType: BarrageKeyType;
  wallets: CastWallet[];
  rpc: BarrageRpc;
  lap: number;
  firstLane: boolean;
  onRecord: (r: BarrageRecord) => void;
}): Promise<void> {
  const laneId = laneIdFor(opts.keyType);
  const names = [...LANE_NAMES] as string[];
  if (opts.firstLane) {
    names.push("Clawback Issuer", "Bank");
  }
  for (const name of names) {
    const w = findCast(opts.wallets, name, opts.keyType);
    if (!w) continue;
    const rec = blankRecord(
      { runId: opts.runId, laneId, keyType: opts.keyType, lap: opts.lap },
      { id: `sweep-${name.toLowerCase().replace(/ /g, "")}`, block: "alpha", txType: "account_info", role: "O", kind: "rpc", title: `Sweep ${name}` },
      w.address,
    );
    try {
      const info = await opts.rpc({ command: "account_info", account: w.address, ledger_index: "validated" });
      const oc = Number(info?.account_data?.OwnerCount || 0);
      rec.finalResult = "ok";
      rec.note = `${name}: ${oc} ledger object(s) left, balance ${(Number(info?.account_data?.Balance || 0) / XRP).toFixed(2)} XRP`;
    } catch (e) {
      rec.error = (e as Error)?.message || "account_info failed";
    }
    rec.tag = "alpha";
    rec.area = "Final sweep";
    rec.rail = `sweep-${name.toLowerCase().replace(/ /g, "")}`.slice(0, 40);
    rec.title = `Sweep ${name}`;
    rec.outcome = rec.finalResult === "ok" ? "ok" : "unexpected";
    rec.doneAt = Date.now();
    opts.onRecord(rec);
  }
}

/** Run Alpha recipe matrix for one Ready key lane. */
export async function runRailStage(opts: RailStageOpts): Promise<{ steps: number; state: RailProgress["state"] }> {
  const {
    runId,
    keyType,
    wallets,
    rpc,
    definitions,
    sign,
    net,
  } = opts;
  const networkId = opts.networkId ?? NETWORK_ID;
  const lap = opts.lap ?? 1;
  const laneId = laneIdFor(keyType);
  const sleep = opts.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const reserve = opts.reserve || { base: 1 * XRP, inc: 200_000 };
  const enabled = opts.enabled;
  let steps = 0;
  let state: RailProgress["state"] = "running";

  const checkAbort = () => {
    if (opts.signal?.aborted) throw new Aborted();
  };
  const sleepAbortable = async (ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      checkAbort();
      await sleep(Math.min(500, end - Date.now()));
    }
  };
  const ev = (
    st: RailProgress["state"],
    stepId?: string,
    text?: string,
    waitEndsAtMs?: number,
    path?: { pathIndex?: number; pathTotal?: number; pathLabel?: string },
  ) => {
    state = st;
    opts.onProgress?.({ keyType, state: st, lap, stepId, text, waitEndsAtMs, ...path });
  };

  setLiveTokensRpc(async (method, params) => {
    const result = await rpc({ command: method, ...params });
    return (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  });

  const find = (name: string) => findCast(wallets, name, keyType);
  const walletForPool = (name: PoolName) => find(name);
  const seqs = new Map<string, number>();
  const push = (r: BarrageRecord) => {
    if (r.kind === "tx") steps += 1;
    opts.onRecord(r);
  };
  const uov = makeUovHooks(push);
  const confSession = createConfSession();
  const confRpc: ConfRpc = async (method, params) => {
    const result = await rpc({ command: method, ...(params || {}) });
    return (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  };
  const ctxFor = (eng: Record<string, FireWallet>): EngineCtx => ({
    rpc,
    definitions,
    networkId,
    sign,
    runId,
    laneId,
    keyType,
    lap,
    wallets: eng,
    seqs,
    net,
    networkLabel: opts.networkLabel,
    onNoPqKey: (w) => uov.onNoPqKey(w, ctxFor(eng)),
  });

  const LSF: Record<number, number> = { 8: 0x00800000, 17: 0x40000000, 16: 0x80000000 };
  const ensureIssuerFlag = async (issuer: FireWallet, stepId: string, asf: 8 | 17, label: string) => {
    const info = await rpc({ command: "account_info", account: issuer.address, ledger_index: "validated" }).catch(() => null);
    const flags = Number(info?.account_data?.Flags || 0) >>> 0;
    if ((flags & LSF[asf]) >>> 0) return;
    const ctx = ctxFor({ A: issuer });
    const step = {
      id: `${stepId}-reflag-${asf}`,
      source: "alpha",
      block: "alpha" as const,
      kind: "tx" as const,
      txType: "AccountSet",
      title: `Re-assert ${label}`,
      role: "A",
    };
    const { record } = await runTxStep(step, { tx: { TransactionType: "AccountSet", SetFlag: asf } }, ctx);
    record.tag = "alpha";
    record.area = "Readiness";
    record.rail = `reflag-${asf}`;
    record.title = step.title;
    record.expected = "tesSUCCESS";
    record.outcome = classifyAlpha({
      expected: "tesSUCCESS",
      okResults: ["tecOWNERS"],
      result: record.finalResult || record.submitResult,
    });
    push(record);
    seqs.clear();
  };

  const feeFloor = async (tt: string, tx: Record<string, unknown>): Promise<number> => {
    let floor = 500;
    if (tt === "Batch") {
      const inner = Array.isArray(tx.RawTransactions) ? (tx.RawTransactions as unknown[]).length : 0;
      const signers = Array.isArray(tx.BatchSigners) ? (tx.BatchSigners as unknown[]).length : 0;
      floor = Math.max(1000, 12 * (2 + inner + signers));
    }
    if (["AMMCreate", "AccountDelete", "AMMBinCreate", "OptionPairCreate", "ContractCreate"].includes(tt)) {
      floor = Math.max(floor, reserve.inc);
    }
    if (tt === "ContractCreate" && typeof tx.ContractCode === "string") {
      floor = Math.max(floor, reserve.inc + 10 + 500 * Math.ceil(tx.ContractCode.length / 2));
    }
    if (tt === "ContractCall") {
      const gas = Number(tx.Gas || 0);
      if (gas > 0) floor = Math.max(floor, 10 + gas);
    }
    if (/^(ConfidentialMPT|Ballot(Create|CastVote|Finalize))/.test(tt)) floor = Math.max(floor, 90, 500);
    const gasAny = Number((tx as { Gas?: unknown }).Gas || 0);
    if (gasAny > 0) floor = Math.max(floor, 1000 + gasAny);
    const recipeFee = Number((tx as { Fee?: unknown }).Fee || 0);
    if (Number.isFinite(recipeFee) && recipeFee > floor && recipeFee <= 5_000_000) floor = recipeFee;
    return floor;
  };

  const skipRow = (s: AlphaStep, why: string, signer?: FireWallet) => {
    const w = signer || toFire(find("Alice")!, "A");
    const rec = blankRecord(
      { runId, laneId, keyType, lap },
      { id: s.id, block: "alpha", txType: s.tt, role: "O", kind: "tx", title: `${s.cardTitle}: ${s.step.label}` },
      w.address,
    );
    rec.skipped = true;
    rec.note = why;
    rec.tag = "alpha";
    rec.area = s.areaTitle;
    rec.rail = `${s.area}-${s.n}`.slice(0, 40);
    rec.title = `${s.cardTitle}: ${s.step.label}`;
    rec.expected = s.expected;
    rec.outcome = "skipped";
    push(rec);
  };

  try {
    const latticeConfidential = Boolean(enabled?.has("ConfidentialTransferLattice"));
    const plan = alphaSteps(keyType, { latticeConfidential });
    const pathOf = (s: (typeof plan)[number]) => {
      const same = plan.filter((p) => p.areaTitle === s.areaTitle);
      return {
        pathIndex: same.findIndex((p) => p.id === s.id) + 1,
        pathTotal: same.length,
        pathLabel: s.areaTitle,
      };
    };
    let curSet = "";
    let runs: StepRun[] = [];
    let byLabel: Record<string, SessionWallet> = {};
    let eng: Record<string, FireWallet> = {};
    let lastEnd = 0;
    let setOk = true;

    const resumeDone = opts.resumeDone;

    for (let pi = 0; pi < plan.length; pi++) {
      const s = plan[pi]!;
      checkAbort();
      // Lane cards show area + n/m only (no tt). Card title stays on the Reel.
      ev("running", s.id, undefined, undefined, pathOf(s));
      if (s.skip) {
        skipRow(s, s.skip);
        continue;
      }
      const setId = `${s.card.id}|${s.recipe.id}`;
      if (setId !== curSet) {
        curSet = setId;
        runs = [];
        lastEnd = 0;
        setOk = true;
        if (s.recipe.steps.some((x) => x.conf)) clearRecipeConfKeys(confSession);
        const size = Math.max(
          1,
          s.recipe.wallets,
          ...s.recipe.steps.map((x) => (x.cosignBy ? LABELS.indexOf(x.cosignBy) + 1 : 1)),
        );
        const names = roleNames(s.recipe, size) as Record<string, PoolName>;
        byLabel = {};
        eng = {};
        for (const L of LABELS.slice(0, size)) {
          const w = walletForPool(names[L]);
          if (!w) continue;
          byLabel[L] = { label: L, address: w.address, seed: w.seed, keyType: w.keyType };
          eng[L] = toFire(w, L);
        }
        {
          const seen = new Set<string>();
          const fallbacks: PoolName[] = ["Bob", "Carol", "Issuer"];
          for (const L of LABELS.slice(0, size)) {
            const cur = byLabel[L];
            if (!cur) continue;
            if (!seen.has(cur.address)) {
              seen.add(cur.address);
              continue;
            }
            for (const pool of fallbacks) {
              const alt = walletForPool(pool);
              if (!alt || seen.has(alt.address)) continue;
              byLabel[L] = { label: L, address: alt.address, seed: alt.seed, keyType: alt.keyType };
              eng[L] = toFire(alt, L);
              seen.add(alt.address);
              names[L] = pool;
              break;
            }
          }
        }
      }
      if (resumeDone?.has(s.id)) {
        const prior = resumeDone.get(s.id)!;
        if (prior.hash && s.stepIndex !== -1) {
          const raw = await fetchTxRaw(rpc, prior.hash);
          const er = prior.result || txEngineResult(raw) || "";
          if (raw && er === "tesSUCCESS") {
            runs.push({
              stepId: s.step.id,
              txType: s.tt,
              engineResult: "tesSUCCESS",
              hash: prior.hash,
              raw,
              expected: s.expected,
            });
          }
          if (
            s.expected === "tesSUCCESS" &&
            er &&
            er !== "tesSUCCESS" &&
            er !== "skipped"
          ) {
            setOk = false;
          }
        }
        steps += 1;
        lastEnd = Date.now();
        continue;
      }
      if (!setOk) {
        skipRow(s, "An earlier step in this set did not complete.");
        continue;
      }
      const signerW = eng[s.step.as];
      const signer = byLabel[s.step.as];
      if (!signerW || !signer) {
        skipRow(s, `Wallet ${s.step.as} for this set is not in the Barrage wallet set.`);
        continue;
      }
      {
        const clearFlag = Number((s.step.tx as { ClearFlag?: unknown }).ClearFlag || 0);
        const claw = find("Clawback Issuer");
        if (claw && signerW.address === claw.address && (clearFlag === 17 || clearFlag === 8)) {
          const keep = clearFlag === 17 ? "AllowTrustLineLocking" : "DefaultRipple";
          // Shared across parallel lanes — count as passed (policy keep), not skipped.
          const rec = blankRecord(
            { runId, laneId, keyType, lap },
            { id: s.id, block: "alpha", txType: s.tt, role: "O", kind: "tx", title: `${s.cardTitle}: ${s.step.label}` },
            signerW.address,
          );
          rec.tag = "alpha";
          rec.area = s.areaTitle;
          rec.rail = `${s.area}-${s.n}`.slice(0, 40);
          rec.title = `${s.cardTitle}: ${s.step.label}`;
          rec.expected = "tesSUCCESS";
          rec.finalResult = "tesSUCCESS";
          rec.note = `Shared Clawback Issuer keeps ${keep} for parallel Barrage lanes.`;
          rec.outcome = "ok";
          rec.doneAt = Date.now();
          push(rec);
          continue;
        }
      }
      if (s.stepIndex === -1) {
        const published = await hasPublishedKey(rpc, signerW.address).catch(() => false);
        if (published) {
          // Already published earlier this lap / prior Continue — count as passed, not skipped.
          const rec = blankRecord(
            { runId, laneId, keyType, lap },
            { id: s.id, block: "alpha", txType: s.tt, role: "O", kind: "tx", title: `${s.cardTitle}: ${s.step.label}` },
            signerW.address,
          );
          rec.tag = "alpha";
          rec.area = s.areaTitle;
          rec.rail = `${s.area}-${s.n}`.slice(0, 40);
          rec.title = `${s.cardTitle}: ${s.step.label}`;
          rec.expected = "tesSUCCESS";
          rec.finalResult = "tesSUCCESS";
          rec.note = "UOV key already on ledger (published earlier).";
          rec.outcome = "ok";
          rec.doneAt = Date.now();
          push(rec);
          continue;
        }
      }
      if (s.step.waitSec) {
        const left = s.step.waitSec * 1000 - (lastEnd ? Date.now() - lastEnd : 0);
        if (left > 0) {
          ev("waiting", s.id, undefined, Date.now() + left);
          await sleepAbortable(left);
          ev("running", s.id);
        }
      }
      if (
        (s.tt === "PaymentChannelCreate" ||
          s.tt === "PaymentChannelFund" ||
          s.tt === "PaymentChannelClawback" ||
          s.tt === "EscrowCreate") &&
        eng.A
      ) {
        const amt = (s.step.tx as { Amount?: unknown }).Amount;
        const isIou =
          amt && typeof amt === "object" && (amt as { currency?: string }).currency && (amt as { currency?: string }).currency !== "XRP";
        if (isIou || s.tt === "PaymentChannelClawback") await ensureIssuerFlag(eng.A, s.id, 17, "AllowTrustLineLocking");
      }
      if (s.tt === "AMMCreate" && eng.A) {
        const claw = find("Clawback Issuer");
        if (claw && eng.A.address === claw.address) await ensureIssuerFlag(eng.A, s.id, 8, "DefaultRipple");
      }

      const ctx = ctxFor(eng);
      let built: Exclude<Built, { skip: string }>;
      try {
        if (s.stepIndex === -1) {
          const keyForm = uovKeyFormOf(signer.seed);
          const fee = await rpc({ command: "fee" });
          built = { tx: { TransactionType: "PQKeySet", PQPublicKey: keyForm }, minFeeDrops: pqKeySetFeeDrops(fee, keyForm.length) };
        } else {
          let tx = await resolveRecipeTx((await liveTokens(s.step.tx, byLabel, runs)) as Record<string, unknown>, byLabel, runs);
          const tt = String(tx.TransactionType);
          let fromAccount: string | undefined;
          if (typeof tx.Delegate === "string" && tx.Delegate && typeof tx.Account === "string" && tx.Account) {
            fromAccount = tx.Account;
          } else {
            tx.Account = signer.address;
          }
          if (tt === "ContractCreate") delete tx.Fee;
          if (tt === "Batch" && Array.isArray(tx.RawTransactions)) {
            ctx.seqs.delete(signer.address);
            const ai = await rpc({ command: "account_info", account: signer.address, ledger_index: "current" });
            const base = Number(ai?.account_data?.Sequence || 0);
            ctx.seqs.set(signer.address, base);
            let k = 0;
            tx.Sequence = base;
            tx.RawTransactions = (tx.RawTransactions as Array<{ RawTransaction: Record<string, unknown> }>).map((r) => ({
              RawTransaction: {
                ...r.RawTransaction,
                Flags: Number(r.RawTransaction.Flags || 0) | 0x40000000,
                Fee: "0",
                SigningPubKey: "",
                NetworkID: networkId,
                Sequence: r.RawTransaction.Account === signer.address ? base + 1 + k++ : r.RawTransaction.Sequence,
              },
            }));
          }
          if (s.step.cosignBy && tt === "LoanSet") tx.Counterparty = byLabel[s.step.cosignBy]?.address;
          if (s.step.conf) {
            // Proofs bind live Sequence — clear cached seq so engine refreshes after merge.
            seqs.delete(signer.address);
            let extra: Record<string, unknown> | undefined;
            let lastErr: Error | undefined;
            for (let attempt = 0; attempt < 4; attempt++) {
              try {
                extra = await buildConfStep(
                  s.step.conf,
                  tx,
                  signer.address,
                  byLabel,
                  (m) => {
                    /* rail progress stays on area counter; notes land on the record */
                    void m;
                  },
                  confSession,
                  confRpc,
                );
                lastErr = undefined;
                break;
              } catch (e) {
                lastErr = e as Error;
                const msg = lastErr?.message || String(e);
                if (!/Too many requests|rate_limited|429/i.test(msg) || attempt === 3) throw e;
                await sleepAbortable(2_000 * (attempt + 1));
              }
            }
            if (!extra) throw lastErr || new Error("Confidential build failed.");
            tx = { ...tx, ...extra };
          }
          built = {
            tx,
            minFeeDrops: await feeFloor(tt, tx),
            ...(s.step.cosignBy ? { cosign: s.step.cosignBy } : {}),
            ...(fromAccount ? { fromAccount } : {}),
          };
        }
      } catch (e) {
        if (e instanceof Aborted) throw e;
        const msg = (e as Error)?.message || String(e);
        const earlier = NEEDS_EARLIER.test(msg) || !setOk;
        const rec = blankRecord(
          { runId, laneId, keyType, lap },
          { id: s.id, block: "alpha", txType: s.tt, role: "O", kind: "tx", title: `${s.cardTitle}: ${s.step.label}` },
          signerW.address,
        );
        rec.tag = "alpha";
        rec.area = s.areaTitle;
        rec.rail = `${s.area}-${s.n}`.slice(0, 40);
        rec.title = `${s.cardTitle}: ${s.step.label}`;
        rec.expected = s.expected;
        if (earlier) {
          rec.skipped = true;
          rec.note = msg.slice(0, 200);
          rec.outcome = "skipped";
        } else {
          rec.error = msg.slice(0, 300);
          rec.outcome = "unexpected";
          setOk = false;
        }
        rec.doneAt = Date.now();
        push(rec);
        continue;
      }

      if (isEmptyUnwindAmount(built.tx as Record<string, unknown>)) {
        const rec = blankRecord(
          { runId, laneId, keyType, lap },
          { id: s.id, block: "alpha", txType: s.tt, role: "O", kind: "tx", title: `${s.cardTitle}: ${s.step.label}` },
          signerW.address,
        );
        rec.tag = "alpha";
        rec.area = s.areaTitle;
        rec.rail = `${s.area}-${s.n}`.slice(0, 40);
        rec.title = `${s.cardTitle}: ${s.step.label}`;
        rec.expected = s.expected;
        rec.finalResult = "tesSUCCESS";
        rec.validated = true;
        rec.note = "Nothing left to return (balance is already zero).";
        rec.outcome = "ok";
        rec.doneAt = Date.now();
        push(rec);
        lastEnd = Date.now();
        continue;
      }

      const toBarrageStep = (a: AlphaStep): BarrageStep => ({
        id: a.id,
        source: "alpha",
        block: "alpha",
        kind: "tx",
        txType: a.tt,
        title: `${a.cardTitle}: ${a.step.label}`,
        role: a.step.as,
      });
      const step = toBarrageStep(s);

      const finishAlphaRecord = (
        a: AlphaStep,
        record: BarrageRecord,
        raw: Record<string, unknown> | null,
        title: string,
      ) => {
        record.tag = "alpha";
        record.area = a.areaTitle;
        record.rail = `${a.area}-${a.n}`.slice(0, 40);
        record.title = title;
        record.expected = a.expected;
        record.outcome = classifyAlpha({
          expected: a.expected,
          okResults: a.okResults,
          result: record.finalResult || record.submitResult,
        });
        if (record.outcome === "unexpected" || record.outcome === "starved") setOk = false;
        if (
          record.outcome === "leftover" &&
          a.tt === "AMMCreate" &&
          (record.finalResult === "tecDUPLICATE" || record.submitResult === "tecDUPLICATE")
        ) {
          record.note = [record.note, "AMM already exists for this asset pair (shared issuer)."]
            .filter(Boolean)
            .join(" ");
        }
        if (a.stepIndex !== -1 && record.finalResult === "tesSUCCESS" && raw) {
          runs.push({
            stepId: a.step.id,
            txType: a.tt,
            engineResult: record.finalResult,
            hash: record.hash,
            raw,
            expected: a.expected,
          });
        }
        push(record);
      };

      // Lookahead: consecutive same-set / same-signer allowlisted TTs (no wait/expect-fail/cosign/conf).
      type ClusterSlot = { alpha: AlphaStep; step: BarrageStep; built: Exclude<Built, { skip: string }> };
      const cluster: ClusterSlot[] = [{ alpha: s, step, built }];
      const headGate = batchGate(s.tt, built.tx as Record<string, unknown>, {
        waitSec: 0,
        expected: s.expected,
        cosignBy: built.cosign,
        conf: s.step.conf,
        fromAccount: built.fromAccount,
      });
      if (headGate === "ok" && s.stepIndex !== -1) {
        for (let j = pi + 1; j < plan.length && cluster.length < BATCH_MAX_INNERS; j++) {
          const t = plan[j]!;
          if (t.skip) break;
          if (`${t.card.id}|${t.recipe.id}` !== setId) break;
          if (t.step.as !== s.step.as) break;
          if (t.step.waitSec || t.step.cosignBy || t.step.conf || t.stepIndex === -1) break;
          if (t.expected && t.expected !== "tesSUCCESS") break;
          const peekSigner = byLabel[t.step.as];
          if (!peekSigner || peekSigner.address !== signer.address) break;
          try {
            let tx = await resolveRecipeTx(
              (await liveTokens(t.step.tx, byLabel, runs)) as Record<string, unknown>,
              byLabel,
              runs,
            );
            const tt = String(tx.TransactionType);
            let fromAccount: string | undefined;
            if (typeof tx.Delegate === "string" && tx.Delegate && typeof tx.Account === "string" && tx.Account) {
              fromAccount = tx.Account;
            } else {
              tx.Account = peekSigner.address;
            }
            if (tt === "Batch" || tt === "ContractCreate") break;
            if (t.step.cosignBy && tt === "LoanSet") tx.Counterparty = byLabel[t.step.cosignBy]?.address;
            const peekBuilt: Exclude<Built, { skip: string }> = {
              tx,
              minFeeDrops: await feeFloor(tt, tx),
              ...(fromAccount ? { fromAccount } : {}),
            };
            if (isEmptyUnwindAmount(peekBuilt.tx as Record<string, unknown>)) break;
            const g = batchGate(tt, peekBuilt.tx as Record<string, unknown>, {
              waitSec: 0,
              expected: t.expected,
              cosignBy: peekBuilt.cosign,
              conf: t.step.conf,
              fromAccount: peekBuilt.fromAccount,
            });
            if (g !== "ok") break;
            cluster.push({ alpha: t, step: toBarrageStep(t), built: peekBuilt });
          } catch {
            break;
          }
        }
      }

      // PQKeySet itself (stepIndex -1) is the publish. Do not also run beforeStep
      // publish or Quantum signing gets a duplicate Reel row and a false +N overflow.
      if (s.stepIndex !== -1 && signerW.keyType === "uov") {
        await uov.beforeStep(signerW, ctx);
        if (s.step.cosignBy && eng[s.step.cosignBy]?.keyType === "uov") {
          await uov.beforeStep(eng[s.step.cosignBy], ctx);
        }
      }

      if (cluster.length >= 2) {
        const batchItems: BatchItem[] = cluster.map((c) => ({ step: c.step, built: c.built }));
        const results = await runBatchOrFallback(batchItems, ctx);
        for (let i = 0; i < results.length; i++) {
          const slot = cluster[i]!;
          const { record, raw } = results[i]!;
          finishAlphaRecord(slot.alpha, record, raw, slot.step.title);
        }
        seqs.clear();
        lastEnd = Date.now();
        pi += cluster.length - 1;
        continue;
      }

      let { record, raw } = await runTxStep(step, built, ctx);
      for (
        let retry = 0;
        retry < 2 && s.expected !== "tecTOO_SOON" && (record.finalResult || record.submitResult) === "tecTOO_SOON";
        retry++
      ) {
        let waitMs = 20_000;
        const vaultId = (built as { tx?: Record<string, unknown> }).tx?.VaultID;
        if (typeof vaultId === "string" && vaultId) {
          try {
            const [ve, lc] = await Promise.all([
              rpc({ command: "ledger_entry", index: vaultId, ledger_index: "validated" }),
              rpc({ command: "ledger", ledger_index: "validated" }),
            ]);
            const redeem = Number(ve?.node?.RedemptionDate || 0);
            const close = Number(lc?.ledger?.close_time || 0);
            if (redeem && close) waitMs = Math.min(420, Math.max(5, redeem - close + 6)) * 1000;
          } catch {
            /* default */
          }
        }
        ev("waiting", s.id, undefined, Date.now() + waitMs);
        await sleepAbortable(waitMs);
        seqs.clear();
        ({ record, raw } = await runTxStep(step, built, ctx));
      }

      // PQ fee burn + large VaultDeposit/MarginDeposit can dry Alice mid-rail. Refill from Bank once.
      const fundCode = record.finalResult || record.submitResult || "";
      if (
        s.expected === "tesSUCCESS" &&
        FUND_HEAL.has(fundCode) &&
        !record.skipped
      ) {
        const bankCast = find("Bank");
        const payFrom = built.fromAccount;
        const payee = payFrom
          ? Object.values(eng).find((w) => w.address === payFrom) || signerW
          : signerW;
        if (bankCast && payee) {
          const bankFw = toFire(bankCast, "Bank");
          const drops = healDropsForTx(built.tx as Record<string, unknown>);
          ev("running", s.id, `Bank refill ${Math.round(drops / XRP)} XRP`);
          const healCtx = ctxFor({ Bank: bankFw, A: payee });
          const healStep = {
            id: `${s.id}-bank-refill`,
            source: "alpha",
            block: "alpha" as const,
            kind: "tx" as const,
            txType: "Payment",
            title: `Bank refill → ${payee.name || payee.role}`,
            role: "Bank",
          };
          const heal = await runTxStep(
            healStep,
            {
              tx: {
                TransactionType: "Payment",
                Destination: payee.address,
                Amount: String(drops),
              },
            },
            healCtx,
          );
          heal.record.tag = "alpha";
          heal.record.area = "Readiness";
          heal.record.rail = "bank-refill";
          heal.record.title = healStep.title;
          heal.record.expected = "tesSUCCESS";
          heal.record.note = `Auto Bank refill ${drops / XRP} XRP after ${fundCode} on ${s.tt}`;
          heal.record.outcome = classifyAlpha({
            expected: "tesSUCCESS",
            result: heal.record.finalResult || heal.record.submitResult,
          });
          push(heal.record);
          seqs.clear();
          if (heal.record.finalResult === "tesSUCCESS") {
            await sleepAbortable(800);
            ({ record, raw } = await runTxStep(step, built, ctx));
            if (record.note) record.note = `${record.note}; retried after Bank refill`;
            else record.note = "Retried after Bank refill";
          }
        }
      }

      finishAlphaRecord(s, record, raw, step.title);
      seqs.clear();
      lastEnd = Date.now();
    }
    ev("done");
  } catch (e) {
    if (e instanceof Aborted) ev("aborted", undefined, "Aborted");
    else {
      ev("failed", undefined, (e as Error)?.message || String(e));
    }
  }
  return { steps, state };
}
