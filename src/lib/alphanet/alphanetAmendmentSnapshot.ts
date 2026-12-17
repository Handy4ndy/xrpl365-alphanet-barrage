/**
 * AlphaNet amendment SNAPSHOT (static, no live proxy).
 *
 * snapshotDate: the day this list was read from the AlphaNet node (feature RPC) and
 * https://pages.xrpl.foundation/alphanet-status/ (api/network). The Launchpad AlphaNet cards,
 * counts and the fix list read from here. How to update it each AlphaNet release is in
 * reset-recovery/alphanet-amendments-plan-20261205.md ("Updating the amendment snapshot").
 *
 * Refreshed 13 Dec 2026 from status api/network ∪ feature RPC (deploy 5f17c293).
 */
export const ALPHANET_AMENDMENT_SNAPSHOT = {
  snapshotDate: "2026-12-13",
  takenOn: "13 Dec 2026",
  node: "3.5.0-alphanet.3+5f17c29",
  networkId: 24100,
  source: "https://pages.xrpl.foundation/alphanet-status/",
  deploySha: "5f17c293ab9a84bf7057388e1e1af7321a7593e3",
  /** Enabled only on AlphaNet (each has a Launchpad card). */
  alphanetOnly: [
    "AMMCurves",
    "Beneficiary",
    "ConfidentialMPTKeyRotation",
    "ConfidentialTransfer",
    "ConfidentialTransferLattice",
    "ConfidentialVoting",
    "Cosign",
    "CouponPayments",
    "Firewall",
    "LoanCollateral",
    "MPTStructuredData",
    "ManagedVault",
    "OfferQualifiers",
    "OnChainManifests",
    "Options",
    "Passkey",
    "PerpetualFutures",
    "Quantum",
    "QuantumFalcon",
    "QuantumMLDSA65",
    "QuantumShrincs",
    "QuantumSphincs",
    "QuantumUOV",
    "Repo",
    "SmartContract",
    "SmartEscrow",
    "StructuredCredit",
    "Subscription",
    "TokenIssuance",
    "TokenPaychan",
    "VaultContinuousAccrual",
  ],
  /** Enabled on AlphaNet and already known from Devnet or Mainnet. */
  standard: [
    "AMMClawback",
    "BatchV1_1",
    "Credentials",
    "DID",
    "DeepFreeze",
    "DynamicMPT",
    "DynamicNFT",
    "LendingProtocol",
    "LendingProtocolV1_1",
    "LendingProtocolV1_2",
    "MPTokensV1",
    "MPTokensV2",
    "NFTokenMintOffer",
    "PermissionDelegationV1_1",
    "PermissionedDEX",
    "PermissionedDomains",
    "PriceOracle",
    "SingleAssetVault",
    "Sponsor",
    "TokenEscrow",
    "XChainBridge",
  ],
  /** Fix amendments (listed, no card). */
  fixes: [
    "fixAMMClawbackRounding",
    "fixAMMv1_2",
    "fixAMMv1_3",
    "fixBatchV1_2",
    "fixCleanup3_1_3",
    "fixCleanup3_2_0",
    "fixCleanup3_3_0",
    "fixCleanup3_4_0",
    "fixCleanup3_5_0",
    "fixCleanup3_6_0",
    "fixDirectoryLimit",
    "fixEmptyDID",
    "fixEnforceNFTokenTrustline",
    "fixEnforceNFTokenTrustlineV2",
    "fixFrozenLPTokenTransfer",
    "fixIncludeKeyletFields",
    "fixInnerObjTemplate2",
    "fixInvalidTxFlags",
    "fixMPTDeliveredAmount",
    "fixNFTokenPageLinks",
    "fixPayChanCancelAfter",
    "fixPreviousTxnID",
    "fixPriceOracleOrder",
    "fixReducedOffersV2",
    "fixRemoveNFTokenAutoTrustLine",
    "fixTokenEscrowV1",
    "fixTokenEscrowV1_1",
    "fixXChainRewardRounding",
  ],
  /** FEATURES cards on the status page that are not enabled yet (watch only). */
  watchOff: ["SmartAMM", "Destinationless"],
} as const;

export const ALPHANET_ENABLED_COUNT =
  ALPHANET_AMENDMENT_SNAPSHOT.alphanetOnly.length +
  ALPHANET_AMENDMENT_SNAPSHOT.standard.length +
  ALPHANET_AMENDMENT_SNAPSHOT.fixes.length;
