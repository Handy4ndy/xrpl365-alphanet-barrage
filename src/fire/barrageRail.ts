/**
 * Barrage-only rail overlays: Launchpad teaching recipes stay isolation-safe and unchanged.
 * Fire uses these filters/transforms to cut recycled setup and long waits.
 */
import type { Recipe, StepTemplate } from "../lib/alphanet/types";

/** Family walk order for Barrage (less jumping; MPT before Vault/Lending). */
export const BARRAGE_FAMILY_ORDER: string[] = [
  "quantum", // UOV / PQ first where needed
  "permissions",
  "mpts",
  "vaults",
  "lending",
  "escrow",
  "amm",
  "derivatives",
  "nfts",
  "contracts",
  "identity",
  "accounts",
  // confidential omitted while lattice-only (alphaPlan)
];

/**
 * Recipes Barrage skips entirely (double fixture / low unique signal for Fire).
 * Teaching Launchpad still has them.
 */
export const BARRAGE_OMIT_RECIPE_IDS = new Set([
  /** Two full vault+broker setups — transfer coverage is nice-to-have, expensive. */
  "loan-transfer",
]);

/**
 * Shorten Lending waits for Barrage Fire (Launchpad teaching waits stay long).
 * - lifecycle: PaymentInterval 60, GracePeriod 60 (protocol floor: GracePeriod ≥ 60
 *   and ≤ PaymentInterval; GracePeriod 30 → temINVALID), loan wait ~35, impair ~75
 * - vault redeem unwinds from railUnwind often waitSec 165–180 → cap at 90
 * - other loan LoanSet waits: 50 → 35 when present
 */
export function barrageTuneRecipe(recipe: Recipe): Recipe {
  const lendingish = new Set([
    "lending-lifecycle",
    "lending-v12-domain",
    "loan-collateral",
    "lending-v11-subscription",
  ]);
  if (!lendingish.has(recipe.id) && recipe.id !== "vault-manager") return recipe;

  const steps: StepTemplate[] = recipe.steps.map((s) => {
    let next = s;
    if (recipe.id === "lending-lifecycle") {
      if (s.id === "loan" || (s.tx?.TransactionType === "LoanSet" && !s.expect)) {
        next = {
          ...s,
          waitSec: 35,
          tx: { ...s.tx, PaymentInterval: 60, GracePeriod: 60 },
        };
      } else if (s.id === "impair") {
        next = { ...s, waitSec: 75 };
      }
    } else if (
      (s.tx?.TransactionType === "LoanSet" && !s.expect && (s.waitSec || 0) >= 50) ||
      (s.id === "loan" && (s.waitSec || 0) >= 50)
    ) {
      next = { ...s, waitSec: 35 };
    }
    // Cap closed-ended vault redeem waits injected by railUnwind.
    if (
      next.tx?.TransactionType === "VaultWithdraw" &&
      (next.waitSec || 0) > 90 &&
      (next.id?.startsWith("u-") || next.phase === "unwind")
    ) {
      next = { ...next, waitSec: 90 };
    }
    return next;
  });

  return {
    ...recipe,
    summary: recipe.summary
      ? `${recipe.summary} (Barrage: tighter waits.)`
      : recipe.summary,
    steps,
  };
}

export function barrageIncludeRecipe(recipe: Recipe): boolean {
  return !BARRAGE_OMIT_RECIPE_IDS.has(recipe.id);
}
