import type { Recipe } from "./types";

/**
 * Wave 7 recipes: standard amendments and fixes on AlphaNet, each run end to end with throwaway
 * session wallets. Shapes were proven live on AlphaNet (NetworkID 24100) on 5 Dec 2026 by the
 * wave 7 scratch runner before they were wired here. Tokens are the same as in recipes.ts, plus
 *   {{nft}}   NFTokenID of the newest NFToken minted earlier in the run (from the tx metadata)
 */

const hex = (s: string) => Array.from(s).map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").toUpperCase();
const usd = (issuer: string, value: string) => ({ currency: "USD", issuer, value });
const mpt = (value: string) => ({ mpt_issuance_id: "{{mpt}}", value });
const KYC = hex("KYC");

/** 46 byte WASM module exporting escrow_finish() -> i32 that returns 1 (release). AlphaNet looks for "escrow_finish". */
export const FINISH_WASM = "0061736D01000000010501600001" + "7F" + "03020100" + "0711010D" + "657363726F775F66696E697368" + "0000" + "0A0601040041010B";

export const RECIPES7: Record<string, Recipe[]> = {
  DID: [
    {
      id: "did-lifecycle",
      title: "Publish, update and delete a DID",
      summary: "A publishes a DID with a URI and a data blob, updates the URI, then deletes the DID.",
      wallets: 1,
      steps: [
        { id: "set", label: "DIDSet with URI and Data", as: "A", tx: { TransactionType: "DIDSet", URI: hex("https://xrpl365.com/demo/did/demo"), Data: hex("alphanet demo attestation") }, note: "Creates one DID object owned by A (one owner reserve)." },
        { id: "update", label: "DIDSet with a new URI", as: "A", tx: { TransactionType: "DIDSet", URI: hex("https://xrpl365.com/demo/did/demo-v2") }, note: "Same object, new URI. Fields left out stay as they were." },
        { id: "delete", label: "DIDDelete", as: "A", tx: { TransactionType: "DIDDelete" }, note: "Removes the DID and frees the reserve." },
      ],
    },
  ],
  PriceOracle: [
    {
      id: "oracle-lifecycle",
      title: "Publish a price oracle, update it, delete it",
      summary: "A publishes an XRP/USD price, updates it with a later timestamp, then deletes the oracle.",
      wallets: 1,
      freshWallets: true,
      steps: [
        { id: "set", label: "OracleSet XRP/USD 0.74", as: "A", tx: { TransactionType: "OracleSet", OracleDocumentID: 1, Provider: hex("xrpdev"), AssetClass: hex("currency"), LastUpdateTime: "{{U+0}}", PriceDataSeries: [{ PriceData: { BaseAsset: "XRP", QuoteAsset: "USD", AssetPrice: "74", Scale: 2 } }] }, note: "LastUpdateTime is Unix time and must be within 300 seconds of the ledger close time." },
        { id: "update", label: "OracleSet XRP/USD 0.75", as: "A", waitSec: 4, tx: { TransactionType: "OracleSet", OracleDocumentID: 1, LastUpdateTime: "{{U+0}}", PriceDataSeries: [{ PriceData: { BaseAsset: "XRP", QuoteAsset: "USD", AssetPrice: "75", Scale: 2 } }] }, note: "An update must carry a newer LastUpdateTime than the stored one. Provider and AssetClass are left out on updates." },
        { id: "delete", label: "OracleDelete", as: "A", tx: { TransactionType: "OracleDelete", OracleDocumentID: 1 } },
      ],
    },
  ],
  Credentials: [
    {
      id: "credential-lifecycle",
      title: "Issue, accept and delete a credential",
      summary: "A issues a KYC credential to B, B accepts it, then A deletes it.",
      wallets: 2,
      steps: [
        { id: "create", label: "CredentialCreate KYC for B", as: "A", tx: { TransactionType: "CredentialCreate", Subject: "{{B}}", CredentialType: KYC, URI: hex("https://xrpl365.com/demo/kyc") }, note: "A pays the reserve until B accepts." },
        { id: "accept", label: "CredentialAccept by B", as: "B", tx: { TransactionType: "CredentialAccept", Issuer: "{{A}}", CredentialType: KYC }, note: "Accepting moves the reserve to B and makes the credential usable." },
        { id: "delete", label: "CredentialDelete by A", as: "A", tx: { TransactionType: "CredentialDelete", Subject: "{{B}}", CredentialType: KYC }, note: "The issuer or the subject can delete it at any time." },
      ],
    },
  ],
  PermissionedDomains: [
    {
      id: "domain-lifecycle",
      title: "A permissioned domain that accepts one credential",
      summary: "A issues a KYC credential to B, B accepts it, A creates a domain that accepts that credential, then deletes the domain.",
      wallets: 2,
      steps: [
        { id: "cred", label: "CredentialCreate KYC for B", as: "A", tx: { TransactionType: "CredentialCreate", Subject: "{{B}}", CredentialType: KYC } },
        { id: "accept", label: "CredentialAccept by B", as: "B", tx: { TransactionType: "CredentialAccept", Issuer: "{{A}}", CredentialType: KYC } },
        { id: "domain", label: "PermissionedDomainSet accepting KYC from A", as: "A", tx: { TransactionType: "PermissionedDomainSet", AcceptedCredentials: [{ Credential: { Issuer: "{{A}}", CredentialType: KYC } }] }, note: "Any account holding an accepted credential is a member. nothing else is needed to join." },
        { id: "delete", label: "PermissionedDomainDelete", as: "A", tx: { TransactionType: "PermissionedDomainDelete", DomainID: "{{obj:PermissionedDomain}}" } },
      ],
    },
  ],
  PermissionedDEX: [
    {
      id: "permissioned-offer",
      freshWallets: true,
      title: "Offers inside a permissioned domain",
      summary: "A runs a KYC domain. C (no credential) is refused a domain offer. B (credentialed) places one and cancels it.",
      wallets: 3,
      steps: [
        { id: "cred", label: "CredentialCreate KYC for B", as: "A", tx: { TransactionType: "CredentialCreate", Subject: "{{B}}", CredentialType: KYC } },
        { id: "accept", label: "CredentialAccept by B", as: "B", tx: { TransactionType: "CredentialAccept", Issuer: "{{A}}", CredentialType: KYC } },
        { id: "domain", label: "PermissionedDomainSet", as: "A", tx: { TransactionType: "PermissionedDomainSet", AcceptedCredentials: [{ Credential: { Issuer: "{{A}}", CredentialType: KYC } }] } },
        { id: "refused", label: "OfferCreate in the domain by C (no credential)", as: "C", expect: "tecNO_PERMISSION", tx: { TransactionType: "OfferCreate", DomainID: "{{obj:PermissionedDomain}}", TakerGets: "1000000", TakerPays: usd("{{A}}", "1") }, note: "C is not a member, so the ledger refuses the offer." },
        { id: "offer", label: "OfferCreate in the domain by B", as: "B", tx: { TransactionType: "OfferCreate", DomainID: "{{obj:PermissionedDomain}}", TakerGets: "1000000", TakerPays: usd("{{A}}", "1") }, note: "A domain offer only crosses other offers in the same domain." },
        { id: "cancel", label: "OfferCancel by B", as: "B", tx: { TransactionType: "OfferCancel", OfferSequence: "{{seq:OfferCreate}}" } },
      ],
    },
  ],
  PermissionDelegationV1_1: [
    {
      id: "delegate-payment",
      title: "Let B send payments for A, then revoke",
      summary: "A grants B the Payment permission. B sends 1 XRP from A's account, A revokes, and B's next attempt is refused.",
      wallets: 2,
      steps: [
        { id: "grant", label: "DelegateSet: B may send Payment", as: "A", tx: { TransactionType: "DelegateSet", Authorize: "{{B}}", Permissions: [{ Permission: { PermissionValue: 1 } }] }, note: "PermissionValue is the transaction type code plus one (Payment is 0, so 1)." },
        { id: "pay", label: "Payment from A, signed by B (Delegate)", as: "B", tx: { TransactionType: "Payment", Account: "{{A}}", Delegate: "{{B}}", Destination: "{{B}}", Amount: "1000000" }, note: "Account is A, the signature is B's. A pays the fee." },
        { id: "revoke", label: "DelegateSet with no permissions (revoke)", as: "A", tx: { TransactionType: "DelegateSet", Authorize: "{{B}}", Permissions: [] } },
        { id: "refused", label: "Payment from A by B after revoke", as: "B", expect: "terNO_DELEGATE_PERMISSION", tx: { TransactionType: "Payment", Account: "{{A}}", Delegate: "{{B}}", Destination: "{{B}}", Amount: "1000000" } },
      ],
    },
  ],
  DynamicNFT: [
    {
      id: "nft-modify",
      title: "Mint a mutable NFT and change its URI",
      summary: "A mints an NFT with the mutable flag, changes its URI with NFTokenModify, then burns it.",
      wallets: 1,
      steps: [
        { id: "mint", label: "NFTokenMint with tfMutable", as: "A", tx: { TransactionType: "NFTokenMint", NFTokenTaxon: 0, Flags: 24, URI: hex("https://xrpl365.com/demo/nft/1") }, note: "Flags 24 = tfTransferable (8) + tfMutable (16). Without tfMutable the URI can never change." },
        { id: "modify", label: "NFTokenModify with a new URI", as: "A", tx: { TransactionType: "NFTokenModify", NFTokenID: "{{nft}}", URI: hex("https://xrpl365.com/demo/nft/1-v2") } },
        { id: "burn", label: "NFTokenBurn", as: "A", tx: { TransactionType: "NFTokenBurn", NFTokenID: "{{nft}}" } },
      ],
    },
  ],
  NFTokenMintOffer: [
    {
      id: "nft-mint-offer",
      title: "Mint an NFT with a sell offer in one step",
      summary: "A mints an NFT and offers it to B for 1 XRP in the same transaction. B accepts and then burns it to show it owns it.",
      wallets: 2,
      steps: [
        { id: "mint", label: "NFTokenMint with Amount and Destination", as: "A", tx: { TransactionType: "NFTokenMint", NFTokenTaxon: 0, Flags: 8, Amount: "1000000", Destination: "{{B}}" }, note: "Amount creates the sell offer at mint time. Destination limits it to B." },
        { id: "accept", label: "NFTokenAcceptOffer by B", as: "B", tx: { TransactionType: "NFTokenAcceptOffer", NFTokenSellOffer: "{{obj:NFTokenOffer}}" } },
        { id: "burn", label: "NFTokenBurn by B (proof of ownership)", as: "B", tx: { TransactionType: "NFTokenBurn", NFTokenID: "{{nft}}" } },
      ],
    },
  ],
  MPTokensV1: [
    {
      id: "mpt-lifecycle",
      freshWallets: true,
      title: "Issue an MPT, pay, lock, claw back and destroy",
      summary: "A issues an MPT that can lock, transfer and claw back. B and C opt in, B receives 1000. A locks B (B's send to C fails), unlocks, B pays C, A claws back the rest, everyone opts out and A destroys the issuance.",
      wallets: 3,
      steps: [
        { id: "create", label: "MPTokenIssuanceCreate (lock, transfer, clawback)", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 98, AssetScale: 2, MaximumAmount: "100000000" }, note: "Flags 98 = tfMPTCanLock (2) + tfMPTCanTransfer (32) + tfMPTCanClawback (64)." },
        { id: "optin", label: "MPTokenAuthorize by B (opt in)", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "optinC", label: "MPTokenAuthorize by C (opt in)", as: "C", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "pay", label: "Payment of 1000 to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: mpt("1000") } },
        { id: "lock", label: "MPTokenIssuanceSet: lock B", as: "A", tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}", Holder: "{{B}}", Flags: 1 } },
        { id: "locked", label: "Payment of 10 to C while locked", as: "B", expect: "tecPATH_DRY", tx: { TransactionType: "Payment", Destination: "{{C}}", Amount: mpt("10") }, note: "A locked holder cannot send to other holders. AlphaNet reports it as tecPATH_DRY. Paying the issuer back is still allowed." },
        { id: "unlock", label: "MPTokenIssuanceSet: unlock B", as: "A", tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}", Holder: "{{B}}", Flags: 2 } },
        { id: "toC", label: "Payment of 10 to C after unlock", as: "B", tx: { TransactionType: "Payment", Destination: "{{C}}", Amount: mpt("10") } },
        { id: "back", label: "Payment of 10 from C back to A", as: "C", tx: { TransactionType: "Payment", Destination: "{{A}}", Amount: mpt("10") } },
        { id: "claw", label: "Clawback 990 from B", as: "A", tx: { TransactionType: "Clawback", Amount: mpt("990"), Holder: "{{B}}" } },
        { id: "optout", label: "MPTokenAuthorize by B (opt out)", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}", Flags: 1 }, note: "Only allowed with a zero balance." },
        { id: "optoutC", label: "MPTokenAuthorize by C (opt out)", as: "C", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}", Flags: 1 } },
        { id: "destroy", label: "MPTokenIssuanceDestroy", as: "A", tx: { TransactionType: "MPTokenIssuanceDestroy", MPTokenIssuanceID: "{{mpt}}" }, note: "Only allowed once no holder has a balance." },
      ],
    },
  ],
  DynamicMPT: [
    {
      id: "mpt-dynamic",
      freshWallets: true,
      title: "Change an MPT's capabilities and metadata after issuance",
      summary: "A issues a transferable MPT, later turns on locking and replaces the metadata, then locks B to show the new capability works.",
      wallets: 2,
      steps: [
        { id: "create", label: "MPTokenIssuanceCreate (transfer only)", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 32, AssetScale: 0, MaximumAmount: "1000000", MPTokenMetadata: hex('{"t":"DEMO","n":"v1"}') } },
        { id: "optin", label: "MPTokenAuthorize by B", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "nolock", label: "Lock B before the capability exists", as: "A", expect: "tecNO_PERMISSION", tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}", Holder: "{{B}}", Flags: 1 }, note: "The issuance was created without tfMPTCanLock." },
        { id: "canlock", label: "MPTokenIssuanceSet: turn on CanLock", as: "A", tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}", Flags: 4 }, note: "tfMPTSetCanLock (4). Capabilities stay changeable unless they were listed in ImmutableFlags at creation." },
        { id: "meta", label: "MPTokenIssuanceSet: new metadata", as: "A", tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}", MPTokenMetadata: hex('{"t":"DEMO","n":"v2"}') } },
        { id: "lock", label: "Lock B now that CanLock is on", as: "A", tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}", Holder: "{{B}}", Flags: 1 } },
      ],
    },
  ],
  MPTokensV2: [
    {
      id: "mpt-check",
      freshWallets: true,
      title: "Pay an MPT by check",
      summary: "A issues a transferable MPT and pays B 100. B writes a check for 50 to C, and C cashes it. Checks with MPT need MPTokensV2.",
      wallets: 3,
      steps: [
        { id: "create", label: "MPTokenIssuanceCreate (transfer)", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 32, AssetScale: 0, MaximumAmount: "1000000" } },
        { id: "optinB", label: "MPTokenAuthorize by B", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "optinC", label: "MPTokenAuthorize by C", as: "C", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "pay", label: "Payment of 100 to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: mpt("100") } },
        { id: "check", label: "CheckCreate by B: up to 50 to C", as: "B", tx: { TransactionType: "CheckCreate", Destination: "{{C}}", SendMax: mpt("50") }, note: "Without this amendment an MPT SendMax is refused at preflight." },
        { id: "cash", label: "CheckCash by C: 50", as: "C", tx: { TransactionType: "CheckCash", CheckID: "{{obj:Check}}", Amount: mpt("50") } },
      ],
    },
  ],
  DeepFreeze: [
    {
      id: "deep-freeze",
      freshWallets: true,
      title: "Deep freeze a trust line, then lift it",
      summary: "A issues USD to B and C, then deep freezes B's line: C's payment to B fails. A lifts the freeze and C pays B.",
      wallets: 3,
      steps: [
        { id: "ripple", label: "AccountSet DefaultRipple on A", as: "A", tx: { TransactionType: "AccountSet", SetFlag: 8 }, note: "Holder to holder payments ripple through the issuer, so A needs DefaultRipple before the lines exist." },
        { id: "trust", label: "TrustSet by B for USD(A)", as: "B", tx: { TransactionType: "TrustSet", LimitAmount: usd("{{A}}", "100000") } },
        { id: "trustC", label: "TrustSet by C for USD(A)", as: "C", tx: { TransactionType: "TrustSet", LimitAmount: usd("{{A}}", "100000") } },
        { id: "issue", label: "Payment of 100 USD to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: usd("{{A}}", "100") } },
        { id: "issueC", label: "Payment of 100 USD to C", as: "A", tx: { TransactionType: "Payment", Destination: "{{C}}", Amount: usd("{{A}}", "100") } },
        { id: "freeze", label: "TrustSet by A: freeze and deep freeze B", as: "A", tx: { TransactionType: "TrustSet", LimitAmount: usd("{{B}}", "0"), Flags: 5242880 }, note: "Flags 0x500000 = tfSetFreeze + tfSetDeepFreeze. Deep freeze needs a regular freeze too." },
        { id: "blocked", label: "Payment of 10 USD from C to B while deep frozen", as: "C", expect: "tecPATH_DRY", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: usd("{{A}}", "10") }, note: "A plain freeze would still let B receive from other holders. deep freeze blocks it. The issuer itself can still pay B." },
        { id: "unfreeze", label: "TrustSet by A: clear both freezes", as: "A", tx: { TransactionType: "TrustSet", LimitAmount: usd("{{B}}", "0"), Flags: 10485760 }, note: "Flags 0xA00000 = tfClearFreeze + tfClearDeepFreeze." },
        { id: "again", label: "Payment of 10 USD from C to B after lifting", as: "C", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: usd("{{A}}", "10") } },
      ],
    },
  ],
  TokenEscrow: [
    {
      id: "token-escrow",
      freshWallets: true,
      title: "Escrow USD tokens and release them",
      summary: "A lets its USD be locked, issues 100 USD to B, B escrows 10 USD for C with a short time lock, and C finishes it.",
      wallets: 3,
      steps: [
        { id: "lockflag", label: "AccountSet AllowTrustLineLocking on A", as: "A", tx: { TransactionType: "AccountSet", SetFlag: 17 }, note: "Without it a token escrow is tecNO_PERMISSION." },
        { id: "trustB", label: "TrustSet by B for USD(A)", as: "B", tx: { TransactionType: "TrustSet", LimitAmount: usd("{{A}}", "100000") } },
        { id: "trustC", label: "TrustSet by C for USD(A)", as: "C", tx: { TransactionType: "TrustSet", LimitAmount: usd("{{A}}", "100000") } },
        { id: "issue", label: "Payment of 100 USD to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: usd("{{A}}", "100") } },
        { id: "escrow", label: "EscrowCreate 10 USD to C, finish after 10 s", as: "B", tx: { TransactionType: "EscrowCreate", Destination: "{{C}}", Amount: usd("{{A}}", "10"), FinishAfter: "{{T+10}}", CancelAfter: "{{T+3600}}" }, note: "Token escrows must have a CancelAfter." },
        { id: "finish", label: "EscrowFinish by C", as: "C", waitSec: 15, tx: { TransactionType: "EscrowFinish", Owner: "{{B}}", OfferSequence: "{{seq:EscrowCreate}}" } },
      ],
    },
  ],
  AMMClawback: [
    {
      id: "amm-clawback",
      freshWallets: true,
      title: "Claw back USD from an AMM position",
      summary: "A issues clawback enabled USD to B. B opens an XRP/USD AMM, and A claws 10 USD back out of B's pool share.",
      wallets: 2,
      steps: [
        { id: "clawflag", label: "AccountSet AllowTrustLineClawback on A", as: "A", tx: { TransactionType: "AccountSet", SetFlag: 16 }, note: "Must be set before A has any trust lines." },
        { id: "ripple", label: "AccountSet DefaultRipple on A", as: "A", tx: { TransactionType: "AccountSet", SetFlag: 8 }, note: "Without it AMMCreate is terNO_RIPPLE." },
        { id: "trust", label: "TrustSet by B for USD(A)", as: "B", tx: { TransactionType: "TrustSet", LimitAmount: usd("{{A}}", "100000") } },
        { id: "issue", label: "Payment of 100 USD to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: usd("{{A}}", "100") } },
        { id: "amm", label: "AMMCreate 10 XRP / 50 USD by B", as: "B", tx: { TransactionType: "AMMCreate", Amount: "10000000", Amount2: usd("{{A}}", "50"), TradingFee: 0 }, note: "The fee is one owner reserve increment." },
        { id: "claw", label: "AMMClawback 10 USD from B's share", as: "A", tx: { TransactionType: "AMMClawback", Holder: "{{B}}", Asset: { currency: "USD", issuer: "{{A}}" }, Asset2: { currency: "XRP" }, Amount: usd("{{A}}", "10") }, note: "B's LP tokens shrink. the paired XRP goes back to B." },
      ],
    },
  ],
  SingleAssetVault: [
    {
      id: "vault-basic",
      title: "An XRP vault: deposit, update, withdraw, delete",
      summary: "A creates an open XRP vault, deposits 5 XRP for shares, sets a data note, withdraws everything and deletes the vault.",
      wallets: 1,
      steps: [
        { id: "create", label: "VaultCreate (XRP)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" } }, note: "Creates the vault and its share MPT." },
        { id: "deposit", label: "VaultDeposit 5 XRP", as: "A", tx: { TransactionType: "VaultDeposit", VaultID: "{{obj:Vault}}", Amount: "5000000" } },
        { id: "set", label: "VaultSet Data", as: "A", tx: { TransactionType: "VaultSet", VaultID: "{{obj:Vault}}", Data: hex("demo vault") } },
        { id: "withdraw", label: "VaultWithdraw 5 XRP", as: "A", tx: { TransactionType: "VaultWithdraw", VaultID: "{{obj:Vault}}", Amount: "5000000" } },
        { id: "delete", label: "VaultDelete", as: "A", tx: { TransactionType: "VaultDelete", VaultID: "{{obj:Vault}}" }, note: "Only an empty vault can be deleted." },
      ],
    },
  ],
  Sponsor: [
    {
      id: "sponsor-prefunded",
      freshWallets: true,
      title: "A pre-funds fees and reserve for B",
      summary: "A funds a sponsorship for B. B sends an AccountSet whose fee A pays, writes a check and moves its reserve to A, then ends that sponsorship.",
      wallets: 2,
      steps: [
        { id: "fund", label: "SponsorshipSet: 1 XRP of fees and 2 objects for B", as: "A", tx: { TransactionType: "SponsorshipSet", Sponsee: "{{B}}", FeeAmountDelta: "1000000", RemainingOwnerCountDelta: 2 }, note: "Pre-funded, so B's sponsored transactions need no signature from A." },
        { id: "fee", label: "AccountSet by B, fee paid by A", as: "B", tx: { TransactionType: "AccountSet", Domain: hex("sponsored.example"), Sponsor: "{{A}}", SponsorFlags: 1 }, note: "SponsorFlags 1 = fee sponsored. the fee comes out of the sponsorship." },
        { id: "check", label: "CheckCreate by B (unsponsored)", as: "B", tx: { TransactionType: "CheckCreate", Destination: "{{A}}", SendMax: "1000000" }, note: "Checks, escrows, channels, MPTs, trust lines, credentials and a few more can be sponsored. tickets cannot (tecNO_PERMISSION)." },
        { id: "transfer", label: "SponsorshipTransfer: A takes the check's reserve", as: "B", tx: { TransactionType: "SponsorshipTransfer", Flags: 131072, ObjectID: "{{obj:Check}}", Sponsor: "{{A}}", SponsorFlags: 2 }, note: "Flags 0x20000 = tfSponsorshipCreate. SponsorFlags 2 = reserve sponsored, drawn from the pre-funded object count." },
        { id: "end", label: "SponsorshipTransfer: end it", as: "B", tx: { TransactionType: "SponsorshipTransfer", Flags: 65536, ObjectID: "{{obj:Check}}" }, note: "Flags 0x10000 = tfSponsorshipEnd. the reserve goes back to B." },
      ],
    },
  ],
  BatchV1_1: [
    {
      id: "batch-all-or-nothing",
      title: "Two payments in one all or nothing Batch",
      summary: "A wraps two 1 XRP payments to B in one Batch with all or nothing mode.",
      wallets: 2,
      steps: [
        { id: "batch", label: "Batch (tfAllOrNothing) with two Payments", as: "A", tx: { TransactionType: "Batch", Flags: 65536, RawTransactions: [{ RawTransaction: { TransactionType: "Payment", Account: "{{A}}", Destination: "{{B}}", Amount: "1000000" } }, { RawTransaction: { TransactionType: "Payment", Account: "{{A}}", Destination: "{{B}}", Amount: "1000000" } }] }, note: "Inner transactions carry tfInnerBatchTxn, Fee 0 and no signature. the outer pays for all of them." },
      ],
    },
  ],
  SmartEscrow: [
    {
      id: "smart-escrow",
      title: "An escrow released by a WASM program",
      summary: "A escrows 1 XRP to B with a 46 byte WASM escrow_finish() that returns 1 (release). B finishes it with a gas allowance.",
      wallets: 2,
      steps: [
        { id: "create", label: "EscrowCreate with Bytecode", as: "A", tx: { TransactionType: "EscrowCreate", Fee: "2000", Destination: "{{B}}", Amount: "1000000", Bytecode: FINISH_WASM, CancelAfter: "{{T+3600}}" }, note: "Bytecode needs a CancelAfter. The fee adds 9 base fees plus 5 drops per byte, so the recipe sets Fee 2000." },
        { id: "finish", label: "EscrowFinish by B, Gas 100000", as: "B", tx: { TransactionType: "EscrowFinish", Fee: "101000", Owner: "{{A}}", OfferSequence: "{{seq:EscrowCreate}}", Gas: 100000 }, note: "The fee covers the Gas allowance at 1 drop per gas. escrow_finish() returning 1 releases. 0 or less would be tecBYTECODE_REJECTED. A module whose export is named anything else is temINVALID_BYTECODE at EscrowCreate." },
      ],
    },
  ],
};
