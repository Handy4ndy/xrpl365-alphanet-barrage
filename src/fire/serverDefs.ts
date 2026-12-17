import { XrplDefinitions } from "ripple-binary-codec";

/**
 * AlphaNet fields/TTs are ahead of stock xrpl.js codec defs
 * (VaultKind, SubscriptionDate, RedemptionDate, lending, …).
 * Always encode/sign with the node's server_definitions.
 */
export const SERVER_DEFS_TTS = new Set([
  "SponsorshipSet",
  "SponsorshipTransfer",
  "ConfidentialMPTConvert",
  "ConfidentialMPTMergeInbox",
  "ConfidentialMPTSend",
  "ConfidentialMPTConvertBack",
  "ConfidentialMPTClawback",
  "VaultCreate",
  "VaultSet",
  "VaultDeposit",
  "VaultWithdraw",
  "VaultClawback",
  "VaultDelete",
  "LoanBrokerSet",
  "LoanBrokerCoverDeposit",
  "LoanBrokerCoverWithdraw",
  "LoanBrokerDelete",
  "LoanSet",
  "LoanPay",
  "LoanManage",
  "LoanDelete",
]);

export function needsServerDefinitions(
  _txOrType?: string | Record<string, unknown>,
): boolean {
  return true;
}

/** server_definitions plus a re-bind so PermissionValue encodes (codec 2.8). */
export function xrplDefinitionsFromServer(result: unknown): XrplDefinitions {
  const defs = new XrplDefinitions(
    result as ConstructorParameters<typeof XrplDefinitions>[0],
  );
  defs.associateTypes({});
  return defs;
}

export function isUnknownCodecError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  if (name === "ValidationError") return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /Unknown TransactionType|Unknown field|Invalid field|ValidationError|missing field|cannot encode|BinaryError|fromParser|Unable to interpret|not defined in the definitions/i.test(
    msg,
  );
}
