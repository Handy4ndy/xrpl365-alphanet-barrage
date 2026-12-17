/**
 * Core Barrage step order (founder Lab stitch). Internal block ids map to
 * CORE_AREA_LABEL in areas.ts for user-facing Reel / UI copy.
 */
import type { FireRole } from "./sign";

export type BarrageBlock =
  | "setup"
  | "beginner-payment"
  | "beginner-escrow"
  | "beginner-iou"
  | "beginner-dex"
  | "beginner-nft"
  | "beginner-observe"
  | "adv-identity"
  | "adv-mpt"
  | "adv-token-escrow"
  | "adv-vault"
  | "adv-lending"
  | "adv-gate"
  | "alpha";

export type BarrageStepKind = "tx" | "rpc";

export type BarrageStep = {
  id: string;
  /** Pathway step(s) this comes from. */
  source: string;
  block: BarrageBlock;
  kind: BarrageStepKind;
  /** Transaction type, or the RPC command for kind "rpc". */
  txType: string;
  title: string;
  /** Signing account (RPC steps: the account looked up). Core O/H/T; Alpha rails A/B/C/D. */
  role: FireRole | string;
  /** Runs once its time gate opens, while later steps keep going. */
  deferred?: boolean;
  /** Only on the first lap of a lane (account funding). */
  firstLapOnly?: boolean;
  /** Amendment that must be enabled on the node (null: core or retired-always-on). */
  amendment?: string | null;
};

