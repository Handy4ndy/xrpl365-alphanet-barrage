import type { PersistedReelCell } from "./leanReel";

export const MAX_RUNS = 3;
/** Soft budget across all saved runs (bytes, UTF-16-ish estimate). */
export const SOFT_BYTES = 2.5 * 1024 * 1024;
export const HARD_BYTES = 5 * 1024 * 1024;

export function estimateCellsBytes(cells: PersistedReelCell[]): number {
  // Lean cells are small; rough JSON size without allocating a full stringify every tick.
  let n = 40; // envelope
  for (const c of cells) {
    n += 48;
    n += (c.area?.length || 0) * 2;
    n += (c.stepId?.length || 0) * 2;
    n += (c.tt?.length || 0) * 2;
    n += (c.result?.length || 0) * 2;
    n += (c.hash?.length || 0) * 2;
    n += 8; // lane/score/lap
  }
  return n;
}

export function estimateRunBytes(cells: PersistedReelCell[], extra = 256): number {
  return estimateCellsBytes(cells) + extra;
}
