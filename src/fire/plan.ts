/**
 * Plan preview for Start confirm. Core + live Alpha planStats when available.
 */
import type { PlanStatsPreview } from "./types";
import { alphaSteps, planStats } from "./alphaPlan";
import { txStepCount } from "./steps";

/** Tx steps in founder core pathway (first lap includes funding Payments). */
export const CORE_TX_FIRST_LAP = txStepCount(true);

/** Fallback if alphaSteps throws during preview. */
export const ALPHA_STEPS_ED25519_APPROX = 450;
export const ALPHA_EXPECTED_ERRORS_APPROX = 80;

/** Core pathway time gates (escrow cancel + vault subscription + lending window). */
export const CORE_TIME_GATE_SEC = 6 * 60;

function liveAlphaPreview(): { steps: number; expectedErrors: number; timeGateSec: number; ok: boolean } {
  try {
    // AlphaNet has ConfidentialTransferLattice ON — classic EC conf recipes are omitted from Fire.
    const stats = planStats(alphaSteps("ed25519", { latticeConfidential: true }));
    return { steps: stats.steps, expectedErrors: stats.expectedErrors, timeGateSec: stats.timeGateSec, ok: true };
  } catch {
    return {
      steps: ALPHA_STEPS_ED25519_APPROX,
      expectedErrors: ALPHA_EXPECTED_ERRORS_APPROX,
      timeGateSec: 12 * 60,
      ok: false,
    };
  }
}

/** Confirm copy for full matrix (core + Alpha rails). */
export function planStatsPreview(_readyLaneCount: number): PlanStatsPreview {
  const alpha = liveAlphaPreview();
  return {
    stepsPerLane: CORE_TX_FIRST_LAP + alpha.steps,
    expectedErrors: alpha.expectedErrors,
    timeGateSec: CORE_TIME_GATE_SEC + alpha.timeGateSec,
    coreTx: CORE_TX_FIRST_LAP,
    alphaApprox: !alpha.ok,
  };
}

export function formatPlanConfirm(ps: PlanStatsPreview, laneCount: number): string {
  const mins = Math.max(1, Math.round(ps.timeGateSec / 60));
  const approx = ps.alphaApprox ? "about " : "";
  const errBit =
    ps.expectedErrors > 0 ? ` (including ~${ps.expectedErrors} expected failures)` : "";
  return (
    `Fire ${laneCount} lane(s)? Each lane submits ${approx}${ps.stepsPerLane} transactions` +
    `${errBit}. One lap often takes about 1½ hours or longer` +
    ` (ledger time gates alone are about ${mins} minutes).` +
    ` Continuous waits for every lane before the next lap.`
  );
}
