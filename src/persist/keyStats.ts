import type { BarrageRecord } from "../fire/engine";
import { ALPHA_KEY_TYPES, type BarrageKeyType } from "../wallets/types";

/** Per-keytype rollup persisted on each run (~1-2 KB total). */
export type KeyTypeStats = {
  keyType: BarrageKeyType;
  tx: number;
  passed: number;
  expected: number;
  unexpected: number;
  skipped: number;
  blobB: number | null;
  sigB: number | null;
  signMs: number | null;
  signMsP95: number | null;
  /** Submit return → first validated sighting (network close; similar across keys). */
  ledgerMs: number | null;
  ledgerMsP95: number | null;
  feeDropsP50: number | null;
  feeDropsSum: number;
};

function percentile(xs: number[], p: number): number | null {
  const v = xs.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = Math.min(v.length - 1, Math.max(0, Math.ceil((p / 100) * v.length) - 1));
  return v[i]!;
}

function median(xs: number[]): number | null {
  return percentile(xs, 50);
}

/** Aggregate in-memory BarrageRecords into lean per-key stats for IDB + Stats page. */
export function aggregateKeyStats(records: BarrageRecord[]): KeyTypeStats[] {
  return ALPHA_KEY_TYPES.map((keyType) => {
    const all = records.filter((r) => r.keyType === keyType && r.kind === "tx");
    const skipped = all.filter((r) => r.skipped).length;
    const submitted = all.filter((r) => !r.skipped);
    const expected = submitted.filter((r) => r.outcome === "expected").length;
    const unexpected = submitted.filter((r) => r.outcome === "unexpected").length;
    const passed = submitted.filter(
      (r) => r.outcome === "ok" || r.outcome === "expected" || r.outcome === "leftover",
    ).length;
    const timed = submitted.filter((r) => r.blobBytes > 0 && (r.outcome === "ok" || r.outcome === "expected"));
    const fees = submitted
      .map((r) => Number(r.feeDrops))
      .filter((n) => Number.isFinite(n) && n >= 0);
    return {
      keyType,
      tx: submitted.length,
      passed,
      expected,
      unexpected,
      skipped,
      blobB: median(timed.map((r) => r.blobBytes)),
      sigB: median(timed.map((r) => r.sigBytes)),
      signMs: median(timed.map((r) => r.signMs)),
      signMsP95: percentile(
        timed.map((r) => r.signMs),
        95,
      ),
      ledgerMs: median(
        timed.filter((r) => r.validateMs != null).map((r) => r.validateMs as number),
      ),
      ledgerMsP95: percentile(
        timed.filter((r) => r.validateMs != null).map((r) => r.validateMs as number),
        95,
      ),
      feeDropsP50: median(fees),
      feeDropsSum: fees.reduce((a, b) => a + b, 0),
    };
  }).filter((s) => s.tx > 0 || s.skipped > 0);
}

export function emptyKeyStats(): KeyTypeStats[] {
  return [];
}

/**
 * Merge prior rollups with fresh aggregates (Continue).
 * Fresh keys replace; keys only in prior are kept (skipped done lanes).
 */
export function mergeKeyStats(prior: KeyTypeStats[], fresh: KeyTypeStats[]): KeyTypeStats[] {
  const by = new Map<BarrageKeyType, KeyTypeStats>();
  for (const s of prior) by.set(s.keyType, s);
  for (const s of fresh) by.set(s.keyType, s);
  return ALPHA_KEY_TYPES.map((k) => by.get(k)).filter((s): s is KeyTypeStats => Boolean(s));
}
