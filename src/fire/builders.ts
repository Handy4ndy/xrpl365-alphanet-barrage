/**
 * Pure payload builders for every Barrage step, plus the artifact each one leaves for
 * later steps (escrow sequences, IDs from metadata).
 */
import { decodeAccountID } from "ripple-address-codec";
import {
  MPT_LAB_ASSET_SCALE,
  MPT_LAB_CREATE_FLAGS,
  MPT_LAB_MAXIMUM_AMOUNT,
  MPT_LAB_SET_CAN_LOCK,
  MPT_LAB_TRANSFER_FEE,
  mptLabMetadataJson,
  mptLabUnits,
  vaultShareMetadataJson,
} from "./mptLab";
import { generatePreimageSha256 } from "./preimageSha256";
import type { FireRole, FireWallet } from "./sign";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTx = Record<string, any>;

export const RIPPLE_EPOCH = 946684800;
export const toRipple = (unix: number) => Math.floor(unix) - RIPPLE_EPOCH;

export const IOU_CODE = "FOO";
export const TF_SELL = 524288;
export const TF_SELL_NFTOKEN = 1;
export const NFT_MINT_FLAGS = 25; // Burnable 1 + Transferable 8 + Mutable 16
export const ASF_DEFAULT_RIPPLE = 8;
export const ASF_DEPOSIT_AUTH = 9;
export const TF_VAULT_PRIVATE = 65536;

/** Time gates (seconds). Ledger close times round, so gates add a margin before firing.
 * MPT cancel-target (adv-te-2) used to use FinishAfter +5 / CancelAfter +20. Under a 7-lane
 * Barrage Fire, Sphincs (~20s/sign) blocks the shared JS thread so those times are often past
 * by submit → EscrowCreate tecNO_PERMISSION and EscrowCancel skips. Keep create windows long
 * enough to survive parallel PQ signing. */
export const GATES = {
  escTimedFinishAfter: 10,
  escTimedCancelAfter: 25,
  escCondCancelAfter: 3600,
  teFinishAfter: 120,
  teFinishCancelAfter: 900,
  teCancelFinishAfter: 120,
  teCancelCancelAfter: 300,
  teCondCancelAfter: 900,
  offerExpiration: 300,
  vaultSubscription: 75,
  vaultRedemption: 7 * 24 * 3600,
  margin: 12,
};

export type Artifacts = {
  escTimed?: { seq: number; cancelAfter: number };
  escCond?: { seq: number; condition: string; fulfillment: string };
  offerSeq?: number;
  nftId?: string;
  nftOfferId?: string;
  credType?: string;
  credentialId?: string;
  domainId?: string;
  mptId?: string;
  teFinish?: { seq: number; finishAfter: number };
  teCancel?: { seq: number; cancelAfter: number };
  teCond?: { seq: number; condition: string; fulfillment: string };
  vaultId?: string;
  vaultSubUnix?: number;
  brokerId?: string;
  loanId?: string;
};

export type BuildCtx = {
  lap: number;
  /** Short run tag (letters/digits) so per-lap objects never collide across runs. */
  runTag: string;
  wallets: Record<FireRole, FireWallet>;
  art: Artifacts;
  nowUnix: () => number;
  /** Amendment check (unset: assume enabled, the AlphaNet behaviour). */
  has?: (amendment: string) => boolean;
};

export type Built =
  | {
      tx: AnyTx;
      /** Do not submit before this unix time. */
      notBeforeUnix?: number;
      /** Second signer (LoanSet CounterpartySignature). */
      cosign?: FireRole | string;
      /** Fee floor in drops (EscrowFinish with Fulfillment costs more). */
      minFeeDrops?: number;
      /** Alpha runs: the tx Account differs from the signer (a delegated step). Sequence is read for this account. */
      fromAccount?: string;
    }
  | { skip: string };

export type TxOutcome = {
  sequence: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: any;
};

const textHex = (s: string) =>
  Array.from(new TextEncoder().encode(s))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

const units = (whole: number) => mptLabUnits(whole);
const fooAmt = (issuer: string, value: string) => ({ currency: IOU_CODE, issuer, value });
const mpt = (id: string, value: string) => ({ mpt_issuance_id: id, value });

