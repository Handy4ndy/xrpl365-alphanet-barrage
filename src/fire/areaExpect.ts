/**
 * Expected Reel cell counts per feature area.
 *
 * Pass only the key lanes that actually appear in that area's Reel rows.
 * Using every Barrage lane over-plans areas that only ran on a subset.
 *
 * Core and Alpha can share an area title (e.g. Lending). Targets ADD both.
 * Quantum recipes differ per key - sum each Ready key's plan, do not use ed25519×N.
 *
 * When submitted goes past plan (retries, heal publishes), the progress
 * denominator grows to submitted so the UI stays at N/N instead of N/M · +K.
 */
import { FAMILIES } from "../lib/alphanet/families";
import { LANE_NAMES, ALPHA_KEY_TYPES, type BarrageKeyType } from "../wallets/types";
import { CORE_AREA_LABEL, type CoreBlockId } from "./areas";
import { alphaSteps } from "./alphaPlan";
import { BARRAGE_STEPS } from "./steps";

/** Core tx/rpc rows per area (same on every Ready key lane). */
const corePerArea = (() => {
  const map = new Map<string, number>();
  for (const s of BARRAGE_STEPS) {
    if (s.kind !== "tx" && s.kind !== "rpc") continue;
    const area = CORE_AREA_LABEL[s.block as CoreBlockId] || s.block;
    map.set(area, (map.get(area) || 0) + 1);
  }
  return map;
})();

/**
 * Alpha rows per (keyType → area → count). Built with lattice omit so it matches Fire.
 */
const alphaPerKeyArea = (() => {
  const byKey = new Map<BarrageKeyType, Map<string, number>>();
  try {
    for (const k of ALPHA_KEY_TYPES) {
      const areas = new Map<string, number>();
      for (const s of alphaSteps(k, { latticeConfidential: true })) {
        if (!s.areaTitle || s.tt === "-") continue;
        areas.set(s.areaTitle, (areas.get(s.areaTitle) || 0) + 1);
      }
      byKey.set(k, areas);
    }
  } catch {
    for (const f of FAMILIES) {
      /* leave empty on import failure */
      void f;
    }
  }
  return byKey;
})();

/** Soft floors when an area is produced outside the step lists. */
const EXTRA_PER_LANE: Record<string, number> = {
  Readiness: 1,
  Setup: 1, // UOV PQKeySet / setup probes - soft
};

export type AreaProgressModel = {
  /** Progress denominator for this lap (plan target, or submitted if the rail went past plan). */
  expected: number;
  /** Planned cells before any overrun (0 when unknown). */
  planned: number;
  /** 0–100 against expected. */
  fillPct: number;
  /** How many submitted past the plan target (0 when on or under plan). */
  overflow: number;
  /** Barrage still feeding this area (or area incomplete). */
  live: boolean;
};

/**
 * Plan cells for one area on one lap across the given Ready key lanes.
 */
export function planAreaCells(area: string, keys: BarrageKeyType[], lap: number): number {
  const laps = Math.max(1, lap);
  const ready = keys.length ? keys : ALPHA_KEY_TYPES;

  if (area === "Final sweep") {
    // 4 cast roles per key lane + Clawback Issuer + Bank once (firstLane).
    return (LANE_NAMES.length * ready.length + 2) * laps;
  }

  let perLap = 0;
  const core = corePerArea.get(area) || 0;
  const extra = EXTRA_PER_LANE[area] || 0;
  for (const k of ready) {
    perLap += core;
    perLap += extra;
    perLap += alphaPerKeyArea.get(k)?.get(area) || 0;
  }
  return perLap * laps;
}

/** @deprecated Prefer planAreaCells(area, keys, lap). Kept for callers that only have a count. */
export function planAreaCellsByCount(area: string, laneCount: number, lap: number): number {
  const keys = ALPHA_KEY_TYPES.slice(0, Math.max(1, laneCount));
  return planAreaCells(area, keys, lap);
}

export function areaProgressModel(opts: {
  area: string;
  submitted: number;
  /** Ready key lanes present in the Reel (order irrelevant). */
  keys?: BarrageKeyType[];
  /** Fallback when keys not provided. */
  laneCount?: number;
  lap: number;
  running: boolean;
  lastAtMs?: number;
  nowMs?: number;
}): AreaProgressModel {
  const { area, submitted, lap, running } = opts;
  const now = opts.nowMs ?? Date.now();
  const keys =
    opts.keys && opts.keys.length
      ? opts.keys
      : ALPHA_KEY_TYPES.slice(0, Math.max(1, opts.laneCount || ALPHA_KEY_TYPES.length));
  const planned = planAreaCells(area, keys, lap);
  const overflow = planned > 0 ? Math.max(0, submitted - planned) : 0;
  // When the rail records legitimate extras (retries, heal publishes), grow the
  // denominator so the bar reads complete instead of "41/38 · +3".
  const expected = Math.max(planned > 0 ? planned : 1, submitted > 0 ? submitted : 1);
  const fillPct = Math.min(100, Math.round((submitted / Math.max(1, expected)) * 100));
  const recent = opts.lastAtMs != null && now - opts.lastAtMs < 12_000;
  const incomplete = planned > 0 ? submitted < planned : submitted < expected;
  const live = running && (incomplete || recent);
  return { expected, planned, fillPct, overflow, live };
}
