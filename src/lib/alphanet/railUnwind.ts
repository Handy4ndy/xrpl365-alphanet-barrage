/**
 * Wave 10 (staging, AlphaNet only): every Alpha path set runs as Create, Use, Unwind on the small named lab wallet
 * pool, so the wallets end clean for the next set. Pattern from the Devnet raid unwind (Convert, Merge, Send,
 * ConvertBack, Claw). This file only reshapes recipes for the rail; it submits nothing.
 *
 * - Distinct ids instead of new accounts: each set gets its own IOU currency code, Credential type and Oracle id.
 * - Unwind steps return tokens, close lines (limit 0), cancel offers, withdraw and delete vaults, brokers, AMMs,
 *   domains, credentials, oracles, perps, MPT holdings and issuances, and reset reversible account flags.
 * - Live tokens (filled by the rail at hydrate time from the ledger): {{shares:L}} {{shares:L:first}}
 *   {{lineBal:L:I}} {{mptBal:L}} {{mptOf:stepId}} {{seqOf:stepId}} {{margin:L}}.
 */
import type { AmendmentCard, Recipe, StepTemplate } from "./types";

type Patch = {
  /** IOU currency code for this set (replaces any 3 letter code on objects that also carry an issuer). */
  currency?: string;
  /** Credential type hex for this set (replaces 4B5943). */
  cred?: string;
  /** Oracle document id remap for this set. */
  oracle?: [number, number];
  /** Closed ended vault redemption offset in seconds (so Unwind can withdraw within the run). */
  redeemIn?: number;
  unwind?: StepTemplate[];
};

const XRP = { currency: "XRP" };
const iou = (cur: string, issuer: string, value?: string) => (value === undefined ? { currency: cur, issuer } : { currency: cur, issuer, value });
const mpt = (id: string, value: string) => ({ mpt_issuance_id: id, value });
const U = (id: string, label: string, as: StepTemplate["as"], tx: Record<string, unknown>, extra: Partial<StepTemplate> = {}): StepTemplate => ({ id: `u-${id}`, label, as, tx, ...extra });