/** EscrowFinish with a Fulfillment: base fee x (33 + ceil(bytes / 16)), rounded up. */
export function fulfillmentFeeDrops(fulfillmentHex: string, baseFee = 10): number {
  const bytes = fulfillmentHex.length / 2;
  return baseFee * (33 + Math.ceil(bytes / 16)) * 2;
}

export function credTypeFor(runTag: string, lap: number): string {
  return textHex(`BRG${runTag}${lap}`.slice(0, 32));
}

/** MPTokenIssuanceID = 4 byte big endian Sequence + 20 byte AccountID. */
export function mptIssuanceIdFor(account: string, sequence: number): string {
  const seq = sequence.toString(16).toUpperCase().padStart(8, "0");
  const id = Array.from(decodeAccountID(account))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return seq + id;
}

function metaOf(raw: AnyTx | undefined): AnyTx | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  return raw.meta || raw.metaData || raw.result?.meta;
}

export function createdIndex(raw: AnyTx | undefined, entryType: string): string | undefined {
  const nodes = metaOf(raw)?.AffectedNodes;
  if (!Array.isArray(nodes)) return undefined;
  for (const n of nodes) {
    const c = n?.CreatedNode;
    if (c?.LedgerEntryType === entryType && c.LedgerIndex) return String(c.LedgerIndex).toUpperCase();
  }
  return undefined;
}

const need = (v: unknown, what: string): string | null => (v ? null : `Needs ${what} from an earlier step in this lap.`);

