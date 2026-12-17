/**
 * Full founder matrix: core → tidy → alpha rails → sweep, parallel Ready lanes,
 * Continuous barrier + Bank rebank between laps.
 */
import type { XrplDefinitions } from "ripple-binary-codec";
import { rpc } from "../net/alphanet";
import { NETWORK_ID, NETWORK_LABEL } from "../net/constants";
import { fundCastFromBank } from "../wallets/fundCast";
import type { BarrageKeyType, CastWallet } from "../wallets/types";
import { LANE_NAMES, laneIdFor, roleOf } from "../wallets/types";
import { NetCache, type BarrageRecord, type EngineCtx } from "./engine";
import { keyLaneReady, loadFireDefinitions, probeFeatures, runCorePathway, type CoreProgress } from "./runCore";
import { castToFireWallet, makePayloadSigner } from "./sign";
import type { StitchSummary } from "./stitchRunner";
import { runFinalSweep, runRailStage, tidyAfterCore, type RailProgress } from "./railStage";
import { makeUovHooks } from "./uovPublish";
import type { ResumeDoneMap } from "./resume";

export type MatrixProgress = CoreProgress | (RailProgress & { text?: string });

export type RunMatrixLaneOpts = {
  keyType: BarrageKeyType;
  wallets: CastWallet[];
  signal?: AbortSignal;
  lap?: number;
  runId?: string;
  firstLane?: boolean;
  onRecord?: (r: BarrageRecord) => void;
  onProgress?: (p: MatrixProgress) => void;
  definitions?: XrplDefinitions;
  net?: NetCache;
  enabled?: Set<string> | null;
  reserve?: { base: number; inc: number };
  resumeDone?: ResumeDoneMap;
  skipCore?: boolean;
};

export type MatrixLaneSummary = StitchSummary & { railSteps?: number };

/**
 * UOV only: publish PQKeySet for every lane cast wallet before core or rails.
 * Quantum signing must land first or Lending and the rest cascade-skip.
 */
async function ensureUovKeysFirst(opts: {
  runId: string;
  keyType: BarrageKeyType;
  wallets: CastWallet[];
  definitions: XrplDefinitions;
  sign: ReturnType<typeof makePayloadSigner>;
  net: NetCache;
  lap: number;
  onRecord?: (r: BarrageRecord) => void;
  onProgress?: (p: MatrixProgress) => void;
  signal?: AbortSignal;
}): Promise<void> {
  if (opts.keyType !== "uov") return;
  if (opts.signal?.aborted) return;
  opts.onProgress?.({ keyType: "uov", state: "running", lap: opts.lap, text: "PQKeySet first" });
  const laneId = laneIdFor("uov");
  const cast = opts.wallets.filter((w) => w.laneId === laneId && LANE_NAMES.includes(w.name));
  if (!cast.length) return;
  const engWallets = Object.fromEntries(
    cast.map((w) => {
      const fw = castToFireWallet(w, roleOf(w.name));
      return [fw.role, fw];
    }),
  );
  const ctx: EngineCtx = {
    rpc,
    definitions: opts.definitions,
    networkId: NETWORK_ID,
    sign: opts.sign,
    runId: opts.runId,
    laneId,
    keyType: "uov",
    lap: opts.lap,
    wallets: engWallets,
    seqs: new Map(),
    net: opts.net,
    networkLabel: NETWORK_LABEL,
  };
  const uov = makeUovHooks((r) => opts.onRecord?.(r));
  for (const w of Object.values(engWallets)) {
    if (opts.signal?.aborted) return;
    await uov.beforeStep(w, ctx);
  }
}

/** One Ready lane: (UOV PQKeySet) → core → tidy → alpha rails → final sweep. */
export async function runFullMatrixLap(opts: RunMatrixLaneOpts): Promise<MatrixLaneSummary> {
  const lap = opts.lap ?? 1;
  const runId = opts.runId || `mx-${Date.now().toString(36)}`;
  const definitions = opts.definitions || (await loadFireDefinitions());
  const probe =
    opts.enabled != null && opts.reserve
      ? { enabled: opts.enabled, reserve: opts.reserve }
      : await probeFeatures();
  const net = opts.net || new NetCache(rpc);
  const sign = makePayloadSigner();

  await ensureUovKeysFirst({
    runId,
    keyType: opts.keyType,
    wallets: opts.wallets,
    definitions,
    sign,
    net,
    lap,
    onRecord: opts.onRecord,
    onProgress: opts.onProgress,
    signal: opts.signal,
  });
  if (opts.signal?.aborted) {
    return { keyType: opts.keyType, state: "aborted", laps: 0 };
  }

  const core = await runCorePathway({
    keyType: opts.keyType,
    wallets: opts.wallets,
    signal: opts.signal,
    lap,
    runId,
    onRecord: opts.onRecord,
    onProgress: opts.onProgress,
    definitions,
    net,
    enabled: opts.enabled ?? probe.enabled ?? undefined,
    reserve: opts.reserve || probe.reserve,
    resumeDone: opts.resumeDone,
    skipCore: opts.skipCore,
  });

  if (opts.signal?.aborted || core.state === "aborted" || core.state === "failed" || core.state === "starved") {
    return core;
  }

  if (!opts.skipCore) {
    opts.onProgress?.({ keyType: opts.keyType, state: "running", lap, text: "Tidy after core" });
    await tidyAfterCore({
      runId,
      keyType: opts.keyType,
      wallets: opts.wallets,
      rpc,
      definitions,
      sign,
      net,
      lap,
      networkId: NETWORK_ID,
      networkLabel: NETWORK_LABEL,
      onRecord: (r) => opts.onRecord?.(r),
      signal: opts.signal,
    });
  }

  if (opts.signal?.aborted) return { ...core, state: "aborted" };

  const rail = await runRailStage({
    runId,
    keyType: opts.keyType,
    wallets: opts.wallets,
    rpc,
    definitions,
    networkId: NETWORK_ID,
    sign,
    net,
    lap,
    signal: opts.signal,
    reserve: opts.reserve || probe.reserve,
    enabled: opts.enabled ?? probe.enabled ?? undefined,
    networkLabel: NETWORK_LABEL,
    onRecord: (r) => opts.onRecord?.(r),
    onProgress: (p) => opts.onProgress?.(p),
    resumeDone: opts.resumeDone,
  });

  if (opts.signal?.aborted) return { keyType: opts.keyType, state: "aborted", laps: core.laps, railSteps: rail.steps };

  await runFinalSweep({
    runId,
    keyType: opts.keyType,
    wallets: opts.wallets,
    rpc,
    lap,
    firstLane: Boolean(opts.firstLane),
    onRecord: (r) => opts.onRecord?.(r),
  });

  const state =
    rail.state === "aborted"
      ? "aborted"
      : rail.state === "failed"
        ? "failed"
        : core.state === "done"
          ? "done"
          : core.state;

  return { keyType: opts.keyType, state, laps: core.laps || lap, railSteps: rail.steps };
}