export const BARRAGE_STEPS: BarrageStep[] = [
  { id: "xp-4", source: "xp-4-payment", block: "beginner-payment", kind: "tx", txType: "Payment", title: "Payment 25 XRP Owner to Holder", role: "O", firstLapOnly: true },
  { id: "fund-t", source: "adv-w-2 / adv-w-3", block: "beginner-payment", kind: "tx", txType: "Payment", title: "Payment 10 XRP Owner to Issuer", role: "O", firstLapOnly: true },
  { id: "esc-1", source: "esc-1-time", block: "beginner-escrow", kind: "tx", txType: "EscrowCreate", title: "EscrowCreate timed (cancel target)", role: "O" },
  { id: "esc-2", source: "esc-2-condition", block: "beginner-escrow", kind: "tx", txType: "EscrowCreate", title: "EscrowCreate conditional", role: "O" },
  { id: "esc-3", source: "esc-3-finish", block: "beginner-escrow", kind: "tx", txType: "EscrowFinish", title: "EscrowFinish conditional (Holder)", role: "H" },
  { id: "esc-4", source: "esc-4-cancel", block: "beginner-escrow", kind: "tx", txType: "EscrowCancel", title: "EscrowCancel after CancelAfter", role: "O", deferred: true },
  { id: "iou-3", source: "iou-3-default-ripple", block: "beginner-iou", kind: "tx", txType: "AccountSet", title: "AccountSet DefaultRipple + Domain", role: "T" },
  { id: "iou-4", source: "iou-4-trustset", block: "beginner-iou", kind: "tx", txType: "TrustSet", title: "TrustSet Holder to Issuer (FOO)", role: "H" },
  { id: "iou-5", source: "iou-5-iou-pay", block: "beginner-iou", kind: "tx", txType: "Payment", title: "Payment 10 FOO Issuer to Holder", role: "T" },
  { id: "dex-1", source: "dex-1-create", block: "beginner-dex", kind: "tx", txType: "OfferCreate", title: "OfferCreate standing", role: "O" },
  { id: "dex-2", source: "dex-2-expire", block: "beginner-dex", kind: "tx", txType: "OfferCreate", title: "OfferCreate with Expiration", role: "O" },
  { id: "dex-3", source: "dex-3-sell", block: "beginner-dex", kind: "tx", txType: "OfferCreate", title: "OfferCreate tfSell", role: "O" },
  { id: "dex-4", source: "dex-4-cancel", block: "beginner-dex", kind: "tx", txType: "OfferCancel", title: "OfferCancel (standing offer)", role: "O" },
  { id: "nft-1", source: "nft-1-mint", block: "beginner-nft", kind: "tx", txType: "NFTokenMint", title: "NFTokenMint (burnable, transferable, mutable)", role: "O" },
  { id: "nft-2", source: "nft-2-offer", block: "beginner-nft", kind: "tx", txType: "NFTokenCreateOffer", title: "NFTokenCreateOffer giveaway to Holder", role: "O" },
  { id: "nft-3", source: "nft-3-accept", block: "beginner-nft", kind: "tx", txType: "NFTokenAcceptOffer", title: "NFTokenAcceptOffer (Holder)", role: "H" },
  { id: "nft-4", source: "nft-4-burn", block: "beginner-nft", kind: "tx", txType: "NFTokenBurn", title: "NFTokenBurn (Holder)", role: "H" },
  { id: "rpc-1", source: "rpc-1-info", block: "beginner-observe", kind: "rpc", txType: "account_info", title: "account_info Holder", role: "H" },
  { id: "rpc-2", source: "rpc-2-lines", block: "beginner-observe", kind: "rpc", txType: "account_lines", title: "account_lines Holder", role: "H" },
  { id: "adv-id-1", source: "adv-id-1", block: "adv-identity", kind: "tx", txType: "CredentialCreate", title: "CredentialCreate Owner to Holder", role: "O", amendment: "Credentials" },
  { id: "adv-id-2", source: "adv-id-2", block: "adv-identity", kind: "tx", txType: "CredentialAccept", title: "CredentialAccept (Holder)", role: "H", amendment: "Credentials" },
  { id: "adv-id-3", source: "adv-id-3", block: "adv-identity", kind: "tx", txType: "PermissionedDomainSet", title: "PermissionedDomainSet", role: "O", amendment: "PermissionedDomains" },
  { id: "adv-mpt-1", source: "adv-mpt-1", block: "adv-mpt", kind: "tx", txType: "MPTokenIssuanceCreate", title: "MPTokenIssuanceCreate (flags 120)", role: "O", amendment: "MPTokensV1" },
  { id: "adv-mpt-2", source: "adv-mpt-2", block: "adv-mpt", kind: "tx", txType: "MPTokenIssuanceSet", title: "MPTokenIssuanceSet CanLock", role: "O", amendment: "DynamicMPT" },
  { id: "adv-mpt-3", source: "adv-mpt-3", block: "adv-mpt", kind: "tx", txType: "MPTokenAuthorize", title: "MPTokenAuthorize (Holder)", role: "H", amendment: "MPTokensV1" },
  { id: "adv-mpt-4", source: "adv-mpt-4", block: "adv-mpt", kind: "tx", txType: "Payment", title: "Payment 50 MPT Owner to Holder", role: "O", amendment: "MPTokensV1" },
  { id: "adv-mpt-5", source: "adv-mpt-5", block: "adv-mpt", kind: "tx", txType: "Clawback", title: "Clawback 10 MPT", role: "O", amendment: "MPTokensV1" },
  { id: "adv-te-1", source: "adv-te-1", block: "adv-token-escrow", kind: "tx", txType: "EscrowCreate", title: "EscrowCreate MPT (finish target)", role: "H", amendment: "TokenEscrow" },
  { id: "adv-te-2", source: "adv-te-2", block: "adv-token-escrow", kind: "tx", txType: "EscrowCreate", title: "EscrowCreate MPT (cancel target)", role: "H", amendment: "TokenEscrow" },
  { id: "adv-te-3", source: "adv-te-3", block: "adv-token-escrow", kind: "tx", txType: "EscrowCreate", title: "EscrowCreate MPT conditional", role: "H", amendment: "TokenEscrow" },
  { id: "adv-te-4", source: "adv-te-4", block: "adv-token-escrow", kind: "tx", txType: "EscrowFinish", title: "EscrowFinish MPT conditional (Owner)", role: "O", amendment: "TokenEscrow" },
  { id: "adv-te-5", source: "adv-te-5", block: "adv-token-escrow", kind: "tx", txType: "EscrowFinish", title: "EscrowFinish MPT timed (Owner)", role: "O", deferred: true, amendment: "TokenEscrow" },
  { id: "adv-te-6", source: "adv-te-6", block: "adv-token-escrow", kind: "tx", txType: "EscrowCancel", title: "EscrowCancel MPT after CancelAfter", role: "H", deferred: true, amendment: "TokenEscrow" },
  { id: "adv-mpt-top", source: "bridge (report section 3)", block: "adv-token-escrow", kind: "tx", txType: "Payment", title: "Payment 40 MPT top-up to Holder", role: "O", amendment: "MPTokensV1" },
  { id: "adv-v-1", source: "adv-v-1", block: "adv-vault", kind: "tx", txType: "VaultCreate", title: "VaultCreate private, DomainID", role: "O", amendment: "SingleAssetVault" },
  { id: "adv-v-2", source: "adv-v-2", block: "adv-vault", kind: "tx", txType: "VaultDeposit", title: "VaultDeposit 20 MPT (Holder)", role: "H", amendment: "SingleAssetVault" },
  { id: "adv-v-3", source: "adv-v-3", block: "adv-vault", kind: "tx", txType: "VaultSet", title: "VaultSet AssetsMaximum", role: "O", amendment: "SingleAssetVault" },
  { id: "adv-v-4", source: "adv-v-4", block: "adv-vault", kind: "tx", txType: "VaultWithdraw", title: "VaultWithdraw 2 MPT (Holder)", role: "H", amendment: "SingleAssetVault" },
  // Core adv-lending removed: Alpha Lending family covers LoanBroker/LoanSet/Pay/Delete with full variants.
  { id: "adv-id-4", source: "adv-id-4", block: "adv-gate", kind: "tx", txType: "AccountSet", title: "AccountSet DepositAuth (Owner)", role: "O" },
  { id: "adv-id-5", source: "adv-id-5", block: "adv-gate", kind: "tx", txType: "DepositPreauth", title: "DepositPreauth credentials", role: "O", amendment: "Credentials" },
  { id: "adv-id-6", source: "adv-id-6", block: "adv-gate", kind: "tx", txType: "Payment", title: "Payment 1 XRP gated by credential", role: "H", amendment: "Credentials" },
];

export function stepById(id: string): BarrageStep | undefined {
  return BARRAGE_STEPS.find((s) => s.id === id);
}

export function txStepCount(firstLap: boolean): number {
  return BARRAGE_STEPS.filter((s) => s.kind === "tx" && (firstLap || !s.firstLapOnly)).length;
}
