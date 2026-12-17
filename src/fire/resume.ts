/**
 * Mid-lane Continue helpers: which steps already have Reel cells for this lap.
 */
import type { ReelRow } from "./types";
import type { BarrageKeyType } from "../wallets/types";
import type { BarrageRpc } from "./engine";

export type ResumeStepInfo = {
  hash?: string;
  result?: string;
};

/** stepId → prior Reel outcome for one lane + lap. */
export type ResumeDoneMap = Map<string, ResumeStepInfo>;

export function resumeDoneForLane(
  rows: ReelRow[],
  lane: BarrageKeyType,
  lap: number,
): ResumeDoneMap {
  const m: ResumeDoneMap = new Map();
  for (const r of rows) {
    if (r.lane !== lane) continue;
    if ((r.lap || 1) !== lap) continue;
    const id = r.stepId || r.id;
    if (!id) continue;
    // Keep the latest cell for a repeated stepId.
    m.set(id, {
      ...(r.hash ? { hash: r.hash } : {}),
      ...(r.result ? { result: r.result } : {}),
    });
  }
  return m;
}

/** True when this lane already entered Alpha rails on the current lap. */
export function laneHasAlphaProgress(done: ResumeDoneMap): boolean {
  for (const id of done.keys()) {
    if (/^ax\d+/i.test(id)) return true;
  }
  return false;
}

/** Fetch a validated tx blob-shaped object for artifact / {{obj:}} rehydrate. */
export async function fetchTxRaw(
  rpc: BarrageRpc,
  hash: string,
): Promise<Record<string, unknown> | null> {
  if (!hash) return null;
  try {
    const got = await rpc({ command: "tx", transaction: hash });
    if (!got || typeof got !== "object") return null;
    // Prefer the shape CreatedNode walkers expect (env with meta / tx_json).
    return got as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function txSequence(raw: Record<string, unknown> | null | undefined): number {
  if (!raw) return 0;
  const env =
    raw.result && typeof raw.result === "object"
      ? (raw.result as Record<string, unknown>)
      : raw;
  const tx =
    env.tx_json && typeof env.tx_json === "object"
      ? (env.tx_json as Record<string, unknown>)
      : env;
  const n = Number(tx.Sequence || 0);
  return Number.isFinite(n) ? n : 0;
}

export function txEngineResult(raw: Record<string, unknown> | null | undefined): string {
  if (!raw) return "";
  const env =
    raw.result && typeof raw.result === "object"
      ? (raw.result as Record<string, unknown>)
      : raw;
  const meta = (env.meta || env.metaData) as { TransactionResult?: string } | undefined;
  return String(meta?.TransactionResult || "");
}
