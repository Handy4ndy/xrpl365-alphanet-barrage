/**
 * Wave 7: the AlphaNet Launchpad groups its amendment cards into families. Each family has an overview and an
 * ordered list of member amendments (a sensible teaching order). The family rail runs the members' recipes
 * (transaction sets) one after another in this order. Bonus rules stay per amendment and are unchanged.
 */
export type FamilyDef = {
  id: string;
  title: string;
  blurb: string;
  overview: string[];
  /** Amendment card ids in teaching order. */
  members: string[];
};

export const FAMILIES: FamilyDef[] = [
  {
    id: "lending",
    title: "Lending",
    blurb: "Vault accounting, loan brokers, loans, collateral and loan transfers.",
    overview: [
      "The Lending Protocol lets a vault owner run a loan broker on top of a vault: depositors fund the vault, the broker posts first loss cover and lends to borrowers, and borrowers repay over time.",
      "The rail follows the money: vault accounting and fees first, then the full broker and loan lifecycle (impair, repay, delete, teardown), the V1_1 vault phases, the V1_2 private brokers, collateral, and finally moving a loan between brokers. Each set creates and tears down its own vaults, so a failed set never blocks the next one.",
    ],
    members: ["VaultContinuousAccrual", "LendingProtocol", "LendingProtocolV1_1", "LendingProtocolV1_2", "LoanCollateral", "StructuredCredit"],
  },
  {
    id: "vaults",
    title: "Vaults",
    blurb: "Single asset vaults and vaults run by a manager.",
    overview: [
      "A vault pools one asset and issues share tokens to depositors. A managed vault adds a manager who trades into a mandate, a valuer who marks positions and a guardian who can veto changes.",
      "The rail starts with the plain vault lifecycle, then appoints a manager, trades, marks, posts cover and retires the manager.",
    ],
    members: ["SingleAssetVault", "ManagedVault"],
  },
  {
    id: "confidential",
    title: "Confidential",
    blurb: "Hidden MPT balances, key rotation, confidential voting, and lattice (Lether).",
    overview: [
      "Confidential transfers keep MPT balances and amounts encrypted on ledger, with zero knowledge proofs built in your browser. Keys never leave the tab.",
      "The rail runs the classic EC transfer flow, key rotation, and voting. ConfidentialTransferLattice (Lether) is ON on AlphaNet. browser lattice proofs land with a WASM port.",
    ],
    members: ["ConfidentialTransfer", "ConfidentialMPTKeyRotation", "ConfidentialVoting", "ConfidentialTransferLattice"],
  },
  {
    id: "mpts",
    title: "MPTs",
    blurb: "Multi purpose tokens: lifecycle, dynamic flags, checks, structured data and token issuance.",
    overview: [
      "Multi purpose tokens are fungible tokens held in per holder entries instead of trust lines, with capabilities chosen by the issuer.",
      "The rail goes from the basic lifecycle to changing an issuance after creation, then MPTs in checks, structured metadata and TokenIssuance tokens.",
    ],
    members: ["MPTokensV1", "DynamicMPT", "MPTokensV2", "MPTStructuredData", "TokenIssuance"],
  },
  {
    id: "quantum",
    title: "Quantum signing",
    blurb: "ML-DSA-44, UOV, Falcon, ML-DSA-65, Sphincs and SHRINCS post quantum keys, and passkeys.",
    overview: [
      "AlphaNet accounts can sign with post quantum keys (ML-DSA-44, UOV, Falcon, ML-DSA-65, Sphincs. SHRINCS card tracks validator keys) and with passkeys. These recipes use their own brand new wallets of the key type they demonstrate.",
      "The rail runs ML-DSA-44 first, then UOV (PQKeySet), Falcon, ML-DSA-65, Sphincs, then passkeys. SHRINCS waits on browser WASM.",
    ],
    members: ["Quantum", "QuantumUOV", "QuantumFalcon", "QuantumMLDSA65", "QuantumSphincs", "QuantumShrincs", "Passkey"],
  },
  {
    id: "permissions",
    title: "Permissions",
    blurb: "Delegation, credentials, permissioned domains and DEX, and the firewall.",
    overview: [
      "These amendments control who may do what: credentials prove an attribute, permissioned domains turn credentials into membership, the permissioned DEX trades inside a domain, delegation lets another account send for you, and the firewall makes a counterparty co-approve.",
      "The rail builds up from credentials to domains to the DEX, then delegation, and ends with the guarded firewall set, which needs a tick to confirm it locks a throwaway wallet.",
    ],
    members: ["Credentials", "PermissionedDomains", "PermissionedDEX", "PermissionDelegationV1_1", "Firewall"],
  },
  {
    id: "escrow",
    title: "Escrow and channels",
    blurb: "Token escrows, WASM smart escrows and token payment channels.",
    overview: [
      "Escrows hold value until a condition is met, and payment channels stream claims off ledger. On AlphaNet both can hold tokens, and escrows can be released by WASM code.",
      "The rail goes from a token escrow to a smart escrow with code, then token payment channels with issuer clawback.",
    ],
    members: ["TokenEscrow", "SmartEscrow", "TokenPaychan"],
  },
  {
    id: "amm",
    title: "AMM",
    blurb: "Pool curves and issuer clawback from pools.",
    overview: [
      "AlphaNet adds new AMM curve types and lets issuers claw their token back out of liquidity pools.",
      "The rail runs the curve recipes first, then the clawback set.",
    ],
    members: ["AMMCurves", "AMMClawback"],
  },
  {
    id: "derivatives",
    title: "Derivatives",
    blurb: "Options, repos, coupons and perpetual futures.",
    overview: [
      "AlphaNet native financial instruments: options, repurchase agreements, coupon bonds and perpetual futures markets.",
      "The rail runs the simpler instruments first (options, repo, coupons) and ends with the perpetual futures exchange.",
    ],
    members: ["Options", "Repo", "CouponPayments", "PerpetualFutures"],
  },
  {
    id: "nfts",
    title: "NFTs",
    blurb: "Mint and list in one step, and mutable NFTs.",
    overview: [
      "Two NFT amendments: minting with a sell offer in the same transaction, and mutable NFTs whose URI can change.",
      "The rail mints with an offer first, then modifies a dynamic NFT.",
    ],
    members: ["NFTokenMintOffer", "DynamicNFT"],
  },
  {
    id: "contracts",
    title: "Contracts",
    blurb: "Deployable WASM smart contracts.",
    overview: ["Smart contracts add deployable WASM code with its own gas, calls and a lifecycle. The rail deploys, calls, modifies and deletes a tiny contract."],
    members: ["SmartContract"],
  },
  {
    id: "identity",
    title: "Identity and data",
    blurb: "DIDs, price oracles and validator manifests.",
    overview: [
      "On ledger identity and data: a DID document, price feeds from oracles, and validator manifests.",
      "The rail publishes a DID, then an oracle. On chain manifests are an explainer step that the rail skips, because they cannot be submitted from the portal.",
    ],
    members: ["DID", "PriceOracle", "OnChainManifests"],
  },
  {
    id: "accounts",
    title: "Accounts and payments",
    blurb: "Beneficiaries, subscriptions, offers, freezing, proposals, sponsorship and batches.",
    overview: [
      "Account level features and payments: a beneficiary for account deletion, recurring subscriptions, offer flag qualifiers, deep freezing of trust lines, on ledger co-sign proposals, sponsored fees and reserves, and batched transactions.",
      "The rail runs the single account features first, then the multi party ones (proposals, sponsorship, batch).",
    ],
    members: ["Beneficiary", "Subscription", "OfferQualifiers", "DeepFreeze", "Cosign", "Sponsor", "BatchV1_1"],
  },
];

export const FAMILY_OF: Record<string, string> = Object.fromEntries(FAMILIES.flatMap((f) => f.members.map((m) => [m, f.id])));
