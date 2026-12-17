/**
 * Fire the core pathway for one or more Ready key lanes in parallel.
 */
import type { XrplDefinitions } from "ripple-binary-codec";
import { rpc } from "../net/alphanet";
import { NETWORK_ID, NETWORK_LABEL } from "../net/constants";
import type { BarrageKeyType, CastWallet } from "../wallets/types";
import { LANE_NAMES, laneIdFor } from "../wallets/types";
import { coreAreaLabel, sanitizeAreaCopy } from "./areas";
import { NetCache, type BarrageRecord } from "./engine";
import { xrplDefinitionsFromServer } from "./serverDefs";
import { makePayloadSigner, trioFromCast } from "./sign";
import { runStitchLane, type LaneState, type StitchSummary } from "./stitchRunner";
import type { ReelScore } from "./types";
import { makeUovHooks } from "./uovPublish";
import type { ResumeDoneMap } from "./resume";

export type CoreProgress = {
  keyType: BarrageKeyType;
  state: LaneState;
  lap: number;
  stepId?: string;
  text?: string;
  waitEndsAtMs?: number;
  pathIndex?: number;
  pathTotal?: number;
  pathLabel?: string;
};

export type CoreRecordHooks = {
  onRecord: (r: BarrageRecord) => void;
  onProgress?: (p: CoreProgress) => void;
};

let cachedDefs: XrplDefinitions | null = null;
let cachedEnabled: Set<string> | null = null;
let cachedReserve: { base: number; inc: number } | null = null;

export async function loadFireDefinitions(force = false): Promise<XrplDefinitions> {
  if (cachedDefs && !force) return cachedDefs;
  const raw = await rpc({ command: "server_definitions" });
  cachedDefs = xrplDefinitionsFromServer(raw);
  return cachedDefs;
}

export async function probeFeatures(): Promise<{ enabled: Set<string>; reserve: { base: number; inc: number } }> {
  if (cachedEnabled && cachedReserve) return { enabled: cachedEnabled, reserve: cachedReserve };
  const enabled = new Set<string>();
  try {
    const f = await rpc({ command: "feature" });
    for (const v of Object.values((f?.features || {}) as Record<string, { name?: string; enabled?: boolean }>)) {
      if (v?.enabled && v.name) enabled.add(v.name);
    }
  } catch {
    /* no filter */
  }
  let reserve = { base: 1_000_000, inc: 200_000 };
  try {
    const si = await rpc({ command: "server_info" });
    const vl = si?.info?.validated_ledger || {};
    reserve = {
      base: Math.round(Number(vl.reserve_base_xrp ?? 1) * 1e6),
      inc: Math.round(Number(vl.reserve_inc_xrp ?? 0.2) * 1e6),
    };
  } catch {
    /* defaults */
  }
  cachedEnabled = enabled;
  cachedReserve = reserve;
  return { enabled, reserve };
}

export function reelScoreOf(r: BarrageRecord): ReelScore {
  if (r.skipped || r.outcome === "skipped") return "skipped";
  if (r.outcome === "expected" || r.outcome === "leftover") return "expected";
  if (r.outcome === "ok") return "ok";
  return "unexpected";
}

export function recordToReelFields(r: BarrageRecord): {
  area: string;
  card?: string;
  tt: string;
  title: string;
  stepId: string;
  lane: BarrageKeyType;
  score: ReelScore;
  result?: string;
  hash?: string;
  detail?: string;
  note?: string;
} {
  const alpha = r.tag === "alpha" || r.block === "alpha";
  const title = r.title || r.stepId;
  /** Alpha rows: area = family title; card = amendment title when title is "Card: step". */
  let area = alpha && r.area ? r.area : coreAreaLabel(r.block);
  let card: string | undefined;
  if (alpha && r.title) {
    const m = r.title.match(/^([^:]+):\s/);
    if (m) card = m[1].trim();
  }
  if (r.area === "Readiness" || r.area === "Final sweep") {
    area = r.area;
    card = undefined;
  }
  area = sanitizeAreaCopy(area) || area;
  const result = r.skipped ? "skipped" : r.finalResult || r.submitResult || (r.error ? "error" : undefined);
  const note = r.note || r.error || undefined;
  return {
    area,
    ...(card ? { card } : {}),
    tt: r.txType,
    title,
    stepId: r.stepId || r.id,
    lane: r.keyType,
    score: reelScoreOf(r),
    result,
    hash: r.hash || undefined,
    detail: r.error || r.note || undefined,
    ...(note ? { note } : {}),
  };
}