const KEEP = (why: string) => ({ okResults: ["tecHAS_OBLIGATIONS", "tecNO_ENTRY", "tecNO_PERMISSION", "temMALFORMED", "temDISABLED", "tecINSUFFICIENT_FUNDS", "tecUNFUNDED", "temBAD_AMOUNT", "tecNO_TARGET", "tecOWNERS", "tecOBJECT_NOT_FOUND"], note: `If AlphaNet refuses this, the rail records it as a known leftover: ${why}` });
const vaultOut = (as: StepTemplate["as"], which: "" | ":first" = "", waitSec?: number): StepTemplate[] => [
  U(
    `vwithdraw${which ? "1" : ""}`,
    `VaultWithdraw all of ${as}'s shares${which ? " (first vault)" : ""}`,
    as,
    { TransactionType: "VaultWithdraw", VaultID: which ? "{{first:Vault}}" : "{{obj:Vault}}", Amount: `{{shares:${as}${which}}}` },
    {
      ...KEEP("shares already zero or the vault is empty"),
      ...(waitSec
        ? { waitSec, note: "A closed ended vault pays out only after its RedemptionDate, so this may return a time error first. submit again after the wait. If AlphaNet refuses this, the rail records it as a known leftover: shares already zero or the vault is empty." }
        : {}),
    },
  ),
  U(`vdelete${which ? "1" : ""}`, `VaultDelete${which ? " (first vault)" : ""}`, "A", { TransactionType: "VaultDelete", VaultID: which ? "{{first:Vault}}" : "{{obj:Vault}}" }, KEEP("the vault still has shares or obligations")),
];
const unauth = (as: StepTemplate["as"]) =>
  U(`unauth${as}`, `MPTokenAuthorize opt out by ${as}`, as, { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}", Flags: 1 }, KEEP("the holding still has a balance or other obligations"));
const destroy = (as: StepTemplate["as"] = "A") =>
  U("destroy", "MPTokenIssuanceDestroy", as, { TransactionType: "MPTokenIssuanceDestroy", MPTokenIssuanceID: "{{mpt}}" }, KEEP("the issuance still has holders or obligations"));
const mptBack = (as: StepTemplate["as"], to: StepTemplate["as"] = "A") =>
  U(`back${as}`, `Payment: ${as} returns its MPT to the issuer`, as, { TransactionType: "Payment", Destination: `{{${to}}}`, Amount: mpt("{{mpt}}", `{{mptBal:${as}}}`) }, KEEP("balance already zero or nothing left to return"));
const lineBack = (as: StepTemplate["as"], issuer: StepTemplate["as"], cur: string) =>
  U(`back${as}`, `Payment: ${as} returns its ${cur} to the issuer`, as, { TransactionType: "Payment", Destination: `{{${issuer}}}`, Amount: iou(cur, `{{${issuer}}}`, `{{lineBal:${as}:${issuer}}}`) }, KEEP("balance already zero or nothing left to return"));
const untrust = (as: StepTemplate["as"], issuer: StepTemplate["as"], cur: string) => U(`untrust${as}`, `TrustSet limit 0: ${as} closes its ${cur} line`, as, { TransactionType: "TrustSet", LimitAmount: iou(cur, `{{${issuer}}}`, "0"), Flags: 131072 }, { note: "Limit 0 with tfSetNoRipple puts the line back in its default state (a wallet without DefaultRipple), so the ledger can delete it." });
const clearFlag = (as: StepTemplate["as"], flag: number, what: string) => U(`clear${flag}${as}`, `AccountSet clear ${what} on ${as}`, as, { TransactionType: "AccountSet", ClearFlag: flag });
const credDel = (cred: string) => U("creddel", "CredentialDelete (issuer A, subject B)", "A", { TransactionType: "CredentialDelete", Subject: "{{B}}", CredentialType: cred });
const domainDel = U("pddelete", "PermissionedDomainDelete", "A", { TransactionType: "PermissionedDomainDelete", DomainID: "{{obj:PermissionedDomain}}" });
const PATCHES: Record<string, Patch> = {
  // ---- lending ----
  "vault-fees": { unwind: vaultOut("A") },
  "lending-lifecycle": { redeemIn: 420, unwind: vaultOut("A", "", 165) },
  "lending-v12-domain": {
    cred: "4B594331",
    redeemIn: 420,
    unwind: [...vaultOut("A", "", 165), U("vdelete-cash", "VaultDelete (cash vault)", "A", { TransactionType: "VaultDelete", VaultID: "{{first:Vault}}" }, KEEP("the cash vault still has shares or obligations")), domainDel, credDel("4B594331")],
  },
  "loan-collateral": { redeemIn: 420, unwind: vaultOut("A", "", 180) },
  "loan-transfer": {
    redeemIn: 420,
    unwind: [
      U("coverout1", "LoanBrokerCoverWithdraw (first broker)", "A", { TransactionType: "LoanBrokerCoverWithdraw", LoanBrokerID: "{{first:LoanBroker}}", Amount: "10000000" }, KEEP("cover already withdrawn or broker gone")),
      U("coverout2", "LoanBrokerCoverWithdraw (second broker)", "A", { TransactionType: "LoanBrokerCoverWithdraw", LoanBrokerID: "{{obj:LoanBroker}}", Amount: "10000000" }, KEEP("cover already withdrawn or broker gone")),
      U("bdelete1", "LoanBrokerDelete (first broker)", "A", { TransactionType: "LoanBrokerDelete", LoanBrokerID: "{{first:LoanBroker}}" }, KEEP("broker still has loans or cover")),
      U("bdelete2", "LoanBrokerDelete (second broker)", "A", { TransactionType: "LoanBrokerDelete", LoanBrokerID: "{{obj:LoanBroker}}" }, KEEP("broker still has loans or cover")),
      ...vaultOut("A", ":first", 180),
      ...vaultOut("A"),
    ],
  },
  // ---- vaults ----
  "vault-kinds": {
    unwind: [
      U("vdelete2", "VaultDelete (rolling vault)", "A", { TransactionType: "VaultDelete", VaultID: "{{obj:Vault}}" }, KEEP("the vault still has shares or obligations")),
      U("vdelete1", "VaultDelete (closed ended vault)", "A", { TransactionType: "VaultDelete", VaultID: "{{first:Vault}}" }, KEEP("the vault still has shares or obligations")),
    ],
  },  "vault-manager": {
    currency: "VMU",
    redeemIn: 300,
    unwind: [
      U("cancel-sell", "OfferCancel: D cancels what is left of its sell offer", "D", { TransactionType: "OfferCancel", OfferSequence: "{{seqOf:offer-sell}}" }),
      U("cancel-buy", "OfferCancel: D cancels its buy offer", "D", { TransactionType: "OfferCancel", OfferSequence: "{{seqOf:offer-buy}}" }),
      U("vwithdraw", "VaultWithdraw all of D's shares", "D", { TransactionType: "VaultWithdraw", VaultID: "{{obj:Vault}}", Amount: "{{shares:D}}" }, { waitSec: 30, note: "Closed ended vault: pays out after RedemptionDate." }),
      U("vdelete", "VaultDelete", "A", { TransactionType: "VaultDelete", VaultID: "{{obj:Vault}}" }, KEEP("the managed vault pseudo account can keep a VMU line")),
      clearFlag("D", 8, "DefaultRipple"),
    ],
  },
  // ---- confidential ----
  "confidential-flow": {
    unwind: [
      U("clawC", "ConfidentialMPTClawback of C's confidential balance", "A", { TransactionType: "ConfidentialMPTClawback", MPTokenIssuanceID: "{{mpt}}" }, { conf: { kind: "clawback", holder: "C" } as StepTemplate["conf"], ...KEEP("confidential balance already empty") }),
      U("clawpubB", "Clawback of B's public balance", "A", { TransactionType: "Clawback", Amount: mpt("{{mpt}}", "{{mptBal:B}}"), Holder: "{{B}}" }, KEEP("public balance already zero")),
      U("clawpubC", "Clawback of C's public balance", "A", { TransactionType: "Clawback", Amount: mpt("{{mpt}}", "{{mptBal:C}}"), Holder: "{{C}}" }, KEEP("public balance already zero")),
      unauth("B"),
      unauth("C"),
      destroy(),
    ],
  },
  "confidential-key-rotation": {
    unwind: [
      U("clawB", "ConfidentialMPTClawback of B's confidential balance", "A", { TransactionType: "ConfidentialMPTClawback", MPTokenIssuanceID: "{{mpt}}" }, { conf: { kind: "clawback", holder: "B" } as StepTemplate["conf"], ...KEEP("confidential balance already empty") }),
      U("clawpubB", "Clawback of B's public balance", "A", { TransactionType: "Clawback", Amount: mpt("{{mpt}}", "{{mptBal:B}}"), Holder: "{{B}}" }, KEEP("public balance already zero")),
      unauth("B"),
      destroy(),
    ],
  },
  "ballot-two-options": { unwind: [mptBack("B"), unauth("B"), destroy()] },
  // ---- mpts ----
  "mpt-dynamic": { unwind: [U("unlock", "MPTokenIssuanceSet unlock B", "A", { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}", Holder: "{{B}}", Flags: 2 }, KEEP("holder already unlocked or gone")), unauth("B"), destroy()] },
  "mpt-check": { unwind: [mptBack("B"), mptBack("C"), unauth("B"), unauth("C"), destroy()] },
  "mpt-structured": {
    unwind: [
      U("destroy-typed", "MPTokenIssuanceDestroy (typed)", "A", { TransactionType: "MPTokenIssuanceDestroy", MPTokenIssuanceID: "{{mptOf:typed}}" }, KEEP("typed issuance still has holders")),
      U("destroy-array", "MPTokenIssuanceDestroy (array)", "A", { TransactionType: "MPTokenIssuanceDestroy", MPTokenIssuanceID: "{{mptOf:array}}" }, KEEP("array issuance still has holders")),
    ],
  },
  "token-issuance-lifecycle": {
    unwind: [
      U("backB", "Payment: B returns its TKN to the issuer", "B", { TransactionType: "Payment", Destination: "{{A}}", Amount: iou("TKN", "{{A}}", "{{lineBal:B:A}}") }, KEEP("balance already zero or nothing left to return")),
      untrust("B", "A", "TKN"),
      U("tdestroy", "TokenIssuanceDestroy TKN", "A", { TransactionType: "TokenIssuanceDestroy", Currency: "TKN" }, KEEP("issuance still has holders or lines")),
      clearFlag("A", 8, "DefaultRipple"),
    ],
  },  // ---- quantum ----
  "pq-dilithium-basic": { unwind: [U("nodomain", "AccountSet clear Domain", "A", { TransactionType: "AccountSet", Domain: "" })] },
  "pq-uov-basic": { unwind: [U("nodomain", "AccountSet clear Domain (the PQ key stays on ledger)", "A", { TransactionType: "AccountSet", Domain: "" })] },
  "pq-falcon-basic": { unwind: [U("nodomain", "AccountSet clear Domain", "A", { TransactionType: "AccountSet", Domain: "" })] },
  "pq-mldsa65-basic": { unwind: [U("nodomain", "AccountSet clear Domain", "A", { TransactionType: "AccountSet", Domain: "" })] },
  "pq-sphincs-basic": { unwind: [U("nodomain", "AccountSet clear Domain", "A", { TransactionType: "AccountSet", Domain: "" })] },
  "passkey-list": { unwind: [U("pkclear", "PasskeyListSet with no passkeys", "A", { TransactionType: "PasskeyListSet", Passkeys: [] }, KEEP("AlphaNet may keep an empty PasskeyList"))] },
  // ---- permissions ----
  "credential-lifecycle": { cred: "4B594332" },
  "domain-lifecycle": { cred: "4B594333", unwind: [credDel("4B594333")] },
  "permissioned-offer": { cred: "4B594334", currency: "PDX", unwind: [domainDel, credDel("4B594334")] },
  // ---- escrow ----
  "token-escrow": { currency: "TEA", unwind: [lineBack("B", "A", "TEA"), lineBack("C", "A", "TEA"), untrust("B", "A", "TEA"), untrust("C", "A", "TEA"), clearFlag("A", 17, "AllowTrustLineLocking")] },
  "token-paychan": { currency: "TPC", unwind: [lineBack("B", "A", "TPC"), untrust("B", "A", "TPC"), untrust("C", "A", "TPC"), clearFlag("A", 17, "AllowTrustLineLocking")] },
  // ---- amm ----
  "amm-stable": {
    currency: "USA",
    unwind: [
      U("withdraw", "AMMWithdraw all (empties and deletes the AMM)", "A", { TransactionType: "AMMWithdraw", Flags: 131072, Asset: XRP, Asset2: iou("USA", "{{B}}"), CurveType: 2 }, KEEP("stable curve withdraw can already empty the AMM")),
      lineBack("A", "B", "USA"),
      untrust("A", "B", "USA"),
      clearFlag("B", 8, "DefaultRipple"),
    ],
  },
  "amm-binned": {
    currency: "USB",
    unwind: [
      U("binwithdraw", "AMMWithdraw all from bin 0", "A", { TransactionType: "AMMWithdraw", Flags: 131072, Asset: XRP, Asset2: iou("USB", "{{B}}"), CurveType: 3, BinID: 0 }, KEEP("bin holdings")),
      U("withdraw", "AMMWithdraw all (empties and deletes the AMM)", "A", { TransactionType: "AMMWithdraw", Flags: 131072, Asset: XRP, Asset2: iou("USB", "{{B}}"), CurveType: 3 }, KEEP("binned AMM: bin 0 withdraw can already delete the AMM")),
      U("binunauth", "MPTokenAuthorize: A drops the empty bin share holding", "A", { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{zeroMpt:A}}", Flags: 1 }, { ...KEEP("the bin share holding may already be gone"), okResults: [...KEEP("").okResults, "tecOBJECT_NOT_FOUND"] }),
      U("bindestroy", "AMMBinDestroy: remove the emptied bin 0", "A", { TransactionType: "AMMBinDestroy", Asset: XRP, Asset2: iou("USB", "{{B}}"), BinID: 0 }, KEEP("the bin may already be gone")),
      U("ammdelete", "AMMDelete: remove the emptied binned AMM", "A", { TransactionType: "AMMDelete", Asset: XRP, Asset2: iou("USB", "{{B}}"), CurveType: 3 }, { ...KEEP("destroying the last bin already removes the AMM"), okResults: [...KEEP("").okResults, "terNO_AMM"] }),
      lineBack("A", "B", "USB"),
      untrust("A", "B", "USB"),
      clearFlag("B", 8, "DefaultRipple"),
    ],
  },
  "amm-clawback": {
    currency: "USC",
    unwind: [
      U("withdraw", "AMMWithdraw all (empties and deletes the AMM)", "B", { TransactionType: "AMMWithdraw", Flags: 131072, Asset: iou("USC", "{{A}}"), Asset2: XRP }, KEEP("clawback AMM withdraw can already empty the AMM")),
      lineBack("B", "A", "USC"),
      untrust("B", "A", "USC"),
      clearFlag("A", 8, "DefaultRipple"),
    ],
  },
  // ---- derivatives ----
  "options-basic": { currency: "OPT" },
  "repo-lifecycle": { unwind: [mptBack("B"), unauth("B"), unauth("C"), destroy()] },
  "coupon-lifecycle": { unwind: [mptBack("B"), U("sdelete", "CouponScheduleDelete (after every holder has paid back)", "A", { TransactionType: "CouponScheduleDelete", MPTokenIssuanceID: "{{mpt}}" }, KEEP("a schedule with obligations cannot be deleted")), unauth("B"), destroy()] },
  "coupon-teardown": { unwind: [destroy()] },
  "perp-market": {
    unwind: [
      U("cancel-buy", "PerpOrderCancel of B's first order", "B", { TransactionType: "PerpOrderCancel", OfferSequence: "{{seqOf:buy}}" }, KEEP("the order was already filled or gone")),
      U("mwithdrawB", "MarginWithdraw all of B's margin", "B", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "{{margin:B}}" }, KEEP("an open position keeps margin")),
      U("mwithdrawA", "MarginWithdraw all of A's margin", "A", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "{{margin:A}}" }, KEEP("an open position keeps margin")),
      U("mdelete", "PerpMarketDelete", "A", { TransactionType: "PerpMarketDelete", MarketID: "{{obj:PerpMarket}}" }, KEEP("open interest")),
      U("mcloseB", "MarginWithdraw tfPerpDeleteAccount: close B's emptied margin account", "B", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "0", Flags: 262144 }, KEEP("a margin account with a position or cash left stays")),
      U("mcloseA", "MarginWithdraw tfPerpDeleteAccount: close A's emptied margin account", "A", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "0", Flags: 262144 }, KEEP("a margin account with a position or cash left stays")),
      U("exdelete", "PerpExchangeDelete", "A", { TransactionType: "PerpExchangeDelete", ExchangeID: "{{obj:PerpExchange}}" }, KEEP("exchange obligations")),
      U("odelete", "OracleDelete 1", "A", { TransactionType: "OracleDelete", OracleDocumentID: 1 }, KEEP("the market still points at the oracle")),
    ],
  },
  "perp-liquidation": {
    unwind: [
      U("mwithdrawC", "MarginWithdraw all of C's margin", "C", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "{{margin:C}}" }, KEEP("an open position keeps margin")),
      U("mwithdrawB", "MarginWithdraw all of B's margin", "B", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "{{margin:B}}" }, KEEP("a liquidated account keeps a margin record")),
      U("mwithdrawA", "MarginWithdraw all of A's cover", "A", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "{{margin:A}}" }, KEEP("exchange cover")),
      U("mdelete", "PerpMarketDelete", "A", { TransactionType: "PerpMarketDelete", MarketID: "{{obj:PerpMarket}}" }, KEEP("open interest")),
      U("mcloseC", "MarginWithdraw tfPerpDeleteAccount: close C's emptied margin account", "C", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "0", Flags: 262144 }, KEEP("a margin account with a position or cash left stays")),
      U("mcloseB", "MarginWithdraw tfPerpDeleteAccount: close B's emptied margin account", "B", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "0", Flags: 262144 }, KEEP("a margin account with a position or cash left stays")),
      U("mcloseA", "MarginWithdraw tfPerpDeleteAccount: close A's emptied margin account", "A", { TransactionType: "MarginWithdraw", ExchangeID: "{{obj:PerpExchange}}", Amount: "0", Flags: 262144 }, KEEP("a margin account with a position or cash left stays")),
      U("exdelete", "PerpExchangeDelete", "A", { TransactionType: "PerpExchangeDelete", ExchangeID: "{{obj:PerpExchange}}" }, KEEP("exchange obligations")),
      U("odelete", "OracleDelete 2", "A", { TransactionType: "OracleDelete", OracleDocumentID: 2 }, KEEP("the market still points at the oracle")),
    ],
  },
  "perp-teardown": { unwind: [U("odelete", "OracleDelete 3", "A", { TransactionType: "OracleDelete", OracleDocumentID: 3 })] },
  // ---- identity ----
  "oracle-lifecycle": { oracle: [1, 11] },
  // ---- accounts ----
  "beneficiary-basic": { unwind: [U("bclear", "BeneficiarySet with no beneficiary", "A", { TransactionType: "BeneficiarySet" }, KEEP("AlphaNet may keep the Beneficiary entry"))] },
  "offer-qualifiers": {
    currency: "OFQ",
    unwind: [
      U("cancel-aon", "OfferCancel (all or nothing offer)", "A", { TransactionType: "OfferCancel", OfferSequence: "{{seqOf:aon}}" }),
      U("cancel-post", "OfferCancel (post only offer)", "A", { TransactionType: "OfferCancel", OfferSequence: "{{seqOf:post}}" }),
    ],
  },
  "deep-freeze": { currency: "DFZ", unwind: [lineBack("B", "A", "DFZ"), lineBack("C", "A", "DFZ"), untrust("B", "A", "DFZ"), untrust("C", "A", "DFZ"), clearFlag("A", 8, "DefaultRipple")] },
  "cosign-proposal": {
    unwind: [
      U("pcancel", "TransactionProposalCancel", "A", { TransactionType: "TransactionProposalCancel", ProposalID: "{{obj:TransactionProposal}}" }),
      U("useticket", "AccountSet on the ticket (uses it up)", "A", { TransactionType: "AccountSet", Sequence: 0, TicketSequence: "{{ticketseq}}" }),
    ],
  },
  "cosign-cancel": { unwind: [U("useticket", "AccountSet on the ticket (uses it up)", "A", { TransactionType: "AccountSet", Sequence: 0, TicketSequence: "{{ticketseq}}" })] },
  "sponsor-prefunded": {
    unwind: [
      U("checkcancel", "CheckCancel", "B", { TransactionType: "CheckCancel", CheckID: "{{obj:Check}}" }),
      U("nodomain", "AccountSet clear Domain on B", "B", { TransactionType: "AccountSet", Domain: "" }),
      U("sdelete", "SponsorshipSet with tfDeleteObject: end the sponsorship", "A", { TransactionType: "SponsorshipSet", Sponsee: "{{B}}", Flags: 1048576 }, KEEP("AlphaNet may keep the Sponsorship entry")),
    ],
  },
};

