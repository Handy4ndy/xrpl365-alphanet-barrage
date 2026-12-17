/**
 * Alpha Barrage scoring (founder only Barrage Lab). A rail step carries the result it expects. Matching an expected
 * tec / tem / tef / ter counts as a pass (shown as "expected error"); a node that accepts what the rail expected to
 * fail is flagged ("accepted"), never hidden. Pure.
 */
export type AlphaOutcome = "ok" | "expected" | "leftover" | "accepted" | "unexpected" | "skipped" | "starved";

export const OUTCOME_LABEL: Record<AlphaOutcome, string> = {
  ok: "ok",
  expected: "expected error",
  leftover: "known leftover",
  accepted: "accepted (expected a failure)",
  unexpected: "unexpected",
  skipped: "skipped",
  starved: "starved",
};

/** Reserve or funds failures that mean the wallet ran dry, not that the amendment misbehaved. */
const STARVE = new Set([
  "tecINSUFFICIENT_RESERVE",
  "tecINSUFFICIENT_FUNDS",
  "tecUNFUNDED",
  "tecUNFUNDED_PAYMENT",
  "tecNO_DST_INSUF_XRP",
  "tecINSUF_RESERVE_LINE",
  "tecINSUF_RESERVE_OFFER",
  "terINSUF_FEE_B",
]);

export function classifyAlpha(input: { expected: string; okResults?: string[]; result: string; skipped?: boolean }): AlphaOutcome {
  const { expected, okResults, result } = input;
  if (input.skipped) return "skipped";
  if (!result) return "unexpected";
  if (expected === "tesSUCCESS") {
    if (result === "tesSUCCESS") return "ok";
    if (okResults?.includes(result)) return "leftover";
    if (STARVE.has(result)) return "starved";
    return "unexpected";
  }
  if (result === expected) return "expected";
  if (result === "tesSUCCESS") return "accepted";
  return "unexpected";
}

/** Passes for the run summary: ok, expected error and known leftover. "accepted" is its own bucket. */
export function isPass(o: AlphaOutcome | undefined): boolean {
  return o === "ok" || o === "expected" || o === "leftover";
}

export type AlphaTally = Record<AlphaOutcome, number> & { total: number };
export function tally(rows: { outcome?: AlphaOutcome }[]): AlphaTally {
  const t: AlphaTally = { ok: 0, expected: 0, leftover: 0, accepted: 0, unexpected: 0, skipped: 0, starved: 0, total: 0 };
  for (const r of rows) {
    if (!r.outcome) continue;
    t[r.outcome] += 1;
    t.total += 1;
  }
  return t;
}