/** Build one step. Never throws for missing artifacts: returns { skip } instead. */
export function buildStep(id: string, c: BuildCtx): Built {
  const O = c.wallets.O.address;
  const H = c.wallets.H.address;
  const T = c.wallets.T.address;
  const a = c.art;
  const now = c.nowUnix();
  let miss: string | null;
  switch (id) {
    case "xp-4":
      return { tx: { TransactionType: "Payment", Account: O, Destination: H, Amount: "25000000" } };
    case "fund-t":
      return { tx: { TransactionType: "Payment", Account: O, Destination: T, Amount: "10000000" } };
    case "esc-1":
      a.escTimed = { seq: 0, cancelAfter: now + GATES.escTimedCancelAfter };
      return {
        tx: {
          TransactionType: "EscrowCreate",
          Account: O,
          Destination: H,
          Amount: "1000000",
          FinishAfter: toRipple(now + GATES.escTimedFinishAfter),
          CancelAfter: toRipple(now + GATES.escTimedCancelAfter),
        },
      };
    case "esc-2": {
      const pair = generatePreimageSha256(32);
      a.escCond = { seq: 0, condition: pair.condition, fulfillment: pair.fulfillment };
      return {
        tx: {
          TransactionType: "EscrowCreate",
          Account: O,
          Destination: H,
          Amount: "1000000",
          Condition: pair.condition,
          CancelAfter: toRipple(now + GATES.escCondCancelAfter),
        },
      };
    }
    case "esc-3":
      if ((miss = need(a.escCond?.seq, "the conditional escrow"))) return { skip: miss };
      return {
        tx: {
          TransactionType: "EscrowFinish",
          Account: H,
          Owner: O,
          OfferSequence: a.escCond!.seq,
          Condition: a.escCond!.condition,
          Fulfillment: a.escCond!.fulfillment,
        },
        minFeeDrops: fulfillmentFeeDrops(a.escCond!.fulfillment),
      };
    case "esc-4":
      if ((miss = need(a.escTimed?.seq, "the timed escrow"))) return { skip: miss };
      return {
        tx: { TransactionType: "EscrowCancel", Account: O, Owner: O, OfferSequence: a.escTimed!.seq },
        notBeforeUnix: a.escTimed!.cancelAfter + GATES.margin,
      };
    case "iou-3":
      return {
        tx: { TransactionType: "AccountSet", Account: T, SetFlag: ASF_DEFAULT_RIPPLE, Domain: textHex("barrage.xrpl365.com") },
      };
    case "iou-4":
      return { tx: { TransactionType: "TrustSet", Account: H, LimitAmount: fooAmt(T, "1000") } };
    case "iou-5":
      return { tx: { TransactionType: "Payment", Account: T, Destination: H, Amount: fooAmt(T, "10") } };
    case "dex-1":
      return { tx: { TransactionType: "OfferCreate", Account: O, TakerGets: "1000000", TakerPays: fooAmt(T, "1") } };
    case "dex-2":
      return {
        tx: {
          TransactionType: "OfferCreate",
          Account: O,
          TakerGets: "1000000",
          TakerPays: fooAmt(T, "1"),
          Expiration: toRipple(now + GATES.offerExpiration),
        },
      };
    case "dex-3":
      return {
        tx: { TransactionType: "OfferCreate", Account: O, TakerGets: "500000", TakerPays: fooAmt(T, "1"), Flags: TF_SELL },
      };
    case "dex-4":
      if ((miss = need(a.offerSeq, "the standing offer"))) return { skip: miss };
      return { tx: { TransactionType: "OfferCancel", Account: O, OfferSequence: a.offerSeq } };
    case "nft-1":
      return { tx: { TransactionType: "NFTokenMint", Account: O, NFTokenTaxon: 0, Flags: c.has && !c.has("DynamicNFT") ? NFT_MINT_FLAGS & ~16 : NFT_MINT_FLAGS } };
    case "nft-2":
      if ((miss = need(a.nftId, "the minted NFT"))) return { skip: miss };
      return {
        tx: {
          TransactionType: "NFTokenCreateOffer",
          Account: O,
          NFTokenID: a.nftId,
          Amount: "0",
          Flags: TF_SELL_NFTOKEN,
          Destination: H,
        },
      };
    case "nft-3":
      if ((miss = need(a.nftOfferId, "the NFT sell offer"))) return { skip: miss };
      return { tx: { TransactionType: "NFTokenAcceptOffer", Account: H, NFTokenSellOffer: a.nftOfferId } };
    case "nft-4":
      if ((miss = need(a.nftId, "the NFT"))) return { skip: miss };
      return { tx: { TransactionType: "NFTokenBurn", Account: H, NFTokenID: a.nftId } };
    case "adv-id-1":
      a.credType = credTypeFor(c.runTag, c.lap);
      return { tx: { TransactionType: "CredentialCreate", Account: O, Subject: H, CredentialType: a.credType } };
    case "adv-id-2":
      if ((miss = need(a.credentialId, "the credential"))) return { skip: miss };
      return { tx: { TransactionType: "CredentialAccept", Account: H, Issuer: O, CredentialType: a.credType } };
    case "adv-id-3":
      if ((miss = need(a.credentialId, "the credential"))) return { skip: miss };
      return {
        tx: {
          TransactionType: "PermissionedDomainSet",
          Account: O,
          AcceptedCredentials: [{ Credential: { Issuer: O, CredentialType: a.credType } }],
        },
      };
    case "adv-mpt-1":
      return {
        tx: {
          TransactionType: "MPTokenIssuanceCreate",
          Account: O,
          Flags: MPT_LAB_CREATE_FLAGS,
          AssetScale: MPT_LAB_ASSET_SCALE,
          TransferFee: MPT_LAB_TRANSFER_FEE,
          MaximumAmount: MPT_LAB_MAXIMUM_AMOUNT,
          MPTokenMetadata: textHex(mptLabMetadataJson()),
        },
      };
    case "adv-mpt-2":
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      return { tx: { TransactionType: "MPTokenIssuanceSet", Account: O, MPTokenIssuanceID: a.mptId, Flags: MPT_LAB_SET_CAN_LOCK } };
    case "adv-mpt-3":
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      return { tx: { TransactionType: "MPTokenAuthorize", Account: H, MPTokenIssuanceID: a.mptId } };
    case "adv-mpt-4":
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      return { tx: { TransactionType: "Payment", Account: O, Destination: H, Amount: mpt(a.mptId!, units(50)) } };
    case "adv-mpt-5":
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      return { tx: { TransactionType: "Clawback", Account: O, Holder: H, Amount: mpt(a.mptId!, units(10)) } };
    case "adv-te-1":
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      a.teFinish = { seq: 0, finishAfter: now + GATES.teFinishAfter };
      return {
        tx: {
          TransactionType: "EscrowCreate",
          Account: H,
          Destination: O,
          Amount: mpt(a.mptId!, units(5)),
          FinishAfter: toRipple(now + GATES.teFinishAfter),
          CancelAfter: toRipple(now + GATES.teFinishCancelAfter),
        },
      };
    case "adv-te-2":
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      a.teCancel = { seq: 0, cancelAfter: now + GATES.teCancelCancelAfter };
      return {
        tx: {
          TransactionType: "EscrowCreate",
          Account: H,
          Destination: O,
          Amount: mpt(a.mptId!, units(5)),
          FinishAfter: toRipple(now + GATES.teCancelFinishAfter),
          CancelAfter: toRipple(now + GATES.teCancelCancelAfter),
        },
      };
    case "adv-te-3": {
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      const pair = generatePreimageSha256(32);
      a.teCond = { seq: 0, condition: pair.condition, fulfillment: pair.fulfillment };
      return {
        tx: {
          TransactionType: "EscrowCreate",
          Account: H,
          Destination: O,
          Amount: mpt(a.mptId!, units(5)),
          Condition: pair.condition,
          CancelAfter: toRipple(now + GATES.teCondCancelAfter),
        },
      };
    }
    case "adv-te-4":
      if ((miss = need(a.teCond?.seq, "the conditional MPT escrow"))) return { skip: miss };
      return {
        tx: {
          TransactionType: "EscrowFinish",
          Account: O,
          Owner: H,
          OfferSequence: a.teCond!.seq,
          Condition: a.teCond!.condition,
          Fulfillment: a.teCond!.fulfillment,
        },
        minFeeDrops: fulfillmentFeeDrops(a.teCond!.fulfillment),
      };
    case "adv-te-5":
      if ((miss = need(a.teFinish?.seq, "the timed MPT escrow"))) return { skip: miss };
      return {
        tx: { TransactionType: "EscrowFinish", Account: O, Owner: H, OfferSequence: a.teFinish!.seq },
        notBeforeUnix: a.teFinish!.finishAfter + GATES.margin,
      };
    case "adv-te-6":
      if ((miss = need(a.teCancel?.seq, "the cancel-target MPT escrow"))) return { skip: miss };
      return {
        tx: { TransactionType: "EscrowCancel", Account: H, Owner: H, OfferSequence: a.teCancel!.seq },
        notBeforeUnix: a.teCancel!.cancelAfter + GATES.margin,
      };
    case "adv-mpt-top":
      if ((miss = need(a.mptId, "the MPT issuance"))) return { skip: miss };
      return { tx: { TransactionType: "Payment", Account: O, Destination: H, Amount: mpt(a.mptId!, units(40)) } };
    case "adv-v-1":
      if ((miss = need(a.mptId, "the MPT issuance") || need(a.domainId, "the permissioned domain"))) return { skip: miss };
      a.vaultSubUnix = now + GATES.vaultSubscription;
      return {
        tx: {
          TransactionType: "VaultCreate",
          Account: O,
          Asset: { mpt_issuance_id: a.mptId },
          Flags: TF_VAULT_PRIVATE,
          VaultKind: 1,
          SubscriptionDate: toRipple(now + GATES.vaultSubscription),
          RedemptionDate: toRipple(now + GATES.vaultRedemption),
          DomainID: a.domainId,
          MPTokenMetadata: textHex(vaultShareMetadataJson()),
        },
      };
    case "adv-v-2":
      if ((miss = need(a.vaultId, "the vault"))) return { skip: miss };
      return { tx: { TransactionType: "VaultDeposit", Account: H, VaultID: a.vaultId, Amount: mpt(a.mptId!, units(20)) } };
    case "adv-v-3":
      if ((miss = need(a.vaultId, "the vault"))) return { skip: miss };
      return { tx: { TransactionType: "VaultSet", Account: O, VaultID: a.vaultId, AssetsMaximum: "1000000000" } };
    case "adv-v-4":
      if ((miss = need(a.vaultId, "the vault"))) return { skip: miss };
      return { tx: { TransactionType: "VaultWithdraw", Account: H, VaultID: a.vaultId, Amount: mpt(a.mptId!, units(2)) } };
    case "adv-ln-1":
      if ((miss = need(a.vaultId, "the vault"))) return { skip: miss };
      return { tx: { TransactionType: "LoanBrokerSet", Account: O, VaultID: a.vaultId } };
    case "adv-ln-2":
      if ((miss = need(a.brokerId, "the loan broker"))) return { skip: miss };
      return {
        tx: { TransactionType: "LoanBrokerCoverDeposit", Account: O, LoanBrokerID: a.brokerId, Amount: mpt(a.mptId!, units(2)) },
      };
    case "adv-ln-3":
      if ((miss = need(a.brokerId, "the loan broker"))) return { skip: miss };
      return {
        tx: {
          TransactionType: "LoanSet",
          Account: O,
          Counterparty: H,
          LoanBrokerID: a.brokerId,
          PrincipalRequested: "1000",
          PaymentTotal: 2,
          PaymentInterval: 60,
          GracePeriod: 60,
        },
        cosign: "H",
        notBeforeUnix: (a.vaultSubUnix || 0) + GATES.margin,
      };
    case "adv-ln-4":
    case "adv-ln-5":
      if ((miss = need(a.loanId, "the loan"))) return { skip: miss };
      return { tx: { TransactionType: "LoanPay", Account: H, LoanID: a.loanId, Amount: mpt(a.mptId!, "500") } };
    case "adv-ln-6":
      if ((miss = need(a.loanId, "the loan"))) return { skip: miss };
      return { tx: { TransactionType: "LoanDelete", Account: O, LoanID: a.loanId } };
    case "adv-id-4":
      return { tx: { TransactionType: "AccountSet", Account: O, SetFlag: ASF_DEPOSIT_AUTH } };
    case "adv-id-5":
      if ((miss = need(a.credentialId, "the credential"))) return { skip: miss };
      return {
        tx: {
          TransactionType: "DepositPreauth",
          Account: O,
          AuthorizeCredentials: [{ Credential: { Issuer: O, CredentialType: a.credType } }],
        },
      };
    case "adv-id-6":
      if ((miss = need(a.credentialId, "the credential"))) return { skip: miss };
      return {
        tx: { TransactionType: "Payment", Account: H, Destination: O, Amount: "1000000", CredentialIDs: [a.credentialId] },
      };
    default:
      return { skip: `Unknown step ${id}` };
  }
}

