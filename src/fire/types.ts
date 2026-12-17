import type { BarrageKeyType } from "../wallets/types";

export type ReelScore = "ok" | "expected" | "unexpected" | "skipped";

export type ReelRow = {
  id: string;
  atMs: number;
  lap: number;
  /** Primary group: CORE_AREA_LABEL or Alpha family title. */
  area: string;
  /** Secondary: amendment card title when on Alpha rails. */
  card?: string;
  tt: string;
  title: string;
  /** Stable step key for cross-lane matrix alignment (Lab: area|stepId). */
  stepId: string;
  lane: BarrageKeyType;
  score: ReelScore;
  /** Ledger/submit code shown in the matrix cell (tesSUCCESS, tec…, skipped). */
  result?: string;
  hash?: string;
  detail?: string;
  /** Skip / fail reason (persisted on non-ok lean cells). */
  note?: string;
};

export type PlanStatsPreview = {
  /** Approx txs per Ready lane for confirm copy (core + alpha). */
  stepsPerLane: number;
  expectedErrors: number;
  timeGateSec: number;
  coreTx: number;
  /** True only when live alphaSteps/planStats failed and approx fallback is used. */
  alphaApprox: boolean;
};
