import type { BarrageKeyType } from "../wallets/types";
import { HARD_BYTES, MAX_RUNS, SOFT_BYTES, estimateRunBytes } from "./budget";
import { hasIdb, idbAll, idbDone, idbReq, openBarrageDb, STORE_RUNS } from "./idb";
import type { KeyTypeStats } from "./keyStats";
import type { PersistedReelCell } from "./leanReel";

export type PersistedLaneSnap = {
  keyType: BarrageKeyType;
  done: number;
  status: string;
};

export type PersistedRun = {
  id: string;
  savedAt: number;
  startedAt: number;
  stoppedAt?: number;
  status: "running" | "stopped" | "done";
  continuous: boolean;
  lap: number;
  lapsCompleted?: number;
  lanes: PersistedLaneSnap[];
  cells: PersistedReelCell[];
  /** Per-keytype rollups for Stats (tiny). */
  keyStats?: KeyTypeStats[];
  byteEstimate: number;
};

export async function listRuns(): Promise<PersistedRun[]> {
  if (!hasIdb()) return [];
  const db = await openBarrageDb();
  const rows = await idbAll<PersistedRun>(db.transaction(STORE_RUNS).objectStore(STORE_RUNS).getAll());
  return rows.sort((a, b) => b.savedAt - a.savedAt);
}

export async function getLatestRun(): Promise<PersistedRun | null> {
  const rows = await listRuns();
  return rows[0] || null;
}

export async function countFinishedRuns(): Promise<number> {
  const rows = await listRuns();
  return rows.filter((r) => r.status !== "running").length;
}

/** True when starting a new run would drop the oldest finished run. */
export async function willOverwriteOldest(): Promise<boolean> {
  return (await countFinishedRuns()) >= MAX_RUNS;
}

async function totalBytes(rows: PersistedRun[]): Promise<number> {
  return rows.reduce((n, r) => n + (r.byteEstimate || estimateRunBytes(r.cells || [])), 0);
}

async function prune(db: IDBDatabase, keepId?: string): Promise<void> {
  const rows = await idbAll<PersistedRun>(db.transaction(STORE_RUNS).objectStore(STORE_RUNS).getAll());
  const finished = rows
    .filter((r) => r.status !== "running" && r.id !== keepId)
    .sort((a, b) => a.savedAt - b.savedAt);
  const running = rows.filter((r) => r.status === "running");
  const keepFinished = [...finished].sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_RUNS);
  const keepIds = new Set([...keepFinished.map((r) => r.id), ...running.map((r) => r.id), ...(keepId ? [keepId] : [])]);

  let bytes = await totalBytes(rows.filter((r) => keepIds.has(r.id)));
  const drop: string[] = rows.filter((r) => !keepIds.has(r.id)).map((r) => r.id);

  // Soft budget: drop oldest finished first.
  const ordered = keepFinished.slice().sort((a, b) => a.savedAt - b.savedAt);
  while (bytes > SOFT_BYTES && ordered.length > 1) {
    const old = ordered.shift()!;
    if (old.id === keepId) continue;
    drop.push(old.id);
    keepIds.delete(old.id);
    bytes -= old.byteEstimate || 0;
  }
  while (bytes > HARD_BYTES && ordered.length) {
    const old = ordered.shift()!;
    if (old.id === keepId) break;
    drop.push(old.id);
    keepIds.delete(old.id);
    bytes -= old.byteEstimate || 0;
  }

  if (!drop.length) return;
  const tx = db.transaction(STORE_RUNS, "readwrite");
  const store = tx.objectStore(STORE_RUNS);
  for (const id of drop) store.delete(id);
  await idbDone(tx);
}

export async function putRun(run: PersistedRun): Promise<void> {
  if (!hasIdb()) return;
  const db = await openBarrageDb();
  const next: PersistedRun = {
    ...run,
    savedAt: Date.now(),
    byteEstimate: estimateRunBytes(run.cells || []),
  };
  const tx = db.transaction(STORE_RUNS, "readwrite");
  tx.objectStore(STORE_RUNS).put(next);
  await idbDone(tx);
  await prune(db, next.id);
}

export async function clearRuns(): Promise<void> {
  if (!hasIdb()) return;
  const db = await openBarrageDb();
  const tx = db.transaction(STORE_RUNS, "readwrite");
  tx.objectStore(STORE_RUNS).clear();
  await idbDone(tx);
}

export async function deleteRun(id: string): Promise<void> {
  if (!hasIdb()) return;
  const db = await openBarrageDb();
  const tx = db.transaction(STORE_RUNS, "readwrite");
  tx.objectStore(STORE_RUNS).delete(id);
  await idbDone(tx);
}

export async function getRun(id: string): Promise<PersistedRun | null> {
  if (!hasIdb()) return null;
  const db = await openBarrageDb();
  const row = await idbReq(db.transaction(STORE_RUNS).objectStore(STORE_RUNS).get(id));
  return (row as PersistedRun) || null;
}
