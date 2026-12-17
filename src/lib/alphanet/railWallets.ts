/**
 * Wave 9 (staging, AlphaNet only): how a family rail maps its roles (A, B, C, D) onto the user's AlphaNet lab wallets.
 * Pure helpers, no storage and no network, so they can be unit tested and simulated.
 *
 * Rules:
 * - Roles are filled from the lab wallet list (the same pool /wallets and the Account picker show), by key type.
 * - Inside one family, each wallet set (the family default set, or one set per freshWallets recipe) uses its own
 *   wallets, so a set never trips over another set's objects. Across families wallets are reused.
 * - Reuse is refused when a wallet already carries a "taint" that the new role would collide with: account level
 *   singletons (DID, regular key, firewall, delegate, passkey list, sponsorship), an Oracle document id, a Credential
 *   type for the same issuer, a PerpExchange asset, or the same IOU currency issued by that wallet (AMM and trust line
 *   identity). A clawback flag role also needs a wallet with nothing on ledger (AccountSet asfAllowTrustLineClawback).
 */
import type { LabKeyType } from "../pq/pqWallet";
import type { Recipe, StepTemplate } from "./types";

export const ROLE_LABELS = ["A", "B", "C", "D"] as const;
export type RoleLabel = (typeof ROLE_LABELS)[number];

export type RoleNeed = { label: RoleLabel; keys: string[]; clean: boolean };
export type SetSteps = { recipe: Recipe; step: StepTemplate }[];

const ROLE_REF = /^\{\{([A-D])\}\}$/;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function walkIssuers(o: any, out: Map<RoleLabel, Set<string>>) {
  if (Array.isArray(o)) return o.forEach((x) => walkIssuers(x, out));
  if (!o || typeof o !== "object") return;
  if (typeof o.currency === "string" && o.currency !== "XRP" && typeof o.issuer === "string") {
    const m = ROLE_REF.exec(o.issuer);
    if (m) {
      const L = m[1] as RoleLabel;
      out.set(L, (out.get(L) || new Set()).add(`iou:${o.currency}`));
    }
  }
  for (const v of Object.values(o)) walkIssuers(v, out);
}

/** The collision keys one role carries, computed from every step of the wallet set. */
export function roleNeeds(set: SetSteps, count: number): RoleNeed[] {
  const keys = new Map<RoleLabel, Set<string>>();
  const clean = new Set<RoleLabel>();
  const add = (L: RoleLabel, k: string) => keys.set(L, (keys.get(L) || new Set()).add(k));
  const seen = new Set<Recipe>();
  for (const { recipe, step } of set) {
    if (!seen.has(recipe)) {
      seen.add(recipe);
      for (const s of recipe.steps) walkIssuers(s.tx, keys);
    }
    const L = step.as as RoleLabel;
    const t = step.tx as Record<string, unknown>;
    // Holders of an IOU (TrustSet, Payment, AMMCreate) also carry the currency key, so a reused
    // wallet that already holds or issued that IOU is not picked as the AMM or trust-line account.
    const holdIou = (amt: unknown, dest?: unknown) => {
      if (!amt || typeof amt !== "object") return;
      const a = amt as { currency?: string };
      if (!a.currency || a.currency === "XRP") return;
      add(L, `iou:${a.currency}`);
      if (typeof dest === "string") {
        const m = ROLE_REF.exec(dest);
        if (m) add(m[1] as RoleLabel, `iou:${a.currency}`);
      }
    };
    if (t.TransactionType === "TrustSet") holdIou(t.LimitAmount);
    if (t.TransactionType === "Payment") holdIou(t.Amount, t.Destination);
    if (t.TransactionType === "AMMCreate") {
      holdIou(t.Amount);
      holdIou(t.Amount2);
      add(L, "amm");
    }
    switch (t.TransactionType) {
      case "AccountSet":
        if (t.SetFlag === 16) clean.add(L);
        break;
      case "SetRegularKey":
        add(L, "regkey");
        break;
      case "DelegateSet":
        add(L, "delegate");
        break;
      case "FirewallSet":
        add(L, "firewall");
        break;
      case "SponsorshipSet":
        add(L, "sponsor");
        break;
      case "DIDSet":
        add(L, "did");
        break;
      case "PasskeyListSet":
        add(L, "passkey");
        break;
      case "BeneficiarySet":
        add(L, "beneficiary");
        break;
      case "TicketCreate":
      case "TransactionProposalCreate":
        add(L, "cosign");
        break;
      case "OracleSet":
        add(L, `oracle:${String(t.OracleDocumentID)}`);
        break;
      case "CredentialCreate":
        add(L, `cred:${String(t.CredentialType)}`);
        break;
      case "PerpExchangeSet":
        add(L, `perpx:${String((t.Asset as { currency?: string } | undefined)?.currency || "")}`);
        break;
      default:
        break;
    }
  }
  return ROLE_LABELS.slice(0, count).map((label) => ({ label, keys: [...(keys.get(label) || [])].sort(), clean: clean.has(label) }));
}

export type Ledger = Record<string, string[]>;
export type Cand = { address: string; keyType: LabKeyType; seed?: string; label?: string };

/** True when the wallet already carries a key this role would collide with. */
export function collides(ledger: Ledger, address: string, need: RoleNeed): boolean {
  const have = ledger[address];
  return Boolean(have && need.keys.some((k) => have.includes(k)));
}

/** Order candidates: wallets the rails already use first (most reuse), then the user's other lab wallets. */
export function orderCands(cands: Cand[], ledger: Ledger): Cand[] {
  const known = cands.filter((c) => ledger[c.address]);
  const other = cands.filter((c) => !ledger[c.address]);
  return [...known, ...other];
}

/** Count of lab wallets of one key type a family rail uses: the sum of its wallet sets (sets never share inside a family). */
export function setSizes(sets: Record<string, number>): number {
  return Object.values(sets).reduce((n, x) => n + x, 0);
}