export type RunAllMatrixOpts = {
  wallets: CastWallet[];
  /** Full Ready set (also used for Continuous laps after the first). */
  keyTypes?: BarrageKeyType[];
  /**
   * Optional first-lap-only subset (Continue unfinished lanes).
   * Later Continuous laps always use `keyTypes` / Ready.
   */
  resumeKeyTypes?: BarrageKeyType[];
  signal?: AbortSignal;
  lap?: number;
  /** Reuse an existing run id (Continue). Fresh Start may omit. */
  runId?: string;
  continuous?: boolean;
  onRecord: (r: BarrageRecord) => void;
  onProgress?: (p: MatrixProgress) => void;
  onLap?: (lap: number) => void;
  /** Called after all lanes finish a lap, before Continuous rebank. */
  onLapBarrier?: (lap: number) => void;
  /**
   * Continue: per-lane stepIds already on the Reel for the resume lap.
   * Only applied on the first batch (unfinished lanes).
   */
  resumeDoneByLane?: Partial<Record<BarrageKeyType, ResumeDoneMap>>;
};

/** Continuous auto-stops after this many laps (Stats keeps up to 3 comparable runs). */
export const CONTINUOUS_MAX_LAPS = 3;

/**
 * Fire every Ready key lane in parallel through the full matrix.
 * Continuous: barrier → fundCastFromBank → next lap until aborted or CONTINUOUS_MAX_LAPS.
 */
export async function runAllMatrixLanes(opts: RunAllMatrixOpts): Promise<MatrixLaneSummary[]> {
  const keyTypes =
    opts.keyTypes ||
    (Array.from(new Set(opts.wallets.map((w) => w.keyType))).filter((k) =>
      keyLaneReady(opts.wallets, k),
    ) as BarrageKeyType[]);
  const ready = keyTypes.filter((k) => keyLaneReady(opts.wallets, k));
  if (!ready.length) return [];

  const resume =
    opts.resumeKeyTypes?.filter((k) => ready.includes(k) && keyLaneReady(opts.wallets, k)) || [];

  const definitions = await loadFireDefinitions();
  const probe = await probeFeatures();
  const net = new NetCache(rpc);
  const runId = opts.runId || `brg-${Date.now().toString(36)}`;
  let lap = opts.lap ?? 1;
  let last: MatrixLaneSummary[] = [];
  let wallets = opts.wallets;
  let firstBatch = true;

  for (;;) {
    if (opts.signal?.aborted) break;
    opts.onLap?.(lap);
    const batch = firstBatch && resume.length ? resume : ready;
    const applyResume = firstBatch;
    firstBatch = false;
    last = await Promise.all(
      batch.map((keyType, i) => {
        const resumeDone = applyResume ? opts.resumeDoneByLane?.[keyType] : undefined;
        const skipCore = Boolean(resumeDone && [...resumeDone.keys()].some((id) => /^ax\d+/i.test(id)));
        return runFullMatrixLap({
          keyType,
          wallets,
          signal: opts.signal,
          lap,
          runId,
          firstLane: i === 0,
          onRecord: opts.onRecord,
          onProgress: opts.onProgress,
          definitions,
          net,
          enabled: probe.enabled,
          reserve: probe.reserve,
          resumeDone,
          skipCore,
        });
      }),
    );
    if (!opts.continuous || opts.signal?.aborted) break;
    if (lap >= CONTINUOUS_MAX_LAPS) {
      opts.onProgress?.({
        keyType: ready[0]!,
        state: "done",
        lap,
        text: `Continuous capped at ${CONTINUOUS_MAX_LAPS} laps`,
      });
      break;
    }
    opts.onLapBarrier?.(lap);
    try {
      await fundCastFromBank(wallets, async (t) => {
        opts.onProgress?.({ keyType: ready[0]!, state: "running", lap, text: `Rebank: ${t}` });
      });
    } catch (e) {
      opts.onProgress?.({
        keyType: ready[0]!,
        state: "failed",
        lap,
        text: `Rebank failed: ${(e as Error)?.message || String(e)}`,
      });
      break;
    }
    if (opts.signal?.aborted) break;
    lap += 1;
  }
  return last;
}

/** @deprecated Prefer runAllMatrixLanes — kept as alias for session wiring. */
export const runAllCoreLanes = runAllMatrixLanes;