/** Record what a validated tesSUCCESS step leaves behind for later steps. */
export function afterStep(id: string, c: BuildCtx, out: TxOutcome): void {
  const a = c.art;
  const raw = out.raw || {};
  const meta = metaOf(raw) || {};
  switch (id) {
    case "esc-1":
      if (a.escTimed) a.escTimed.seq = out.sequence;
      break;
    case "esc-2":
      if (a.escCond) a.escCond.seq = out.sequence;
      break;
    case "dex-1":
      a.offerSeq = out.sequence;
      break;
    case "nft-1":
      a.nftId = String(meta.nftoken_id || raw.nftoken_id || "") || undefined;
      break;
    case "nft-2":
      a.nftOfferId = String(meta.offer_id || raw.offer_id || "") || createdIndex(raw, "NFTokenOffer");
      break;
    case "adv-id-1":
      a.credentialId = createdIndex(raw, "Credential");
      break;
    case "adv-id-3":
      a.domainId = createdIndex(raw, "PermissionedDomain");
      break;
    case "adv-mpt-1":
      a.mptId =
        String(meta.mpt_issuance_id || raw.mpt_issuance_id || "").toUpperCase() ||
        mptIssuanceIdFor(c.wallets.O.address, out.sequence);
      break;
    case "adv-te-1":
      if (a.teFinish) a.teFinish.seq = out.sequence;
      break;
    case "adv-te-2":
      if (a.teCancel) a.teCancel.seq = out.sequence;
      break;
    case "adv-te-3":
      if (a.teCond) a.teCond.seq = out.sequence;
      break;
    case "adv-v-1":
      a.vaultId = createdIndex(raw, "Vault");
      break;
    case "adv-ln-1":
      a.brokerId = createdIndex(raw, "LoanBroker");
      break;
    case "adv-ln-3":
      a.loanId = createdIndex(raw, "Loan");
      break;
  }
}

/** Result codes worth one retry after a short wait (time gates, ledger close rounding). */
export function retryableAfterWait(code: string): boolean {
  return code === "tecNO_PERMISSION" || code === "tecTOO_SOON";
}

/** EscrowCreate with past FinishAfter/CancelAfter returns tecNO_PERMISSION; rebuild refreshes those times. */
export function retryableEscrowCreateStale(txType: string, code: string): boolean {
  return txType === "EscrowCreate" && code === "tecNO_PERMISSION";
}
