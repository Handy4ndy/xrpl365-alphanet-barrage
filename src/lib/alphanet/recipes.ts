import type { Recipe } from "./types";
import { RECIPES7 } from "./recipes7";
import { RECIPES8, EXTRA8 } from "./recipes8";

/**
 * Submit recipes for AlphaNet-only amendments. Every shape below was accepted by the live AlphaNet
 * node (NetworkID 24100) in the 5 Dec 2026 submission campaign. Tokens resolved at run time:
 *   {{A}} {{B}} {{C}}   session wallet addresses
 *   {{T+N}}             ripple time now plus N seconds (number)
 *   {{U+N}}             unix time now plus N seconds (number)
 *   {{obj:Type}}        LedgerIndex of the newest ledger object of that type created earlier in the run
 *   {{mpt}}             MPTokenIssuanceID of the newest MPT issuance created earlier in the run
 *   {{field:Type.F}}    field F of the newest ledger object of that type created earlier in the run
 *   {{seq:Type}}        Sequence of the newest earlier transaction of that type
 *   {{ticketseq}}       TicketSequence of the newest ticket created earlier in the run
 *   {{p256}} {{rand16}} browser generated P-256 passkey public key (0xF6 prefix) and 16 random bytes
 */

/** 38 byte WASM module: one function hello() -> i32 returning 0, exported as "hello". */
const HELLO_WASM = "0061736D01000000010501600001" + "7F" + "03020100" + "0709010568656C6C6F0000" + "0A0601040041000B";

const mptCreate = {
  Flags: 32,
  AssetScale: 6,
  MaximumAmount: "1000000000000",
};