export function keyLaneReady(wallets: CastWallet[], keyType: BarrageKeyType): boolean {
  const laneId = laneIdFor(keyType);
  return LANE_NAMES.every((name) => wallets.some((w) => w.laneId === laneId && w.name === name));
}

export type RunCorePathwayOpts = {
  keyType: BarrageKeyType;
  wallets: CastWallet[];
  signal?: AbortSignal;
  lap?: number;
  runId?: string;
  onRecord?: (r: BarrageRecord) => void;
  onProgress?: (p: CoreProgress) => void;
  /** Shared across parallel lanes. */
  definitions?: XrplDefinitions;
  net?: NetCache;
  enabled?: Set<string> | null;
  reserve?: { base: number; inc: number };
  includeTimed?: boolean;
  resumeDone?: ResumeDoneMap;
  skipCore?: boolean;
};

/** Run BARRAGE_STEPS for one key lane. */
export async function runCorePathway(opts: RunCorePathwayOpts): Promise<StitchSummary> {
  const trio = trioFromCast(opts.wallets, opts.keyType);
  if (!trio) {
    opts.onProgress?.({
      keyType: opts.keyType,
      state: "failed",
      lap: opts.lap ?? 1,
      text: "Missing Alice/Bob/Issuer for this key lane",
    });
    return { keyType: opts.keyType, state: "failed", laps: 0 };
  }
  const definitions = opts.definitions || (await loadFireDefinitions());
  const probe = opts.enabled != null && opts.reserve ? { enabled: opts.enabled, reserve: opts.reserve } : await probeFeatures();
  const sign = makePayloadSigner();
  const lap = opts.lap ?? 1;
  const runId = opts.runId || `core-${Date.now().toString(36)}`;
  const uov = makeUovHooks((r) => opts.onRecord?.(r));

  return runStitchLane(runId, opts.keyType, trio, lap, {
    rpc,
    definitions,
    networkId: NETWORK_ID,
    sign,
    onRecord: (r) => opts.onRecord?.(r),
    onProgress: (e) =>
      opts.onProgress?.({
        keyType: opts.keyType,
        state: e.state,
        lap: e.lap,
        stepId: e.stepId,
        text: e.text,
        waitEndsAtMs: e.waitEndsAtMs,
        pathIndex: e.pathIndex,
        pathTotal: e.pathTotal,
        pathLabel: e.pathLabel,
      }),
    signal: opts.signal,
    enabled: opts.enabled !== undefined ? opts.enabled : probe.enabled,
    reserve: opts.reserve || probe.reserve,
    networkLabel: NETWORK_LABEL,
    includeTimed: opts.includeTimed !== false,
    has: (a) => (opts.enabled ?? probe.enabled)?.has(a) ?? true,
    beforeStep: (w, ctx) => uov.beforeStep(w, ctx),
    onNoPqKey: (w, ctx) => uov.onNoPqKey(w, ctx),
    resumeDone: opts.resumeDone,
    skipCore: opts.skipCore,
  }, opts.net);
}

export type RunAllCoreOpts = {
  wallets: CastWallet[];
  keyTypes?: BarrageKeyType[];
  signal?: AbortSignal;
  lap?: number;
  continuous?: boolean;
  onRecord: (r: BarrageRecord) => void;
  onProgress?: (p: CoreProgress) => void;
  onLap?: (lap: number) => void;
};

/**
 * Fire every Ready key lane in parallel. If continuous, wait for the lap then
 * start another until aborted.
 */
export async function runAllCoreLanes(opts: RunAllCoreOpts): Promise<StitchSummary[]> {
  const keyTypes =
    opts.keyTypes ||
    (Array.from(new Set(opts.wallets.map((w) => w.keyType))).filter((k) => keyLaneReady(opts.wallets, k)) as BarrageKeyType[]);
  const ready = keyTypes.filter((k) => keyLaneReady(opts.wallets, k));
  if (!ready.length) return [];

  const definitions = await loadFireDefinitions();
  const probe = await probeFeatures();
  const net = new NetCache(rpc);
  const runId = `brg-${Date.now().toString(36)}`;
  let lap = opts.lap ?? 1;
  let last: StitchSummary[] = [];

  for (;;) {
    if (opts.signal?.aborted) break;
    opts.onLap?.(lap);
    last = await Promise.all(
      ready.map((keyType) =>
        runCorePathway({
          keyType,
          wallets: opts.wallets,
          signal: opts.signal,
          lap,
          runId,
          onRecord: opts.onRecord,
          onProgress: opts.onProgress,
          definitions,
          net,
          enabled: probe.enabled,
          reserve: probe.reserve,
        }),
      ),
    );
    if (!opts.continuous || opts.signal?.aborted) break;
    lap += 1;
  }
  return last;
}
