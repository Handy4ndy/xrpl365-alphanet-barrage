/**
 * Alpha Barrage plan: every step of every Alpha path in rail order, expected failures included.
 */
import { AMENDMENT_CARDS } from "../lib/alphanet/amendments";
import { FAMILIES, type FamilyDef } from "../lib/alphanet/families";
import { railRecipe } from "../lib/alphanet/railUnwind";
import type { AmendmentCard, Recipe, StepTemplate } from "../lib/alphanet/types";
import type { BarrageKeyType } from "../wallets/types";
import { BARRAGE_FAMILY_ORDER, barrageIncludeRecipe, barrageTuneRecipe } from "./barrageRail";

export type AlphaStep = {
  /** Unique within a lane plan: short, safe for the tape (letters, digits, dash). */
  id: string;
  n: number;
  area: string;
  areaTitle: string;
  /** Card title with any fix version folded into the parent (fix amendments are never named). */
  cardTitle: string;
  card: AmendmentCard;
  recipe: Recipe;
  /** -1: the synthetic UOV PQKeySet step. */
  stepIndex: number;
  step: StepTemplate;
  tt: string;
  expected: string;
  okResults?: string[];
  setKey: string;
  /** Set when this lane cannot run the step (reason shown as a skipped row). */
  skip?: string;
};

const cardById = new Map(AMENDMENT_CARDS.map((c) => [c.id, c]));

/**
 * Classic XLS-96 EC-ElGamal confidential cards. When ConfidentialTransferLattice is ON,
 * AlphaNet rejects EC IssuerEncryptionKey / ZKProof with temMALFORMED (lattice-only path).
 * Omit these recipes until Lether browser proofs land (card ConfidentialTransferLattice).
 */
export const CLASSIC_CONF_EC_CARD_IDS = new Set([
  "ConfidentialTransfer",
  "ConfidentialMPTKeyRotation",
  "ConfidentialVoting",
]);

function barrageFamilies(): FamilyDef[] {
  const byId = new Map(FAMILIES.map((f) => [f.id, f]));
  const ordered: FamilyDef[] = [];
  for (const id of BARRAGE_FAMILY_ORDER) {
    const f = byId.get(id);
    if (f) ordered.push(f);
  }
  for (const f of FAMILIES) {
    if (!BARRAGE_FAMILY_ORDER.includes(f.id)) ordered.push(f);
  }
  return ordered;
}

export function alphaSteps(
  keyType: BarrageKeyType,
  opts?: { latticeConfidential?: boolean },
): AlphaStep[] {
  const omitClassicConf = Boolean(opts?.latticeConfidential);
  const out: AlphaStep[] = [];
  let n = 0;
  for (const fam of barrageFamilies()) {
    for (const m of fam.members) {
      const card = cardById.get(m);
      if (!card?.recipes?.length) continue;
      if (omitClassicConf && CLASSIC_CONF_EC_CARD_IDS.has(card.id)) continue;
      for (const r0 of card.recipes) {
        if (!barrageIncludeRecipe(r0)) continue;
        const recipe = barrageTuneRecipe(railRecipe(card, r0));
        // Quantum / typed recipes: only schedule on the matching key lane.
        // Other lanes omit them (no skip rows) so the Reel stays zero-skip noise-free.
        if (recipe.keyType && recipe.keyType !== keyType) continue;
        // SHRINCS: no browser WASM signer yet — omit the whole recipe (not skip-per-step).
        if (recipe.id.toLowerCase().includes("shrincs") || m === "QuantumShrincs") continue;
        const setKey = `${recipe.keyType || keyType}@${recipe.id}`;
        const push = (step: StepTemplate, stepIndex: number, tt: string) => {
          n += 1;
          out.push({
            id: `ax${n}`,
            n,
            area: fam.id,
            areaTitle: fam.title,
            cardTitle: String(card.title).replace(/\s*v\d+(\.\d+)*$/i, ""),
            card,
            recipe,
            stepIndex,
            step,
            tt,
            expected: step.expect || "tesSUCCESS",
            ...(step.okResults?.length ? { okResults: step.okResults } : {}),
            setKey,
          });
        };
        if (recipe.keyType === "uov") {
          push(
            {
              id: "pqkeyset-A",
              label: "PQKeySet: publish the UOV wallet's key",
              as: "A",
              phase: "create",
              tx: { TransactionType: "PQKeySet" },
            },
            -1,
            "PQKeySet",
          );
        }
        recipe.steps.forEach((step, i) => push(step, i, String(step.tx.TransactionType)));
      }
    }
  }
  return out;
}

/** Quantum sets sign with that key-type lane's Alice; other lanes skip them. */
export function isQuantumSet(s: AlphaStep): boolean {
  const k = s.recipe.keyType;
  return k === "dilithium" || k === "uov" || k === "falcon" || k === "ml-dsa-65" || k === "sphincs";
}

export type PlanStats = {
  steps: number;
  expectedErrors: number;
  timeGateSec: number;
  perArea: Record<string, number>;
};

export function planStats(steps: AlphaStep[]): PlanStats {
  const live = steps.filter((s) => !s.skip);
  const perArea: Record<string, number> = {};
  for (const s of live) perArea[s.areaTitle] = (perArea[s.areaTitle] || 0) + 1;
  return {
    steps: live.length,
    expectedErrors: live.filter((s) => s.expected !== "tesSUCCESS").length,
    timeGateSec: live.reduce((t, s) => t + (s.step.waitSec || 0), 0),
    perArea,
  };
}