export const RECIPES: Record<string, Recipe[]> = {
  // Wave 7: standard amendment and fix cards (recipes7.ts).
  ...RECIPES7,
  ...RECIPES8,
  Firewall: [
    {
      id: "firewall-guarded",
      title: "Firewall a throwaway wallet, then pay through it",
      summary:
        "Fresh wallet A gets a firewall with B as counterparty and C as backup. A payment to stranger D is blocked, the backup still gets paid, B co-signs a preauthorization for D, D can then be paid, and B co-signs the delete.",
      wallets: 4,
      freshWallets: true,
      warning:
        "This locks wallet A: once the firewall exists, A can only pay its backup or destinations the counterparty co-signs. Four new throwaway AlphaNet wallets are generated for this run only (never your Step or Lab wallets) and the keys stay in this tab.",
      steps: [
        { id: "create", label: "FirewallSet: counterparty B, backup C, MaxFee 1 XRP", as: "A", tx: { TransactionType: "FirewallSet", Counterparty: "{{B}}", Backup: "{{C}}", MaxFee: "1000000" }, note: "Creating also preauthorizes the backup." },
        { id: "blocked", label: "Payment A to stranger D (expected to be blocked)", as: "A", expect: "tefFIREWALL_BLOCK", tx: { TransactionType: "Payment", Destination: "{{D}}", Amount: "1000000" }, note: "tefFIREWALL_BLOCK is the firewall working. nothing is charged." },
        { id: "backup", label: "Payment A to backup C", as: "A", tx: { TransactionType: "Payment", Destination: "{{C}}", Amount: "1000000" } },
        { id: "preauth", label: "WithdrawPreauth for D, co-signed by B", as: "A", cosignBy: "B", tx: { TransactionType: "WithdrawPreauth", FirewallID: "{{obj:Firewall}}", Authorize: "{{D}}", Fee: "200" }, note: "CounterpartySignature uses the CPT signing prefix. Without it the node refuses the transaction." },
        { id: "paid", label: "Payment A to D, now preauthorized", as: "A", tx: { TransactionType: "Payment", Destination: "{{D}}", Amount: "1000000" } },
        { id: "delete", label: "FirewallDelete, co-signed by B", as: "A", cosignBy: "B", tx: { TransactionType: "FirewallDelete", FirewallID: "{{obj:Firewall}}", Fee: "200" }, note: "Unlocks wallet A." },
      ],
    },
  ],
  Quantum: [
    {
      id: "pq-dilithium-basic",
      title: "Sign with Dilithium: AccountSet, Payment and a regular key",
      summary: "Two new Dilithium (ML-DSA-44) wallets. A signs an AccountSet and a Payment to B, then names B (also Dilithium) as its regular key and removes it again.",
      wallets: 2,
      freshWallets: true,
      keyType: "dilithium",
      steps: [
        { id: "acctset", label: "AccountSet signed with Dilithium", as: "A", tx: { TransactionType: "AccountSet", Domain: "616C7068616E65742E646576" }, note: "1,312 byte key and 2,420 byte signature. the fee is unchanged." },
        { id: "pay", label: "Payment of 1 XRP to B, signed with Dilithium", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: "1000000" } },
        { id: "regkey", label: "SetRegularKey to B's Dilithium address", as: "A", tx: { TransactionType: "SetRegularKey", RegularKey: "{{B}}" } },
        { id: "clear", label: "SetRegularKey with no key (remove it)", as: "A", tx: { TransactionType: "SetRegularKey" } },
      ],
    },
  ],
  QuantumUOV: [
    {
      id: "pq-uov-basic",
      title: "Sign with UOV: publish the key, then AccountSet and Payment",
      summary: "Two new UOV wallets. Each publishes its 46,593 byte key form once with PQKeySet while the wallets get ready, then A signs an AccountSet and a Payment to B with a 21 byte reference and a 135 byte signature.",
      wallets: 2,
      freshWallets: true,
      keyType: "uov",
      steps: [
        { id: "acctset", label: "AccountSet signed with UOV", as: "A", tx: { TransactionType: "AccountSet", Domain: "616C7068616E65742E646576" }, note: "Before PQKeySet this would be terNO_PQ_KEY. the wallet published its key while getting ready." },
        { id: "pay", label: "Payment of 1 XRP to B, signed with UOV", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: "1000000" } },
      ],
    },
  ],
  QuantumFalcon: [
    {
      id: "pq-falcon-basic",
      title: "Sign with Falcon: AccountSet, Payment and a regular key",
      summary: "Two new Falcon (FALCON-512) wallets. A signs an AccountSet and a Payment to B, then names B (also Falcon) as its regular key and removes it again.",
      wallets: 2,
      freshWallets: true,
      keyType: "falcon",
      steps: [
        { id: "acctset", label: "AccountSet signed with Falcon", as: "A", tx: { TransactionType: "AccountSet", Domain: "616C7068616E65742E646576" }, note: "897 byte key and 666 byte padded signature. the fee is unchanged." },
        { id: "pay", label: "Payment of 1 XRP to B, signed with Falcon", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: "1000000" } },
        { id: "regkey", label: "SetRegularKey to B's Falcon address", as: "A", tx: { TransactionType: "SetRegularKey", RegularKey: "{{B}}" } },
        { id: "clear", label: "SetRegularKey with no key (remove it)", as: "A", tx: { TransactionType: "SetRegularKey" } },
      ],
    },
  ],
  QuantumMLDSA65: [
    {
      id: "pq-mldsa65-basic",
      title: "Sign with ML-DSA-65: AccountSet, Payment and a regular key",
      summary: "Two new ML-DSA-65 wallets. A signs an AccountSet and a Payment to B, then names B (also ML-DSA-65) as its regular key and removes it again.",
      wallets: 2,
      freshWallets: true,
      keyType: "ml-dsa-65",
      steps: [
        { id: "acctset", label: "AccountSet signed with ML-DSA-65", as: "A", tx: { TransactionType: "AccountSet", Domain: "616C7068616E65742E646576" }, note: "1,952 byte key and 3,309 byte signature. the fee is unchanged." },
        { id: "pay", label: "Payment of 1 XRP to B, signed with ML-DSA-65", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: "1000000" } },
        { id: "regkey", label: "SetRegularKey to B's ML-DSA-65 address", as: "A", tx: { TransactionType: "SetRegularKey", RegularKey: "{{B}}" } },
        { id: "clear", label: "SetRegularKey with no key (remove it)", as: "A", tx: { TransactionType: "SetRegularKey" } },
      ],
    },
  ],
  QuantumSphincs: [
    {
      id: "pq-sphincs-basic",
      title: "Sign with Sphincs: AccountSet, Payment and a regular key",
      summary: "Two new Sphincs (SLH-DSA-SHA2-128s) wallets. A signs an AccountSet and a Payment to B, then names B (also Sphincs) as its regular key and removes it again.",
      wallets: 2,
      freshWallets: true,
      keyType: "sphincs",
      steps: [
        { id: "acctset", label: "AccountSet signed with Sphincs", as: "A", tx: { TransactionType: "AccountSet", Domain: "616C7068616E65742E646576" }, note: "33 byte key (0xF5 + 32) and 7,856 byte signature. the fee is unchanged. Signing is slow in the browser." },
        { id: "pay", label: "Payment of 1 XRP to B, signed with Sphincs", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: "1000000" } },
        { id: "regkey", label: "SetRegularKey to B's Sphincs address", as: "A", tx: { TransactionType: "SetRegularKey", RegularKey: "{{B}}" } },
        { id: "clear", label: "SetRegularKey with no key (remove it)", as: "A", tx: { TransactionType: "SetRegularKey" } },
      ],
    },
  ],
  Beneficiary: [
    {
      id: "beneficiary-basic",
      title: "Name a beneficiary, then extend the time lock",
      summary: "Wallet A names wallet B as beneficiary with a 10 minute lock, then raises the lock to an hour.",
      wallets: 2,
      steps: [
        { id: "set", label: "BeneficiarySet, 10 minute lock", as: "A", tx: { TransactionType: "BeneficiarySet", Beneficiary: "{{B}}", TimeLock: 600 } },
        { id: "update", label: "BeneficiarySet, 1 hour lock", as: "A", tx: { TransactionType: "BeneficiarySet", Beneficiary: "{{B}}", TimeLock: 3600 } },
      ],
    },
  ],
  Subscription: [
    {
      id: "subscription-lifecycle",
      title: "Create, claim and cancel a subscription",
      summary: "A authorises B to pull 5 XRP per hour. B claims the first period after it starts, then A cancels.",
      wallets: 2,
      steps: [
        { id: "set", label: "SubscriptionSet, 5 XRP hourly", as: "A", tx: { TransactionType: "SubscriptionSet", Destination: "{{B}}", Amount: "5000000", Frequency: 3600, StartTime: "{{T+30}}", Expiration: "{{T+86400}}" } },
        { id: "claim", label: "SubscriptionClaim by B (after start time)", as: "B", waitSec: 45, tx: { TransactionType: "SubscriptionClaim", SubscriptionID: "{{obj:Subscription}}", Amount: "5000000" }, note: "Waits 45 seconds so the start time has passed." },
        { id: "cancel", label: "SubscriptionCancel by A", as: "A", tx: { TransactionType: "SubscriptionCancel", SubscriptionID: "{{obj:Subscription}}" } },
      ],
    },
  ],
  TokenIssuance: [
    {
      id: "token-issuance-lifecycle",
      title: "Issue a native token, pay it, lock and unlock it",
      summary: "A creates TKN with a cap, scale and 1% transfer fee. B trusts A and receives 1000 TKN. A locks then unlocks the token.",
      wallets: 2,
      steps: [
        { id: "ripple", label: "AccountSet DefaultRipple on A", as: "A", tx: { TransactionType: "AccountSet", SetFlag: 8 } },
        { id: "create", label: "TokenIssuanceCreate TKN", as: "A", tx: { TransactionType: "TokenIssuanceCreate", Currency: "TKN", MaximumAmount: "1000000000000", TokenScale: 6, TransferFee: 1000 } },
        { id: "trust", label: "TrustSet by B", as: "B", tx: { TransactionType: "TrustSet", LimitAmount: { currency: "TKN", issuer: "{{A}}", value: "100000" } } },
        { id: "pay", label: "Payment of 1000 TKN to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: { currency: "TKN", issuer: "{{A}}", value: "1000" } } },
        { id: "lock", label: "TokenIssuanceSet, lock", as: "A", tx: { TransactionType: "TokenIssuanceSet", Currency: "TKN", Flags: 2 } },
        { id: "unlock", label: "TokenIssuanceSet, unlock", as: "A", tx: { TransactionType: "TokenIssuanceSet", Currency: "TKN", Flags: 4 } },
      ],
    },
    {
      id: "token-issuance-destroy",
      title: "Create and destroy an unused issuance",
      summary: "A creates a ZZZ token issuance and destroys it before issuing any.",
      wallets: 1,
      steps: [
        { id: "create", label: "TokenIssuanceCreate ZZZ", as: "A", tx: { TransactionType: "TokenIssuanceCreate", Currency: "ZZZ" } },
        { id: "destroy", label: "TokenIssuanceDestroy ZZZ", as: "A", tx: { TransactionType: "TokenIssuanceDestroy", Currency: "ZZZ" }, note: "Only with nothing issued. otherwise tecHAS_OBLIGATIONS." },
      ],
    },
  ],
  Repo: [
    {
      id: "repo-lifecycle",
      title: "Repo with MPT collateral: create, accept, close",
      summary: "A issues an MPT. B and C opt in, B gets 1000 units, then B repos 500 as collateral for 40 XRP from C and buys it back.",
      wallets: 3,
      steps: [
        { id: "mpt", label: "MPTokenIssuanceCreate (transfer, escrow, lock, trade)", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", ...mptCreate, Flags: 58 }, note: "Flags 58 = lock + escrow + trade + transfer. With only the transfer flag (32), RepoCreate returns tecNO_PERMISSION." },
        { id: "authB", label: "MPTokenAuthorize by B", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "authC", label: "MPTokenAuthorize by C", as: "C", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "fund", label: "Payment of 1000 MPT to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: { mpt_issuance_id: "{{mpt}}", value: "1000" } } },
        { id: "create", label: "RepoCreate by B", as: "B", tx: { TransactionType: "RepoCreate", Counterparty: "{{C}}", CollateralAmount: { mpt_issuance_id: "{{mpt}}", value: "500" }, PurchasePrice: "40000000", InterestRate: 5000, Expiration: "{{T+1800}}", MaturityDate: "{{T+3600}}", GracePeriod: 300 }, note: "Collateral must differ from the price asset, so XRP collateral is rejected (temBAD_AMOUNT)." },
        { id: "accept", label: "RepoAccept by C", as: "C", tx: { TransactionType: "RepoAccept", RepoID: "{{obj:Repo}}" } },
        { id: "close", label: "RepoClose by B", as: "B", tx: { TransactionType: "RepoClose", RepoID: "{{obj:Repo}}" } },
      ],
    },
  ],
  CouponPayments: [
    {
      id: "coupon-lifecycle",
      title: "Coupon schedule on an MPT: create, pay, claim",
      summary: "A issues an MPT with a 10 drop per minute XRP coupon. B holds 1000 units, A pays the coupon per unit and B claims it.",
      wallets: 2,
      steps: [
        { id: "mpt", label: "MPTokenIssuanceCreate (transferable)", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", ...mptCreate } },
        { id: "auth", label: "MPTokenAuthorize by B", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "fund", label: "Payment of 1000 MPT to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: { mpt_issuance_id: "{{mpt}}", value: "1000" } } },
        { id: "schedule", label: "CouponScheduleCreate", as: "A", tx: { TransactionType: "CouponScheduleCreate", MPTokenIssuanceID: "{{mpt}}", CouponAsset: { currency: "XRP" }, CouponAmount: "10", CouponInterval: 60, FirstCouponTime: "{{T+90}}", Expiration: "{{T+86400}}" } },
        { id: "pay", label: "CouponPay, 1000 drops per unit", as: "A", waitSec: 95, tx: { TransactionType: "CouponPay", MPTokenIssuanceID: "{{mpt}}", Amount: "1000" }, note: "Amount is per unit held. Waits 95 seconds for the first coupon time." },
        { id: "claim", label: "CouponClaim by B", as: "B", tx: { TransactionType: "CouponClaim", MPTokenIssuanceID: "{{mpt}}" } },
      ],
    },
    {
      id: "coupon-teardown",
      title: "Create and delete a coupon schedule",
      summary: "A issues an MPT with no holders, adds a coupon schedule, then deletes it.",
      wallets: 1,
      steps: [
        { id: "mpt", label: "MPTokenIssuanceCreate", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", ...mptCreate } },
        { id: "schedule", label: "CouponScheduleCreate", as: "A", tx: { TransactionType: "CouponScheduleCreate", MPTokenIssuanceID: "{{mpt}}", CouponAsset: { currency: "XRP" }, CouponAmount: "10", CouponInterval: 60, FirstCouponTime: "{{T+60}}", Expiration: "{{T+86400}}" } },
        { id: "delete", label: "CouponScheduleDelete", as: "A", tx: { TransactionType: "CouponScheduleDelete", MPTokenIssuanceID: "{{mpt}}" }, note: "Allowed while no units are outstanding and nobody has a claim. otherwise tecHAS_OBLIGATIONS." },
      ],
    },
  ],
  Passkey: [
    {
      id: "passkey-list",
      title: "Register a P-256 passkey",
      summary: "Generates a P-256 key in your browser and registers it on wallet A. Only the public key leaves the page.",
      wallets: 1,
      steps: [
        { id: "set", label: "PasskeyListSet, one key", as: "A", tx: { TransactionType: "PasskeyListSet", Passkeys: [{ Passkey: { PasskeyID: "{{rand16}}", PublicKey: "{{p256}}" } }] } },
      ],
    },
  ],
  PerpetualFutures: [
    {
      id: "perp-market",
      title: "Stand up an exchange and trade it",
      summary: "A publishes a BTC/USD oracle at 50000, opens a perp exchange and market. A and B post margin, then B places a buy at the oracle price and a resting bid, and cancels the bid.",
      wallets: 2,
      steps: [
        { id: "oracle", label: "OracleSet BTC/USD", as: "A", tx: { TransactionType: "OracleSet", OracleDocumentID: 1, Provider: "6C6162", AssetClass: "63757272656E6379", LastUpdateTime: "{{U+0}}", PriceDataSeries: [{ PriceData: { BaseAsset: "BTC", QuoteAsset: "USD", AssetPrice: "C350" } }] }, note: "AssetPrice is a hex UInt64: C350 is 50000. Leave Scale out when it is 0 (an explicit 0 is refused)." },
        { id: "exchange", label: "PerpExchangeSet (XRP collateral)", as: "A", tx: { TransactionType: "PerpExchangeSet", Asset: { currency: "XRP" }, MakerFee: 10, TakerFee: 20, OwnerFeeShare: 20000, BuilderFeeMax: 50, CoverRateMinimum: 2000, LiquidationPenalty: 1000, LiquidationRewardMin: "1", LiquidationChunkMin: "1" } },
        { id: "market", label: "PerpMarketSet BTC/USD", as: "A", tx: { TransactionType: "PerpMarketSet", ExchangeID: "{{obj:PerpExchange}}", BaseAsset: "BTC", QuoteAsset: "USD", IndexOracles: [{ IndexOracle: { Owner: "{{A}}", OracleDocumentID: 1 } }], IndexMaxLedgers: 100, PriceTick: "1", LotSize: "1", MarginTiers: [{ MarginTier: { NotionalMax: "1000000000", InitialMarginRate: 20000, MaintenanceMarginRate: 10000 } }], OpenInterestMax: "1000000000", OrderPriceBand: 50000 } },
        { id: "marginA", label: "MarginDeposit by A, 100 XRP", as: "A", tx: { TransactionType: "MarginDeposit", ExchangeID: "{{obj:PerpExchange}}", Amount: "100000000" } },
        { id: "marginB", label: "MarginDeposit by B, 100 XRP", as: "B", tx: { TransactionType: "MarginDeposit", ExchangeID: "{{obj:PerpExchange}}", Amount: "100000000" } },
        { id: "refresh", label: "PerpRefresh", as: "A", tx: { TransactionType: "PerpRefresh", MarketID: "{{obj:PerpMarket}}" } },
        { id: "buy", label: "PerpOrderCreate, B buys 5 @ 50000", as: "B", tx: { TransactionType: "PerpOrderCreate", MarketID: "{{obj:PerpMarket}}", LimitPrice: "50000", Size: "5" } },
        { id: "rest", label: "PerpOrderCreate, B resting bid @ 49000", as: "B", tx: { TransactionType: "PerpOrderCreate", MarketID: "{{obj:PerpMarket}}", LimitPrice: "49000", Size: "5", Expiration: "{{T+3600}}" } },
        { id: "cancel", label: "PerpOrderCancel the resting bid", as: "B", tx: { TransactionType: "PerpOrderCancel", OfferSequence: "{{seq:PerpOrderCreate}}" } },
      ],
    },
    {
      id: "perp-liquidation",
      // Own wallets: needs accounts with no earlier objects (issuer flags, own exchange, fresh bins).
      freshWallets: true,
      title: "Crash the oracle and liquidate a position",
      summary: "A runs the oracle and the exchange and posts cover. C sells 100 and B buys 100 at 50000 with only 2 XRP margin. A drops the oracle to 32000, the market refreshes and C takes over B's position.",
      wallets: 3,
      steps: [
        { id: "oracle", label: "OracleSet BTC/USD 50000 (doc 2)", as: "A", tx: { TransactionType: "OracleSet", OracleDocumentID: 2, Provider: "6C6162", AssetClass: "63757272656E6379", LastUpdateTime: "{{U+0}}", PriceDataSeries: [{ PriceData: { BaseAsset: "BTC", QuoteAsset: "USD", AssetPrice: "C350" } }] } },
        { id: "exchange", label: "PerpExchangeSet (XRP collateral)", as: "A", tx: { TransactionType: "PerpExchangeSet", Asset: { currency: "XRP" }, MakerFee: 10, TakerFee: 20, OwnerFeeShare: 20000, BuilderFeeMax: 50, CoverRateMinimum: 2000, LiquidationPenalty: 1000, LiquidationRewardMin: "1", LiquidationChunkMin: "1" } },
        { id: "market", label: "PerpMarketSet BTC/USD, 10% band", as: "A", tx: { TransactionType: "PerpMarketSet", ExchangeID: "{{obj:PerpExchange}}", BaseAsset: "BTC", QuoteAsset: "USD", IndexOracles: [{ IndexOracle: { Owner: "{{A}}", OracleDocumentID: 2 } }], IndexMaxLedgers: 100, PriceTick: "1", LotSize: "1", MarginTiers: [{ MarginTier: { NotionalMax: "1000000000", InitialMarginRate: 20000, MaintenanceMarginRate: 10000 } }], OpenInterestMax: "1000000000", OrderPriceBand: 10000 } },
        { id: "cover", label: "MarginDeposit cover by A, 10 XRP", as: "A", tx: { TransactionType: "MarginDeposit", Flags: 65536, ExchangeID: "{{obj:PerpExchange}}", Amount: "10000000" }, note: "tfPerpCover. Without owner cover, new open interest is tecPERP_INSUFFICIENT_COVER." },
        { id: "marginC", label: "MarginDeposit by C, 50 XRP", as: "C", tx: { TransactionType: "MarginDeposit", ExchangeID: "{{obj:PerpExchange}}", Amount: "50000000" } },
        { id: "marginB", label: "MarginDeposit by B, 2 XRP", as: "B", tx: { TransactionType: "MarginDeposit", ExchangeID: "{{obj:PerpExchange}}", Amount: "2000000" } },
        { id: "sell", label: "PerpOrderCreate, C sells 100 @ 50000", as: "C", tx: { TransactionType: "PerpOrderCreate", Flags: 65536, MarketID: "{{obj:PerpMarket}}", LimitPrice: "50000", Size: "100" } },
        { id: "buy", label: "PerpOrderCreate, B buys 100 @ 50000", as: "B", tx: { TransactionType: "PerpOrderCreate", MarketID: "{{obj:PerpMarket}}", LimitPrice: "50000", Size: "100" }, note: "Notional 5,000,000 drops against 2 XRP margin (20% initial)." },
        { id: "healthy", label: "PerpLiquidate while healthy (expected refusal)", as: "C", expect: "tecPERP_HEALTHY", tx: { TransactionType: "PerpLiquidate", Flags: 131072, MarginAccountID: "{{obj:MarginAccount}}", MarketID: "{{obj:PerpMarket}}" } },
        { id: "crash", label: "OracleSet BTC/USD 32000", as: "A", waitSec: 5, tx: { TransactionType: "OracleSet", OracleDocumentID: 2, LastUpdateTime: "{{U+0}}", PriceDataSeries: [{ PriceData: { BaseAsset: "BTC", QuoteAsset: "USD", AssetPrice: "7D00" } }] } },
        { id: "refresh", label: "PerpRefresh", as: "C", tx: { TransactionType: "PerpRefresh", MarketID: "{{obj:PerpMarket}}" } },
        { id: "liquidate", label: "PerpLiquidate takeover by C", as: "C", tx: { TransactionType: "PerpLiquidate", Flags: 131072, MarginAccountID: "{{obj:MarginAccount}}", MarketID: "{{obj:PerpMarket}}" }, note: "B's equity is now below maintenance, so C takes the position over at the index." },
      ],
    },
    {
      id: "perp-teardown",
      // Own wallets: needs accounts with no earlier objects (issuer flags, own exchange, fresh bins).
      freshWallets: true,
      title: "Delete an idle market and exchange",
      summary: "A opens an exchange and a market with no margin or orders, deletes the market, then the exchange.",
      wallets: 1,
      steps: [
        { id: "oracle", label: "OracleSet ETH/USD 3000 (doc 3)", as: "A", tx: { TransactionType: "OracleSet", OracleDocumentID: 3, Provider: "6C6162", AssetClass: "63757272656E6379", LastUpdateTime: "{{U+0}}", PriceDataSeries: [{ PriceData: { BaseAsset: "ETH", QuoteAsset: "USD", AssetPrice: "BB8" } }] } },
        { id: "exchange", label: "PerpExchangeSet", as: "A", tx: { TransactionType: "PerpExchangeSet", Asset: { currency: "XRP" }, MakerFee: 10, TakerFee: 20, OwnerFeeShare: 20000, BuilderFeeMax: 50, CoverRateMinimum: 2000, LiquidationPenalty: 1000, LiquidationRewardMin: "1", LiquidationChunkMin: "1" } },
        { id: "market", label: "PerpMarketSet ETH/USD", as: "A", tx: { TransactionType: "PerpMarketSet", ExchangeID: "{{obj:PerpExchange}}", BaseAsset: "ETH", QuoteAsset: "USD", IndexOracles: [{ IndexOracle: { Owner: "{{A}}", OracleDocumentID: 3 } }], IndexMaxLedgers: 100, PriceTick: "1", LotSize: "1", MarginTiers: [{ MarginTier: { NotionalMax: "1000000000", InitialMarginRate: 20000, MaintenanceMarginRate: 10000 } }], OpenInterestMax: "1000000000", OrderPriceBand: 50000 } },
        { id: "exdelete-early", label: "PerpExchangeDelete with a market (expected refusal)", as: "A", expect: "tecHAS_OBLIGATIONS", tx: { TransactionType: "PerpExchangeDelete", ExchangeID: "{{obj:PerpExchange}}" } },
        { id: "mdelete", label: "PerpMarketDelete", as: "A", tx: { TransactionType: "PerpMarketDelete", MarketID: "{{obj:PerpMarket}}" } },
        { id: "exdelete", label: "PerpExchangeDelete", as: "A", tx: { TransactionType: "PerpExchangeDelete", ExchangeID: "{{obj:PerpExchange}}" } },
      ],
    },
  ],
  Options: [
    {
      id: "options-basic",
      title: "Open an option pair and write a call",
      summary: "A opens an XRP / USD(B) option pair, then writes a call option with a strike, premium and quantity.",
      wallets: 2,
      steps: [
        { id: "pair", label: "OptionPairCreate XRP / USD(B)", as: "A", tx: { TransactionType: "OptionPairCreate", Fee: "200000", Asset: { currency: "XRP" }, Asset2: { currency: "USD", issuer: "{{B}}" } }, note: "Costs one owner reserve as the fee (0.2 XRP)." },
        { id: "option", label: "OptionCreate, call strike 1 USD", as: "A", tx: { TransactionType: "OptionCreate", StrikePrice: { currency: "USD", issuer: "{{B}}", value: "1" }, Asset: { currency: "XRP" }, Expiration: "{{T+86400}}", Premium: "1000000", Quantity: 100 } },
        { id: "settle", label: "OptionSettle tfClose on the unmatched offer", as: "A", tx: { TransactionType: "OptionSettle", Flags: 131072, OptionID: "{{obj:Option}}", OptionOfferID: "{{obj:OptionOffer}}" }, note: "With no counterparty yet, tfClose deletes the offer (tesSUCCESS). tfExpire would report tecEXPIRED by design." },
      ],
    },
  ],
  AMMCurves: [
    {
      id: "amm-stable",
      title: "Create a stable swap AMM pool",
      summary: "B issues USD, A trusts and receives 100 USD, then A creates an XRP / USD stable pool with amplification 100.",
      wallets: 2,
      steps: [
        { id: "ripple", label: "AccountSet DefaultRipple on B", as: "B", tx: { TransactionType: "AccountSet", SetFlag: 8 } },
        { id: "trust", label: "TrustSet by A for USD(B)", as: "A", tx: { TransactionType: "TrustSet", LimitAmount: { currency: "USD", issuer: "{{B}}", value: "100000" } } },
        { id: "pay", label: "Payment of 100 USD to A", as: "B", tx: { TransactionType: "Payment", Destination: "{{A}}", Amount: { currency: "USD", issuer: "{{B}}", value: "100" } } },
        { id: "amm", label: "AMMCreate, stable curve amp 100", as: "A", tx: { TransactionType: "AMMCreate", Fee: "200000", Amount: "100000000", Amount2: { currency: "USD", issuer: "{{B}}", value: "100" }, CurveType: 2, Amplification: 100, TradingFee: 100 }, note: "Fee is one owner reserve (0.2 XRP). CurveType 1 concentrated, 2 stable, 3 binned. curve 4 is disabled." },
        { id: "vote", label: "AMMVote fee 120, amplification 105", as: "A", tx: { TransactionType: "AMMVote", Asset: { currency: "XRP" }, Asset2: { currency: "USD", issuer: "{{B}}" }, CurveType: 2, TradingFee: 120, Amplification: 105 }, note: "Amplification votes only work on stable pools. on curve 0 or 3 they are tecAMM_FAILED." },
      ],
    },
    {
      id: "amm-binned",
      // Own wallets: needs accounts with no earlier objects (issuer flags, own exchange, fresh bins).
      freshWallets: true,
      title: "Binned pool: create, add a bin, deposit, collect fees",
      summary: "B issues USD to A. A creates an XRP / USD binned pool, provisions bin 0, deposits both assets into it and collects the bin's fees.",
      wallets: 2,
      steps: [
        { id: "ripple", label: "AccountSet DefaultRipple on B", as: "B", tx: { TransactionType: "AccountSet", SetFlag: 8 } },
        { id: "trust", label: "TrustSet by A for USD(B)", as: "A", tx: { TransactionType: "TrustSet", LimitAmount: { currency: "USD", issuer: "{{B}}", value: "100000" } } },
        { id: "pay", label: "Payment of 200 USD to A", as: "B", tx: { TransactionType: "Payment", Destination: "{{A}}", Amount: { currency: "USD", issuer: "{{B}}", value: "200" } } },
        { id: "amm", label: "AMMCreate, binned curve, bin step 25", as: "A", tx: { TransactionType: "AMMCreate", Fee: "200000", Amount: "100000000", Amount2: { currency: "USD", issuer: "{{B}}", value: "100" }, CurveType: 3, BinStep: 25, TradingFee: 100 } },
        { id: "bin", label: "AMMBinCreate bin 0", as: "A", tx: { TransactionType: "AMMBinCreate", Fee: "200000", Asset: { currency: "XRP" }, Asset2: { currency: "USD", issuer: "{{B}}" }, BinID: 0 }, note: "A bin must be provisioned before any deposit into it (else tecNO_ENTRY)." },
        { id: "deposit", label: "AMMDeposit into bin 0 (tfTwoAsset)", as: "A", tx: { TransactionType: "AMMDeposit", Flags: 1048576, Asset: { currency: "XRP" }, Asset2: { currency: "USD", issuer: "{{B}}" }, CurveType: 3, BinID: 0, Amount: "5000000", Amount2: { currency: "USD", issuer: "{{B}}", value: "5" } } },
        { id: "collect", label: "AMMCollectFees for bin 0", as: "A", tx: { TransactionType: "AMMCollectFees", Asset: { currency: "XRP" }, Asset2: { currency: "USD", issuer: "{{B}}" }, CurveType: 3, BinID: 0 } },
      ],
    },
  ],
  OfferQualifiers: [
    {
      id: "offer-qualifiers",
      title: "All-or-none and post-only offers",
      summary: "A places an XRP for USD(B) offer as all-or-none, then another as post-only.",
      wallets: 2,
      steps: [
        { id: "aon", label: "OfferCreate, all-or-none", as: "A", tx: { TransactionType: "OfferCreate", Flags: 2097152, TakerGets: "10000000", TakerPays: { currency: "USD", issuer: "{{B}}", value: "10" } } },
        { id: "post", label: "OfferCreate, post-only", as: "A", tx: { TransactionType: "OfferCreate", Flags: 4194304, TakerGets: "10000000", TakerPays: { currency: "USD", issuer: "{{B}}", value: "11" } } },
      ],
    },
  ],
  MPTStructuredData: [
    {
      id: "mpt-structured",
      title: "MPT with a typed metadata schema",
      summary: "Creates an MPT whose metadata must match a schema (string, u16, u32, u64), then one with an array-of-tuples schema.",
      wallets: 1,
      steps: [
        { id: "typed", label: "MPTokenIssuanceCreate, schema 0E030405 plus valid record", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 32, MPTokenSchema: "0E030405", MPTokenMetadata: "0341424301F4713FB30000000000000F4240" }, note: "Record is ABC, 500, 1900000000, 1000000. A truncated record or trailing bytes returns temMALFORMED." },
        { id: "array", label: "MPTokenIssuanceCreate, array of (account, u64) schema", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 32, MPTokenSchema: "2030090531", MPTokenMetadata: "00" } },
      ],
    },
  ],
  Cosign: [
    {
      id: "cosign-proposal",
      title: "Propose a transaction for co-signing",
      summary: "A reserves a ticket, then publishes an unsigned Payment to B as a proposal that co-signers can pick up.",
      wallets: 2,
      steps: [
        { id: "ticket", label: "TicketCreate", as: "A", tx: { TransactionType: "TicketCreate", TicketCount: 1 } },
        { id: "proposal", label: "TransactionProposalCreate", as: "A", tx: { TransactionType: "TransactionProposalCreate", Expiration: "{{T+3600}}", ProposedTransaction: { TransactionType: "Payment", Account: "{{A}}", Destination: "{{B}}", Amount: "1000000", Sequence: 0, TicketSequence: "{{ticketseq}}", SigningPubKey: "", Fee: "100", NetworkID: 24100 } } },
      ],
    },
    ...EXTRA8.Cosign,
  ],
  SmartContract: [
    {
      id: "contract-hello",
      title: "Deploy, call and delete a tiny WASM contract",
      summary: "A deploys a 38 byte WASM module that exports hello() and returns 0, calls it with a gas allowance, then deletes the contract.",
      wallets: 1,
      steps: [
        { id: "create", label: "ContractCreate with hello()", as: "A", tx: { TransactionType: "ContractCreate", Fee: "200000", ContractCode: HELLO_WASM, Functions: [{ Function: { FunctionName: "68656C6C6F", Parameters: [] } }] }, note: "Functions must list each exported entry point (else temARRAY_EMPTY). Typed parameters need the Data and DataType codec, which the lab does not have yet." },
        { id: "call", label: "ContractCall hello(), Gas 100000", as: "A", tx: { TransactionType: "ContractCall", ContractAccount: "{{field:Contract.ContractAccount}}", FunctionName: "68656C6C6F", Gas: 100000 }, note: "The fee adds Gas x gas price (1 drop per gas on AlphaNet today)." },
        { id: "delete", label: "ContractDelete", as: "A", tx: { TransactionType: "ContractDelete", Fee: "200000", ContractAccount: "{{field:Contract.ContractAccount}}" } },
      ],
    },
    ...EXTRA8.SmartContract,
  ],
  TokenPaychan: [
    {
      id: "token-paychan",
      // Own wallets: needs accounts with no earlier objects (issuer flags, own exchange, fresh bins).
      freshWallets: true,
      title: "A USD payment channel: fund it, then claw back",
      summary: "A issues USD with clawback enabled. B opens a 100 USD channel to C, adds 50 USD, and A claws back 10 USD and then the rest.",
      wallets: 3,
      steps: [
        { id: "clawflag", label: "AccountSet AllowTrustLineClawback on A", as: "A", tx: { TransactionType: "AccountSet", SetFlag: 16 }, note: "Must be set before A has any trust lines." },
        { id: "lockflag", label: "AccountSet AllowTrustLineLocking on A", as: "A", tx: { TransactionType: "AccountSet", SetFlag: 17 }, note: "Without it a token channel create is tecNO_PERMISSION." },
        { id: "trustB", label: "TrustSet by B for USD(A)", as: "B", tx: { TransactionType: "TrustSet", LimitAmount: { currency: "USD", issuer: "{{A}}", value: "100000" } } },
        { id: "trustC", label: "TrustSet by C for USD(A)", as: "C", tx: { TransactionType: "TrustSet", LimitAmount: { currency: "USD", issuer: "{{A}}", value: "100000" } } },
        { id: "issue", label: "Payment of 1000 USD to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: { currency: "USD", issuer: "{{A}}", value: "1000" } } },
        { id: "create", label: "PaymentChannelCreate 100 USD to C", as: "B", tx: { TransactionType: "PaymentChannelCreate", Destination: "{{C}}", Amount: { currency: "USD", issuer: "{{A}}", value: "100" }, SettleDelay: 60, PublicKey: "{{pub:B}}" } },
        { id: "fund", label: "PaymentChannelFund 50 USD", as: "B", tx: { TransactionType: "PaymentChannelFund", Channel: "{{obj:PayChannel}}", Amount: { currency: "USD", issuer: "{{A}}", value: "50" } } },
        { id: "claw", label: "PaymentChannelClawback 10 USD by A", as: "A", tx: { TransactionType: "PaymentChannelClawback", Channel: "{{obj:PayChannel}}", Amount: { currency: "USD", issuer: "{{A}}", value: "10" } } },
        { id: "clawall", label: "PaymentChannelClawback the rest", as: "A", tx: { TransactionType: "PaymentChannelClawback", Channel: "{{obj:PayChannel}}" } },
      ],
    },
  ],
  ManagedVault: [
    {
      id: "vault-kinds",
      title: "Closed ended and rolling vaults",
      summary: "A creates a closed ended XRP vault (subscription in 5 minutes, redemption an hour later) and a rolling vault that deals for 10 minutes every hour.",
      wallets: 1,
      steps: [
        { id: "closed", label: "VaultCreate kind 1 (closed ended)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, VaultKind: 1, SubscriptionDate: "{{T+300}}", RedemptionDate: "{{T+3900}}" }, note: "RedemptionDate must be 180 seconds to 30 years after SubscriptionDate." },
        { id: "rolling", label: "VaultCreate kind 2 (rolling)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, VaultKind: 2, SubscriptionDate: "{{T+300}}", DealingInterval: 3600, DealingWindow: 600 }, note: "No RedemptionDate. the window must be shorter than the interval." },
      ],
    },
    ...EXTRA8.ManagedVault,
  ],
  // Wave 5: confidential MPT and confidential voting. Proofs come from the portal's mpt-crypto port,
  // built in the browser right before each submit (step.conf, see confidentialSteps.ts).
  ConfidentialTransfer: [
    {
      id: "confidential-flow",
      freshWallets: true,
      title: "Hide an MPT balance, send it privately, reveal and claw back",
      summary:
        "A issues a confidential MPT. B converts 400 to a hidden balance and merges it, C registers a key, B sends C 100 privately (a tampered proof is refused first), C reveals 40 and A claws back what B still holds.",
      wallets: 3,
      steps: [
        { id: "create", label: "MPTokenIssuanceCreate with transfer, clawback and confidential flags", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 224, MaximumAmount: "1000000" }, note: "Flags 224 = can transfer (32) + can clawback (64) + can hold confidential balance (128)." },
        { id: "issuerkey", label: "MPTokenIssuanceSet IssuerEncryptionKey", as: "A", conf: { kind: "issuerKey" }, tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}" }, note: "The issuer ElGamal secret stays in this tab." },
        { id: "authB", label: "MPTokenAuthorize by B", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "authC", label: "MPTokenAuthorize by C", as: "C", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "pay", label: "Payment of 1000 MPT to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: { mpt_issuance_id: "{{mpt}}", value: "1000" } } },
        { id: "convert", label: "ConfidentialMPTConvert 400 by B", as: "B", conf: { kind: "convert", amount: 400 }, tx: { TransactionType: "ConfidentialMPTConvert", MPTokenIssuanceID: "{{mpt}}" }, note: "Registers B's ElGamal key with a 64 byte Schnorr proof and moves 400 into B's inbox." },
        { id: "merge", label: "ConfidentialMPTMergeInbox by B", as: "B", conf: { kind: "merge" }, tx: { TransactionType: "ConfidentialMPTMergeInbox", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "register", label: "ConfidentialMPTConvert 0 by C (register key)", as: "C", conf: { kind: "convert", amount: 0 }, tx: { TransactionType: "ConfidentialMPTConvert", MPTokenIssuanceID: "{{mpt}}" }, note: "A destination needs a registered key before it can receive." },
        { id: "badsend", label: "ConfidentialMPTSend with a tampered proof (expected to fail)", as: "B", expect: "tecBAD_PROOF", conf: { kind: "send", to: "C", amount: 100, tamper: true }, tx: { TransactionType: "ConfidentialMPTSend", MPTokenIssuanceID: "{{mpt}}" }, note: "Shows the node really verifies the proof." },
        { id: "send", label: "ConfidentialMPTSend 100 from B to C", as: "B", conf: { kind: "send", to: "C", amount: 100 }, tx: { TransactionType: "ConfidentialMPTSend", MPTokenIssuanceID: "{{mpt}}" }, note: "946 byte proof: equality sigma plus a two value range proof." },
        { id: "mergeC", label: "ConfidentialMPTMergeInbox by C", as: "C", conf: { kind: "merge" }, tx: { TransactionType: "ConfidentialMPTMergeInbox", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "back", label: "ConfidentialMPTConvertBack 40 by C", as: "C", conf: { kind: "convertBack", amount: 40 }, tx: { TransactionType: "ConfidentialMPTConvertBack", MPTokenIssuanceID: "{{mpt}}" }, note: "816 byte proof. 40 MPT becomes public again." },
        { id: "claw", label: "ConfidentialMPTClawback of B's hidden balance by A", as: "A", conf: { kind: "clawback", holder: "B" }, tx: { TransactionType: "ConfidentialMPTClawback", MPTokenIssuanceID: "{{mpt}}" }, note: "The issuer decrypts its mirror of B's balance (300) and proves it with a 64 byte proof." },
      ],
    },
  ],
  ConfidentialMPTKeyRotation: [
    {
      id: "confidential-key-rotation",
      freshWallets: true,
      title: "Rotate a holder key and the issuer key",
      summary:
        "B rotates its ElGamal key and spends under the new key. A rotates the issuer key and refreshes B's issuer mirror. Both succeed only because this AlphaNet build does not verify these two proofs yet.",
      wallets: 2,
      warning:
        "ConfidentialMPTHolderKeyUpdate and ConfidentialMPTMirrorUpdate carry placeholder proofs. AlphaNet accepts them today because the node does not verify them yet (TODO in rippled). they will be refused once it does. Two new throwaway AlphaNet wallets are generated for this run and the keys stay in this tab.",
      steps: [
        { id: "create", label: "MPTokenIssuanceCreate (confidential)", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 224, MaximumAmount: "1000000" } },
        { id: "issuerkey", label: "MPTokenIssuanceSet IssuerEncryptionKey", as: "A", conf: { kind: "issuerKey" }, tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "authB", label: "MPTokenAuthorize by B", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "pay", label: "Payment of 500 MPT to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: { mpt_issuance_id: "{{mpt}}", value: "500" } } },
        { id: "convert", label: "ConfidentialMPTConvert 200 by B", as: "B", conf: { kind: "convert", amount: 200 }, tx: { TransactionType: "ConfidentialMPTConvert", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "merge", label: "ConfidentialMPTMergeInbox by B", as: "B", conf: { kind: "merge" }, tx: { TransactionType: "ConfidentialMPTMergeInbox", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "rotate", label: "ConfidentialMPTHolderKeyUpdate (rotation) by B", as: "B", conf: { kind: "holderKeyRotate" }, tx: { TransactionType: "ConfidentialMPTHolderKeyUpdate", MPTokenIssuanceID: "{{mpt}}" }, note: "Re-encrypts B's balances under a new key. Proof not verified on this build." },
        { id: "back", label: "ConfidentialMPTConvertBack 20 under the new key", as: "B", conf: { kind: "convertBack", amount: 20 }, tx: { TransactionType: "ConfidentialMPTConvertBack", MPTokenIssuanceID: "{{mpt}}" }, note: "This proof is verified, so it shows the new key really holds the balance." },
        { id: "issuerrotate", label: "MPTokenIssuanceSet with a new IssuerEncryptionKey", as: "A", conf: { kind: "issuerKey" }, tx: { TransactionType: "MPTokenIssuanceSet", MPTokenIssuanceID: "{{mpt}}" }, note: "Bumps the issuer key epoch, so B's issuer mirror goes stale." },
        { id: "mirror", label: "ConfidentialMPTMirrorUpdate for B (issuer mode)", as: "A", conf: { kind: "mirrorIssuer", holder: "B" }, tx: { TransactionType: "ConfidentialMPTMirrorUpdate", MPTokenIssuanceID: "{{mpt}}" }, note: "128 byte placeholder proof, not verified on this build." },
      ],
    },
  ],
  ConfidentialVoting: [
    {
      id: "ballot-two-options",
      freshWallets: true,
      title: "A two option confidential ballot",
      summary:
        "A issues an MPT and opens a 2 option ballot. B votes with its MPT balance as weight (a tampered vote is refused first), A finalizes after the close time and deletes the ballot. Takes about two minutes because of the voting window.",
      wallets: 2,
      steps: [
        { id: "create", label: "MPTokenIssuanceCreate (vote weight token)", as: "A", tx: { TransactionType: "MPTokenIssuanceCreate", Flags: 32, MaximumAmount: "1000000" } },
        { id: "authB", label: "MPTokenAuthorize by B", as: "B", tx: { TransactionType: "MPTokenAuthorize", MPTokenIssuanceID: "{{mpt}}" } },
        { id: "pay", label: "Payment of 1000 MPT to B", as: "A", tx: { TransactionType: "Payment", Destination: "{{B}}", Amount: { mpt_issuance_id: "{{mpt}}", value: "1000" } }, note: "B's public balance is its vote weight." },
        { id: "ballot", label: "BallotCreate, 2 options, open in 6 s, close in 60 s", as: "A", conf: { kind: "ballotCreate", optionCount: 2, openInSec: 6, closeInSec: 60, question: "Launchpad two option ballot" }, tx: { TransactionType: "BallotCreate", MPTokenIssuanceID: "{{mpt}}" }, note: "The tally key secret stays in this tab. Only 2 option ballots can be voted on this node build." },
        { id: "badvote", label: "BallotCastVote with a tampered proof (expected to fail)", as: "B", expect: "tecBAD_PROOF", conf: { kind: "ballotVote", tamper: true }, tx: { TransactionType: "BallotCastVote" }, note: "Waits for the ballot to open." },
        { id: "vote", label: "BallotCastVote by B (900 / 100)", as: "B", waitSec: 10, conf: { kind: "ballotVote", minority: 100 }, tx: { TransactionType: "BallotCastVote" }, note: "Encrypted votes, a range proof and per option linkage proofs." },
        { id: "finalize", label: "BallotFinalize after the close time", as: "A", conf: { kind: "ballotFinalize" }, tx: { TransactionType: "BallotFinalize" }, note: "Waits for the ledger clock to pass CloseTime (tecTOO_SOON before)." },
        { id: "delete", label: "BallotDelete", as: "A", conf: { kind: "ballotDelete" }, tx: { TransactionType: "BallotDelete" } },
      ],
    },
  ],
};
