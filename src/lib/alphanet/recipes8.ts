import type { Recipe, StepTemplate } from "./types";

/**
 * Wave 7 batch 2 recipes (Lending Protocol family and vault accounting), each run end to end on AlphaNet
 * (NetworkID 24100) with throwaway wallets before being added here. Amounts on an XRP vault are drops.
 */
const hex = (s: string) => Array.from(s).map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").toUpperCase();
const KYC = hex("KYC");
const USD = { currency: "USD", issuer: "{{D}}" };

/** A opens an XRP vault, deposits 50 XRP, creates a broker on it and posts 10 XRP first loss cover. */
const brokerSetup = (broker: Record<string, unknown> = {}): StepTemplate[] => [
  { id: "vault", label: "VaultCreate closed ended (XRP)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, VaultKind: 1, SubscriptionDate: "{{T+45}}", RedemptionDate: "{{T+600}}" }, note: "The vault holds the lendable XRP. depositors get share MPTs. A broker needs a closed ended vault: deposits during the 45 second subscription window, loans in the investment phase that follows." },
  { id: "deposit", label: "VaultDeposit 50 XRP", as: "A", tx: { TransactionType: "VaultDeposit", VaultID: "{{obj:Vault}}", Amount: "50000000" } },
  { id: "broker", label: "LoanBrokerSet", as: "A", tx: { TransactionType: "LoanBrokerSet", VaultID: "{{obj:Vault}}", ...broker }, note: "Only the vault owner can create a broker on it. The broker gets its own pseudo account." },
  { id: "cover", label: "LoanBrokerCoverDeposit 10 XRP", as: "A", tx: { TransactionType: "LoanBrokerCoverDeposit", LoanBrokerID: "{{obj:LoanBroker}}", Amount: "10000000" }, note: "First loss capital that absorbs defaults before depositors do." },
];
/** B borrows 10 XRP; A (the broker owner) adds the CounterpartySignature. */
const loanSet = (extra: Record<string, unknown> = {}, expect?: string): StepTemplate => ({
  id: expect ? "loan-refused" : "loan",
  label: expect ? "LoanSet refused" : "LoanSet 10 XRP, co-signed by A",
  as: "B",
  cosignBy: "A",
  waitSec: expect ? undefined : 50,
  ...(expect ? { expect } : {}),
  tx: {
    TransactionType: "LoanSet",
    LoanBrokerID: "{{obj:LoanBroker}}",
    PrincipalRequested: "10000000",
    PaymentTotal: 1,
    PaymentInterval: 120,
    GracePeriod: 60,
    ...extra,
  },
  note: "The borrower submits. the broker owner signs as counterparty with the CPT prefix. The principal moves from the vault to B. GracePeriod must be at least 60 seconds and at most PaymentInterval.",
});
const teardown = (cover = "10000000"): StepTemplate[] => [
  { id: "cover-out", label: "LoanBrokerCoverWithdraw", as: "A", tx: { TransactionType: "LoanBrokerCoverWithdraw", LoanBrokerID: "{{obj:LoanBroker}}", Amount: cover } },
  { id: "broker-delete", label: "LoanBrokerDelete", as: "A", tx: { TransactionType: "LoanBrokerDelete", LoanBrokerID: "{{obj:LoanBroker}}" }, note: "Only a broker with no open loans can be deleted." },
];

export const RECIPES8: Record<string, Recipe[]> = {
  LendingProtocol: [
    {
      id: "lending-lifecycle",
      freshWallets: true,
      title: "Vault, broker, loan, impair, repay, close",
      summary: "A runs a closed ended XRP vault and a loan broker with first loss cover. B borrows 10 XRP with A's counterparty signature once the vault is investing. A cannot impair the loan before it is late (fixCleanup3_4_0), impairs it after the due date passes and unimpairs it, B repays with a late payment (a full payoff is refused once late), and everything is closed down again.",
      wallets: 2,
      steps: [
        ...brokerSetup(),
        loanSet(),
        { id: "impair-early", label: "LoanManage impair before the due date (refused)", as: "A", expect: "tecTOO_SOON", tx: { TransactionType: "LoanManage", LoanID: "{{obj:Loan}}", Flags: 0x20000 }, note: "With fixCleanup3_4_0 a broker can only impair a loan whose payment is late." },
        { id: "impair", label: "LoanManage impair once late", as: "A", waitSec: 150, tx: { TransactionType: "LoanManage", LoanID: "{{obj:Loan}}", Flags: 0x20000 }, note: "After the 120 second payment interval passes unpaid, tfLoanImpair marks expected losses on the vault without defaulting." },
        { id: "unimpair", label: "LoanManage unimpair", as: "A", tx: { TransactionType: "LoanManage", LoanID: "{{obj:Loan}}", Flags: 0x40000 } },
        { id: "pay-full-late", label: "LoanPay full while late (refused)", as: "B", expect: "tecEXPIRED", tx: { TransactionType: "LoanPay", LoanID: "{{obj:Loan}}", Amount: "10000000", Flags: 0x20000 }, note: "tfLoanFullPayment is an early payoff. once a payment is overdue the node asks for a late payment instead." },
        { id: "pay", label: "LoanPay late (10 XRP)", as: "B", tx: { TransactionType: "LoanPay", LoanID: "{{obj:Loan}}", Amount: "10000000", Flags: 0x40000 }, note: "tfLoanLatePayment pays the overdue instalment with any late interest and fees (none set here), which clears this single payment loan." },
        { id: "loan-delete", label: "LoanDelete", as: "B", tx: { TransactionType: "LoanDelete", LoanID: "{{obj:Loan}}" }, note: "A paid off loan can be deleted by the borrower or the broker owner." },
        ...teardown(),
      ],
    },
  ],
  LendingProtocolV1_1: [
    {
      id: "lending-v11-subscription",
      freshWallets: true,
      title: "A closed ended vault refuses loans while subscribing",
      summary: "V1_1 adds vault kinds and phases. A opens a closed ended vault whose subscription window is still running, sets up a broker and cover, and B's loan is refused (tecTOO_SOON) until the investment phase. A then unwinds and deletes the vault with MemoData, also new in V1_1.",
      wallets: 2,
      steps: [
        { id: "vault", label: "VaultCreate closed ended (VaultKind 1)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, VaultKind: 1, SubscriptionDate: "{{T+900}}", RedemptionDate: "{{T+4000}}" }, note: "VaultKind, SubscriptionDate and RedemptionDate are only accepted with LendingProtocolV1_1." },
        { id: "deposit", label: "VaultDeposit 50 XRP", as: "A", tx: { TransactionType: "VaultDeposit", VaultID: "{{obj:Vault}}", Amount: "50000000" }, note: "Deposits are open during subscription." },
        { id: "broker", label: "LoanBrokerSet", as: "A", tx: { TransactionType: "LoanBrokerSet", VaultID: "{{obj:Vault}}" } },
        { id: "cover", label: "LoanBrokerCoverDeposit 10 XRP", as: "A", tx: { TransactionType: "LoanBrokerCoverDeposit", LoanBrokerID: "{{obj:LoanBroker}}", Amount: "10000000" } },
        loanSet({}, "tecTOO_SOON"),
        ...teardown(),
        { id: "withdraw", label: "VaultWithdraw 50 XRP", as: "A", tx: { TransactionType: "VaultWithdraw", VaultID: "{{obj:Vault}}", Amount: "50000000" } },
        { id: "delete", label: "VaultDelete with MemoData", as: "A", tx: { TransactionType: "VaultDelete", VaultID: "{{obj:Vault}}", MemoData: hex("closed early") }, note: "Before V1_1 a VaultDelete with MemoData was malformed." },
      ],
    },
  ],
  LendingProtocolV1_2: [
    {
      id: "lending-v12-domain",
      freshWallets: true,
      title: "A loan broker limited to a permissioned domain",
      summary: "V1_2 adds private brokers limited to a permissioned domain (and, on networks where accrual vaults exist, brokers on open accrual vaults. an open cash vault is refused). A issues a KYC credential to B only and builds a domain from it. C, outside the domain, is refused a loan. B, a member, borrows and repays.",
      wallets: 3,
      steps: [
        { id: "cred", label: "CredentialCreate KYC for B", as: "A", tx: { TransactionType: "CredentialCreate", Subject: "{{B}}", CredentialType: KYC } },
        { id: "accept", label: "B accepts", as: "B", tx: { TransactionType: "CredentialAccept", Issuer: "{{A}}", CredentialType: KYC } },
        { id: "domain", label: "PermissionedDomainSet", as: "A", tx: { TransactionType: "PermissionedDomainSet", AcceptedCredentials: [{ Credential: { Issuer: "{{A}}", CredentialType: KYC } }] } },
        { id: "cash-vault", label: "VaultCreate (XRP, cash accounting)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, AccountingMethod: 1 } },
        { id: "cash-broker", label: "LoanBrokerSet on the open cash vault refused", as: "A", expect: "tecNO_PERMISSION", tx: { TransactionType: "LoanBrokerSet", VaultID: "{{obj:Vault}}" }, note: "Open ended cash vaults cannot host a broker: their share price steps at each payment." },
        { id: "vault", label: "VaultCreate closed ended (XRP)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, VaultKind: 1, SubscriptionDate: "{{T+45}}", RedemptionDate: "{{T+600}}" } },
        { id: "deposit", label: "VaultDeposit 50 XRP", as: "A", tx: { TransactionType: "VaultDeposit", VaultID: "{{obj:Vault}}", Amount: "50000000" } },
        { id: "broker", label: "LoanBrokerSet private, with DomainID", as: "A", tx: { TransactionType: "LoanBrokerSet", VaultID: "{{obj:Vault}}", Flags: 0x10000, DomainID: "{{obj:PermissionedDomain}}" }, note: "tfLoanBrokerPrivate (0x10000) and DomainID are V1_2. a public broker with a DomainID is temINVALID." },
        { id: "cover", label: "LoanBrokerCoverDeposit 10 XRP", as: "A", tx: { TransactionType: "LoanBrokerCoverDeposit", LoanBrokerID: "{{obj:LoanBroker}}", Amount: "10000000" } },
        { ...loanSet({}, "tecNO_AUTH"), as: "C", waitSec: 50, label: "C (no credential) LoanSet refused" },
        { ...loanSet(), waitSec: undefined },
        { id: "pay", label: "LoanPay 10 XRP (the one scheduled payment)", as: "B", tx: { TransactionType: "LoanPay", LoanID: "{{obj:Loan}}", Amount: "10000000" }, note: "A regular payment of the single instalment. with no interest or fees set it repays the principal and closes the loan." },
        { id: "loan-delete", label: "LoanDelete", as: "B", tx: { TransactionType: "LoanDelete", LoanID: "{{obj:Loan}}" } },
        ...teardown(),
      ],
    },
  ],
  LoanCollateral: [
    {
      id: "loan-collateral",
      freshWallets: true,
      title: "A loan secured with XRP collateral",
      summary: "A's broker accepts collateral in the vault asset (XRP), which needs no price oracle. B borrows 10 XRP against 25 XRP collateral, tops it up, repays and closes.",
      wallets: 2,
      steps: [
        ...brokerSetup({ CollateralAsset: { currency: "XRP" }, LTVInitial: 50000, LTVMaintenance: 70000, LTVLiquidation: 80000 }),
        loanSet({ CollateralAmount: "25000000" }),
        { id: "topup", label: "LoanPay collateral deposit 5 XRP", as: "B", tx: { TransactionType: "LoanPay", LoanID: "{{obj:Loan}}", Amount: "5000000", Flags: 0x80000 }, note: "tfLoanCollateralDeposit adds collateral instead of repaying." },
        { id: "pay", label: "LoanPay 10 XRP (the one scheduled payment)", as: "B", tx: { TransactionType: "LoanPay", LoanID: "{{obj:Loan}}", Amount: "10000000" }, note: "A regular payment of the single instalment. with no interest or fees set it repays the principal and closes the loan." },
        { id: "loan-delete", label: "LoanDelete", as: "B", tx: { TransactionType: "LoanDelete", LoanID: "{{obj:Loan}}" }, note: "Deleting a repaid secured loan returns the collateral to the borrower." },
        ...teardown(),
      ],
    },
  ],
  StructuredCredit: [
    {
      id: "loan-transfer",
      freshWallets: true,
      title: "Move a loan between two brokers",
      summary: "A runs two XRP vaults, each with a broker and cover. B borrows from the first broker, A moves the loan to the second with LoanTransfer, and B repays the second broker and deletes the loan.",
      wallets: 2,
      steps: [
        { id: "vault2", label: "VaultCreate second, closed ended (XRP)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, VaultKind: 1, SubscriptionDate: "{{T+45}}", RedemptionDate: "{{T+600}}" } },
        { id: "deposit2", label: "VaultDeposit 50 XRP (second)", as: "A", tx: { TransactionType: "VaultDeposit", VaultID: "{{obj:Vault}}", Amount: "50000000" } },
        { id: "broker2", label: "LoanBrokerSet (second)", as: "A", tx: { TransactionType: "LoanBrokerSet", VaultID: "{{obj:Vault}}" } },
        { id: "cover2", label: "Cover 10 XRP (second)", as: "A", tx: { TransactionType: "LoanBrokerCoverDeposit", LoanBrokerID: "{{obj:LoanBroker}}", Amount: "10000000" } },
        ...brokerSetup(),
        loanSet(),
        { id: "transfer", label: "LoanTransfer to the second broker", as: "A", tx: { TransactionType: "LoanTransfer", LoanID: "{{obj:Loan}}", LoanBrokerID: "{{first:LoanBroker}}" }, note: "Same owner on both brokers, so no counterparty signature is needed." },
        { id: "pay", label: "LoanPay 10 XRP to the new broker", as: "B", tx: { TransactionType: "LoanPay", LoanID: "{{obj:Loan}}", Amount: "10000000" }, note: "The repayment now flows to the second vault." },
        { id: "loan-delete", label: "LoanDelete", as: "B", tx: { TransactionType: "LoanDelete", LoanID: "{{obj:Loan}}" } },
      ],
    },
  ],
  VaultContinuousAccrual: [
    {
      id: "vault-fees",
      freshWallets: true,
      title: "Vault fees and accounting method",
      summary: "A shows the legacy accounting method refused, then opens a cash accounting vault with a 1% deposit fee and 0.5% redemption fee, deposits and redeems.",
      wallets: 1,
      steps: [
        { id: "legacy", label: "AccountingMethod 0 refused", as: "A", expect: "temMALFORMED", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, AccountingMethod: 0 }, note: "0 is the implicit pre accrual method. new vaults must pick cash (1) or accrual (2)." },
        { id: "create", label: "VaultCreate cash, fees", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, AccountingMethod: 1, DepositFee: 1000, RedemptionFee: 500 }, note: "Fees are in tenth bips (1000 = 1%), at most 50000." },
        { id: "deposit", label: "VaultDeposit 10 XRP", as: "A", tx: { TransactionType: "VaultDeposit", VaultID: "{{obj:Vault}}", Amount: "10000000" }, note: "The deposit fee is taken in shares." },
        { id: "withdraw", label: "VaultWithdraw 5 XRP", as: "A", tx: { TransactionType: "VaultWithdraw", VaultID: "{{obj:Vault}}", Amount: "5000000" } },
      ],
    },
  ],
};

/** 38 byte WASM exporting hello() -> i32 (same module as the contract-hello recipe). */
const HELLO_WASM = "0061736D01000000010501600001" + "7F" + "03020100" + "0709010568656C6C6F0000" + "0A0601040041000B";

/**
 * Wave 7 batch 3: extra recipes for cards that already have one. recipes.ts appends these to the
 * existing arrays so the original recipes stay first and unchanged.
 */
export const EXTRA8: Record<string, Recipe[]> = {
  Cosign: [
    {
      id: "cosign-cancel",
      freshWallets: true,
      title: "Publish a proposal, then refuse it",
      summary: "A reserves a ticket and publishes a Payment proposal. While it is live the ticket is reserved for that exact payload. B, neither the proposer nor the target, cannot cancel it. A cancels it, which frees the ticket and returns the reserve.",
      wallets: 2,
      steps: [
        { id: "ticket", label: "TicketCreate", as: "A", tx: { TransactionType: "TicketCreate", TicketCount: 1 } },
        { id: "proposal", label: "TransactionProposalCreate", as: "A", tx: { TransactionType: "TransactionProposalCreate", Expiration: "{{T+3600}}", ProposedTransaction: { TransactionType: "Payment", Account: "{{A}}", Destination: "{{B}}", Amount: "1000000", Sequence: 0, TicketSequence: "{{ticketseq}}", SigningPubKey: "", Fee: "100", NetworkID: 24100 } } },
        { id: "cancel-other", label: "TransactionProposalCancel by B (refused)", as: "B", expect: "tecNO_PERMISSION", tx: { TransactionType: "TransactionProposalCancel", ProposalID: "{{obj:TransactionProposal}}" }, note: "A live proposal can only be cancelled by its owner or its target (the proposed Account or Delegate). Once expired or terminal anyone may delete it." },
        { id: "cancel", label: "TransactionProposalCancel by A", as: "A", tx: { TransactionType: "TransactionProposalCancel", ProposalID: "{{obj:TransactionProposal}}" }, note: "Deletes the proposal and releases A's reserve. the ticket is free for any transaction again." },
      ],
    },
  ],
  ManagedVault: [
    {
      id: "vault-manager",
      freshWallets: true,
      title: "Appoint a manager, trade, mark, cover, claim, retire",
      summary: "A owns a closed ended XRP vault and appoints itself manager, B valuer and C guardian, with a mandate to hold D's USD. D deposits 20 XRP and makes a market. A trades 1 XRP into USD, B marks the position, A posts and withdraws first loss cover, sells the USD back, claims fees and removes the manager entry.",
      wallets: 4,
      steps: [
        { id: "ripple", label: "D sets DefaultRipple", as: "D", tx: { TransactionType: "AccountSet", SetFlag: 8 }, note: "Without it the vault's USD trade is terNO_RIPPLE." },
        { id: "vault", label: "VaultCreate closed ended (XRP)", as: "A", tx: { TransactionType: "VaultCreate", Asset: { currency: "XRP" }, VaultKind: 1, SubscriptionDate: "{{T+60}}", RedemptionDate: "{{T+900}}" }, note: "Managers can only be set on closed ended (1) or rolling (2) vaults." },
        { id: "deposit", label: "D deposits 20 XRP", as: "D", tx: { TransactionType: "VaultDeposit", VaultID: "{{obj:Vault}}", Amount: "20000000" }, note: "Role holders (manager, valuer, guardian) cannot deposit. D is an outside investor." },
        { id: "conflict", label: "VaultManagerSet with the owner as valuer (refused)", as: "A", expect: "tecROLE_CONFLICT", tx: { TransactionType: "VaultManagerSet", VaultID: "{{obj:Vault}}", Manager: "{{B}}", Valuer: "{{A}}", Guardian: "{{C}}", Mandate: [{ MandateEntry: { Asset: USD } }], DeployedMaximum: "10000000", MarkMoveLimit: 50000, MarkHaltPeriod: 60, MarkStaleAfter: 3600, Timelock: 60 }, note: "Roles must be distinct and the owner can be neither valuer nor guardian." },
        { id: "set", label: "VaultManagerSet: manager A, valuer B, guardian C, USD mandate", as: "A", tx: { TransactionType: "VaultManagerSet", VaultID: "{{obj:Vault}}", Manager: "{{A}}", Valuer: "{{B}}", Guardian: "{{C}}", Mandate: [{ MandateEntry: { Asset: USD } }], DeployedMaximum: "10000000", MarkMoveLimit: 50000, MarkHaltPeriod: 60, MarkStaleAfter: 3600, Timelock: 60 }, note: "Creating the entry needs all nine fields: roles, Mandate (assets the manager may hold), DeployedMaximum, mark limits and Timelock (delay on later changes, which the guardian may veto)." },
        { id: "offer-sell", label: "D offers 50 USD for 5 XRP", as: "D", tx: { TransactionType: "OfferCreate", TakerGets: { ...USD, value: "50" }, TakerPays: "5000000" } },
        { id: "trade-open", label: "VaultTrade 1 XRP into 10 USD", as: "A", tx: { TransactionType: "VaultTrade", VaultID: "{{obj:Vault}}", Amount: { ...USD, value: "10" }, SendMax: "1000000" }, note: "Only the manager trades, only into mandate assets, crossing the order book from the vault's pseudo account." },
        { id: "mark", label: "VaultMark USD by the valuer", as: "B", tx: { TransactionType: "VaultMark", VaultID: "{{obj:Vault}}", Asset: USD, MarkPrice: "100000" }, note: "The valuer prices each open position in the vault asset (here drops per USD). NAV, fees and share price use the mark." },
        { id: "cover-in", label: "VaultManagerCover deposit 2 XRP", as: "A", tx: { TransactionType: "VaultManagerCover", VaultID: "{{obj:Vault}}", Amount: "2000000", Flags: 0x10000 }, note: "First loss cover from the manager (tfCoverDeposit)." },
        { id: "cover-out", label: "VaultManagerCover withdraw 2 XRP", as: "A", tx: { TransactionType: "VaultManagerCover", VaultID: "{{obj:Vault}}", Amount: "2000000", Flags: 0x20000 } },
        { id: "offer-buy", label: "D offers 1 XRP for 10 USD", as: "D", tx: { TransactionType: "OfferCreate", TakerGets: "1000000", TakerPays: { ...USD, value: "10" } } },
        { id: "trade-close", label: "VaultTrade 10 USD back to XRP", as: "A", tx: { TransactionType: "VaultTrade", VaultID: "{{obj:Vault}}", Amount: "1000000", SendMax: { ...USD, value: "10" } }, note: "Closing trades sell a position for the vault asset. the position entry goes when it is empty." },
        { id: "claim", label: "VaultManagerClaim", as: "A", tx: { TransactionType: "VaultManagerClaim", VaultID: "{{obj:Vault}}" }, note: "Pays any accrued management or performance fee to the manager (none configured here)." },
        { id: "delete", label: "VaultManagerDelete", as: "A", tx: { TransactionType: "VaultManagerDelete", VaultID: "{{obj:Vault}}" }, note: "Allowed once no positions and no cover remain." },
      ],
    },
  ],
  SmartContract: [
    {
      id: "contract-modify",
      freshWallets: true,
      title: "Deploy, modify the URI, call, delete",
      summary: "A deploys the hello() contract, updates its URI with ContractModify, calls it, shows that ContractClawback is not implemented on AlphaNet (temDISABLED), then deletes the contract.",
      wallets: 1,
      steps: [
        { id: "create", label: "ContractCreate with hello()", as: "A", tx: { TransactionType: "ContractCreate", Fee: "220000", ContractCode: HELLO_WASM, Functions: [{ Function: { FunctionName: "68656C6C6F", Parameters: [] } }] } },
        { id: "modify", label: "ContractModify URI", as: "A", tx: { TransactionType: "ContractModify", ContractAccount: "{{field:Contract.ContractAccount}}", URI: hex("https://xrpl365.com/demo/contract/hello") }, note: "Only the owner can modify, and only if the contract was not created immutable. Replacing ContractCode is also possible when the ABI allows it." },
        { id: "call", label: "ContractCall hello(), Gas 100000", as: "A", tx: { TransactionType: "ContractCall", ContractAccount: "{{field:Contract.ContractAccount}}", FunctionName: "68656C6C6F", Gas: 100000 } },
        { id: "clawback", label: "ContractClawback (not implemented)", as: "A", expect: "temDISABLED", tx: { TransactionType: "ContractClawback", ContractAccount: "{{field:Contract.ContractAccount}}", Amount: "1" }, note: "The AlphaNet source refuses every ContractClawback and ContractUserDelete at preflight: they are defined but not implemented yet." },
        { id: "delete", label: "ContractDelete", as: "A", tx: { TransactionType: "ContractDelete", Fee: "200000", ContractAccount: "{{field:Contract.ContractAccount}}" } },
      ],
    },
  ],
};
