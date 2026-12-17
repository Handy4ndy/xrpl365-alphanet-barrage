import type { ReelRow, ReelScore } from "../fire/types";
import type { BarrageKeyType } from "../wallets/types";

/** Lean cell persisted to IndexedDB (no raw RPC). Keep title/note on fails for skip diagnosis. */
export type PersistedReelCell = {
  area: string;
  stepId: string;
  tt: string;
  lane: BarrageKeyType;
  score: ReelScore;
  result?: string;
  hash?: string;
  lap: number;
  title?: string;
  note?: string;
};

export function toLeanCell(row: ReelRow): PersistedReelCell {
  const keepDetail = row.score === "skipped" || row.score === "unexpected" || row.score === "expected";
  const note = row.note || row.detail;
  return {
    area: row.area,
    stepId: row.stepId || row.id,
    tt: row.tt || "-",
    lane: row.lane,
    score: row.score,
    ...(row.result ? { result: row.result } : {}),
    ...(row.hash ? { hash: row.hash } : {}),
    lap: row.lap || 1,
    ...(keepDetail && row.title ? { title: row.title.slice(0, 120) } : {}),
    ...(keepDetail && note ? { note: note.slice(0, 200) } : {}),
  };
}

export function toLeanCells(rows: ReelRow[]): PersistedReelCell[] {
  return rows.map(toLeanCell);
}

/** Rebuild in-memory Reel rows for matrix UI after hydrate. */
export function fromLeanCells(cells: PersistedReelCell[]): ReelRow[] {
  const now = Date.now();
  return cells.map((c, i) => ({
    id: `p-${c.lap}-${c.lane}-${c.stepId}-${i}`,
    atMs: now - (cells.length - i),
    lap: c.lap,
    area: c.area,
    tt: c.tt,
    title: c.title || c.tt,
    stepId: c.stepId,
    lane: c.lane,
    score: c.score,
    result: c.result,
    hash: c.hash,
    ...(c.note ? { note: c.note } : {}),
  }));
}

/** Prefer current lap cells for Continuous (older laps dropped from cell list). */
export function leanCellsForPersist(rows: ReelRow[], lap: number): PersistedReelCell[] {
  const cur = rows.filter((r) => (r.lap || 1) === lap);
  const src = cur.length ? cur : rows;
  return toLeanCells(src);
}
