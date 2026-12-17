/**
 * Wave 10 (staging, AlphaNet only): the small named lab wallet pool every Alpha path signs with.
 * Alice, Bob, Carol and Issuer (Ed25519), Dilithium / UOV / Falcon for the Quantum sets, and one Clawback Issuer that only
 * exists because asfAllowTrustLineClawback can never be cleared (shared by every set that needs it). Pure.
 */
import type { LabKeyType } from "../pq/pqWallet";
import type { Recipe } from "./types";

export type PoolName =
  | "Alice"
  | "Bob"
  | "Carol"
  | "Issuer"
  | "Clawback Issuer"
  | "Dilithium"
  | "UOV"
  | "Falcon"
  | "ML-DSA-65"
  | "Sphincs";
export const POOL: { name: PoolName; keyType: LabKeyType; why: string }[] = [
  { name: "Alice", keyType: "ed25519", why: "First actor in every set (owner, sender, borrower side)." },
  { name: "Bob", keyType: "ed25519", why: "Second actor (holder, borrower, counterparty)." },
  { name: "Carol", keyType: "ed25519", why: "Third actor (second holder, backup, guardian)." },
  { name: "Issuer", keyType: "ed25519", why: "Issues the IOUs and MPTs. its DefaultRipple is reset in Unwind." },
  { name: "Clawback Issuer", keyType: "ed25519", why: "Only for clawback sets: asfAllowTrustLineClawback can never be cleared, so one shared wallet carries it." },
  { name: "Dilithium", keyType: "dilithium", why: "Quantum: signs with an ML-DSA-44 key." },
  { name: "UOV", keyType: "uov", why: "Quantum: signs with a UOV key (its PQ key stays on ledger)." },
  { name: "Falcon", keyType: "falcon", why: "Quantum: signs with a Falcon key (inline 897-byte public key)." },
  { name: "ML-DSA-65", keyType: "ml-dsa-65", why: "Quantum: signs with an ML-DSA-65 key (inline 1,952-byte public key)." },
  { name: "Sphincs", keyType: "sphincs", why: "Quantum: signs with a Sphincs key (0xF5 + 32-byte public key)." },
];
type L = "A" | "B" | "C" | "D";
const LABELS: L[] = ["A", "B", "C", "D"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function issuersIn(o: any, out: Set<L>) {
  if (Array.isArray(o)) return o.forEach((x) => issuersIn(x, out));
  if (!o || typeof o !== "object") return;
  if (typeof o.currency === "string" && o.currency !== "XRP" && typeof o.issuer === "string") {
    const m = /^\{\{([A-D])\}\}$/.exec(o.issuer);
    if (m) out.add(m[1] as L);
  }
  for (const v of Object.values(o)) issuersIn(v, out);
}

/** Which pool wallet fills each role of a set. */
export function roleNames(recipe: Recipe, count: number): Record<L, PoolName> {
  const out = {} as Record<L, PoolName>;
  const used = new Set<PoolName>();
  const take = (L: L, n: PoolName) => {
    out[L] = n;
    used.add(n);
  };
  const claw = new Set<L>();
  const issuers = new Set<L>();
  for (const s of recipe.steps) {
    const t = s.tx as Record<string, unknown>;
    if (t.TransactionType === "AccountSet" && t.SetFlag === 16) claw.add(s.as);
    if (t.TransactionType === "MPTokenIssuanceCreate" || t.TransactionType === "TokenIssuanceCreate") issuers.add(s.as);
    issuersIn(t, issuers);
  }
  const roles = LABELS.slice(0, count);
  const quantum =
    recipe.keyType === "dilithium" ||
    recipe.keyType === "uov" ||
    recipe.keyType === "falcon" ||
    recipe.keyType === "ml-dsa-65" ||
    recipe.keyType === "sphincs";
  if (recipe.keyType === "dilithium") take("A", "Dilithium");
  if (recipe.keyType === "uov") take("A", "UOV");
  if (recipe.keyType === "falcon") take("A", "Falcon");
  if (recipe.keyType === "ml-dsa-65") take("A", "ML-DSA-65");
  if (recipe.keyType === "sphincs") take("A", "Sphincs");
  for (const L of roles) if (!out[L] && claw.has(L)) take(L, "Clawback Issuer");
  for (const L of roles) if (!out[L] && issuers.has(L) && !used.has("Issuer")) take(L, "Issuer");
  // Quantum A is the PQ pool wallet. Barrage folds those onto lane Alice, so B must not also take Alice
  // (Payment A→B would be temREDUNDANT). Workbench keeps a distinct PQ pool wallet; Bob is still
  // the right second actor either way.
  const order: PoolName[] = quantum ? ["Bob", "Carol", "Issuer", "Alice"] : ["Alice", "Bob", "Carol", "Issuer"];
  for (const L of roles) {
    if (out[L]) continue;
    const n = order.find((x) => !used.has(x));
    if (!n) throw new Error(`Set ${recipe.id} needs more roles than the pool has.`);
    take(L, n);
  }
  return out;
}
export function poolKeyType(name: PoolName): LabKeyType {
  return POOL.find((p) => p.name === name)?.keyType || "ed25519";
}

/**
 * PQ guard: sets that still cannot run on Dilithium / UOV Barrage lanes.
 *
 * Live AlphaNet + Barrage Advanced CSV (2026-12-07, node 3.5.0-alphanet.3): Batch, Delegate,
 * Sponsor, LoanSet path, and PaymentChannelCreate all tesSUCCESS on Dilithium and UOV.
 * UOV PayChan uses channelClaimPublicKey (Ed25519 claim key) via {{pub:X}} in runner.ts.
 */
export function pqUnsafe(_r: Recipe): boolean {
  return false;
}
