/**
 * AlphaNet-validated Batch inner allowlist (live smoke 2026-12-16).
 * Pauses / waitSec / expected failures / Vault* / Loan* never batch.
 */
export const TF_INNER_BATCH = 0x40000000;
export const TF_BATCH_ALL_OR_NOTHING = 65536;
export const BATCH_MAX_INNERS = 8;

/** TTs proven as Batch inners on AlphaNet (tesSUCCESS + ParentBatchID rows). */
export const BATCH_ALLOWED_TTS = new Set([
  "Payment",
  "AccountSet",
  "TicketCreate",
  "TrustSet",
  "OfferCreate",
  "MPTokenIssuanceSet",
]);

/** Explicitly unsafe / unvalidated as inners for Barrage Fire. */
export const BATCH_FORBIDDEN_TTS = new Set([
  "Batch",
  "VaultCreate",
  "VaultDeposit",
  "VaultWithdraw",
  "VaultDelete",
  "VaultSet",
  "VaultClawback",
  "LoanBrokerSet",
  "LoanBrokerCoverDeposit",
  "LoanBrokerCoverWithdraw",
  "LoanBrokerDelete",
  "LoanSet",
  "LoanPay",
  "LoanManage",
  "LoanDelete",
  "LoanTransfer",
  "PQKeySet",
]);

export function isBatchAllowedTt(tt: string): boolean {
  if (BATCH_FORBIDDEN_TTS.has(tt)) return false;
  return BATCH_ALLOWED_TTS.has(tt);
}

/** Payment Destination must differ from Account (self-pay → temINVALID_INNER_BATCH). */
export function isBatchablePayment(tx: Record<string, unknown>): boolean {
  const dest = String(tx.Destination || "");
  if (!dest) return false;
  const acct = String(tx.Account || "");
  // Account may be filled later from the signer; only reject when both are set and equal.
  if (acct && dest === acct) return false;
  return true;
}

export type BatchGateReason =
  | "ok"
  | "tt"
  | "wait"
  | "expect"
  | "cosign"
  | "conf"
  | "payment-self"
  | "delegate"
  | "forbidden";

export function batchGate(
  tt: string,
  tx: Record<string, unknown>,
  opts: { waitSec?: number; expected?: string; cosignBy?: string; conf?: unknown; fromAccount?: string },
): BatchGateReason {
  if (opts.waitSec && opts.waitSec > 0) return "wait";
  if (opts.expected && opts.expected !== "tesSUCCESS") return "expect";
  if (opts.cosignBy) return "cosign";
  if (opts.conf) return "conf";
  if (opts.fromAccount) return "delegate";
  if (BATCH_FORBIDDEN_TTS.has(tt)) return "forbidden";
  if (!BATCH_ALLOWED_TTS.has(tt)) return "tt";
  if (tt === "Payment" && !isBatchablePayment(tx)) return "payment-self";
  return "ok";
}