const CREATE_TYPES = new Set(["AccountSet", "TrustSet", "MPTokenIssuanceCreate", "MPTokenAuthorize", "Payment", "CredentialCreate", "CredentialAccept", "PermissionedDomainSet", "VaultCreate", "VaultDeposit", "LoanBrokerSet", "LoanBrokerCoverDeposit", "OracleSet", "PerpExchangeSet", "PerpMarketSet", "MarginDeposit", "TicketCreate", "TokenIssuanceCreate", "OptionPairCreate", "OfferCreate", "PQKeySet"]);
const TEARDOWN = /(Delete|Destroy|Cancel|Burn)$|^(VaultWithdraw|LoanBrokerCoverWithdraw)$/;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function remap(o: any, p: Patch): any {
  if (Array.isArray(o)) return o.map((x) => remap(x, p));
  if (!o || typeof o !== "object") {
    if (p.cred && o === "4B5943") return p.cred;
    if (typeof o === "string" && p.redeemIn && /^\{\{T\+(\d+)\}\}$/.test(o)) return o;
    return o;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any = {};
  for (const [k, v] of Object.entries(o)) out[k] = remap(v, p);
  if (p.currency && typeof out.currency === "string" && out.currency !== "XRP" && /^[A-Z]{3}$/.test(out.currency) && typeof out.issuer === "string") out.currency = p.currency;
  if (p.oracle && out.OracleDocumentID === p.oracle[0]) out.OracleDocumentID = p.oracle[1];
  if (p.redeemIn && out.TransactionType === "VaultCreate" && out.VaultKind === 1 && typeof out.RedemptionDate === "string") out.RedemptionDate = `{{T+${p.redeemIn}}}`;
  return out;
}

/** The rail form of a recipe: ids made distinct, phases set, Unwind appended. Pure. */
export function railRecipe(card: AmendmentCard, recipe: Recipe): Recipe {
  const p = PATCHES[recipe.id] || {};
  const adds = new Set(card.adds || []);
  const base = recipe.steps.map((s) => ({ ...s, tx: remap(s.tx, p) as Record<string, unknown> }));
  // Phase: leading set up steps are Create, trailing teardown steps are Unwind, the rest is Use.
  let firstUse = base.findIndex((s) => adds.has(String(s.tx.TransactionType)) || !CREATE_TYPES.has(String(s.tx.TransactionType)));
  if (firstUse < 0) firstUse = Math.max(0, base.length - 1);
  let lastUse = base.length - 1;
  while (lastUse > firstUse && TEARDOWN.test(String(base[lastUse].tx.TransactionType)) && !(base[lastUse].expect && base[lastUse].expect !== "tesSUCCESS")) lastUse--;
  // Singletons that no transaction removes (or that an earlier, reset run already made): a repeat run reads tecDUPLICATE as "already there".
  // CredentialCreate/Accept share a type hex across a Continuations leftover or an incomplete Credentials delete; treat DUP as leftover so Lending/DEX do not cascade-skip.
  const DUP = new Set(["AMMCreate", "AMMBinCreate", "OptionPairCreate", "CredentialCreate", "CredentialAccept"]);
  for (const b of base) {
    if (!DUP.has(String(b.tx.TransactionType)) || b.okResults) continue;
    b.okResults =
      b.tx.TransactionType === "AMMBinCreate"
        ? ["tecDUPLICATE", "tecAMM_FAILED"]
        : b.tx.TransactionType === "CredentialAccept"
          ? ["tecDUPLICATE", "tecNO_ENTRY", "tecNO_PERMISSION"]
          : ["tecDUPLICATE"];
  }
  // asfAllowTrustLineClawback (16) can only be set on an empty owner dir and never cleared; the shared Clawback Issuer
  // keeps it from its first run, so a repeat run (with a line of an earlier set still on it) reads tecOWNERS as "already on".
  for (const b of base) if (b.tx.TransactionType === "AccountSet" && Number(b.tx.SetFlag) === 16 && !b.okResults) b.okResults = ["tecOWNERS"];
  const steps: StepTemplate[] = base.map((s, i) => ({ ...s, phase: s.phase || (i < firstUse ? "create" : i <= lastUse ? "use" : "unwind") }));
  for (const u of p.unwind || []) steps.push({ ...u, tx: remap(u.tx, p) as Record<string, unknown>, phase: "unwind" });
  return { ...recipe, freshWallets: false, steps };
}

export const PHASE_LABEL: Record<"create" | "use" | "unwind", string> = { create: "Create", use: "Use", unwind: "Unwind" };
