/**
 * Browser XRPLF/mpt-crypto (XLS-0096). No WSL.
 * Convert (PoK), Send (compact 192 + BP 754), ConvertBack (compact 128 + BP 688),
 * Clawback (compact 64).
 */
import * as secp from "@noble/secp256k1";
import { decodeAccountID } from "ripple-address-codec";
import { bulletproofProveAgg } from "./mptBulletproof";
import {
  type Bytes,
  addMod,
  asBytes,
  be16,
  be32,
  concat,
  deterministicNonces,
  fromHex,
  gMul,
  hGenerator,
  intOf,
  mulMod,
  N,
  pedersen,
  ptAdd,
  ptMul,
  ptParse,
  ptSer,
  randomScalar,
  reduce32,
  reduce32Nz,
  ser32,
  sha256,
  sha512Half,
  toHex,
  u64Scalar,
  utf8,
} from "./mptBytes";

const DOMAIN_POK = utf8("CMPT_POK_SK_REGISTER");
const DOMAIN_CLAW = utf8("CMPT_CLAWBACK_SIGMA");
const DOMAIN_SEND = utf8("CMPT_SEND_SIGMA");
const DOMAIN_CB = utf8("CMPT_CONVERTBACK_SIGMA");
const TT_CONVERT = 85;
const TT_CONVERT_BACK = 87;
const TT_SEND = 88;
const TT_CLAWBACK = 89;

function accountId20(classic: string): Bytes {
  return asBytes(decodeAccountID(classic));
}

export { toHex, fromHex };

export function isCompressedPubkeyHex(raw?: string): boolean {
  const t = String(raw || "")
    .trim()
    .replace(/^0x/i, "");
  return t.length === 66 && /^[0-9A-Fa-f]+$/.test(t) && !/^0+$/i.test(t);
}

export function generateElGamalKeypair(): { sk: string; pk: string } {
  const sk = asBytes(secp.utils.randomSecretKey());
  const pk = asBytes(secp.getPublicKey(sk, true));
  return { sk: toHex(sk), pk: toHex(pk) };
}

export function elgamalEncrypt(
  amount: number | bigint,
  pubKeyQ: Bytes,
  blinding: Bytes,
): Bytes {
  const r = intOf(blinding);
  const C1 = gMul(r);
  if (!C1) throw new Error("elgamal C1 infinity");
  let C2 = ptMul(ptParse(pubKeyQ), r);
  const m = typeof amount === "bigint" ? amount : BigInt(amount);
  if (m !== 0n) C2 = ptAdd(gMul(m), C2);
  if (!C2) throw new Error("elgamal C2 infinity");
  return concat(ptSer(C1), ptSer(C2));
}

/**
 * Decrypt lab-scale ElGamal amount (C1||C2, 66B compressed) under holder sk.
 * Spending / inbox ciphertexts encrypt a small integer - brute-force DL up to maxAmount.
 */
export function elgamalDecryptAmount(
  skHex: string,
  ctHex: string,
  maxAmount = 1_000_000,
): number {
  const sk = fromHex(skHex);
  const ct = fromHex(ctHex);
  if (ct.length < 66) throw new Error("ElGamal ciphertext too short");
  const C1 = ptParse(ct.subarray(0, 33));
  const C2 = ptParse(ct.subarray(33, 66));
  const skC1 = ptMul(C1, intOf(sk));
  // mG = C2 - sk*C1
  const mG = skC1 ? ptAdd(C2, skC1.negate()) : C2;
  if (!mG) return 0;
  const target = ptSer(mG);
  // m=0 -> infinity already handled; start 1..max, also check 0 via null path above
  for (let m = 1; m <= maxAmount; m++) {
    const g = gMul(BigInt(m));
    if (g && toHex(ptSer(g)) === toHex(target)) return m;
  }
  // equality via bytes for m=0 already returned; if target is G*0 somehow
  throw new Error(
    `Could not decrypt ElGamal amount (not in 0..${maxAmount}). Stored plaintextBalance may be required.`,
  );
}

export function getConvertContextHash(
  accountClassic: string,
  issuanceIdHex: string,
  sequence: number,
): Bytes {
  const acc = accountId20(accountClassic);
  const iss = fromHex(issuanceIdHex);
  return sha512Half(concat(be16(TT_CONVERT), acc, iss, be32(sequence), acc, be32(0)));
}

export function getConvertBackContextHash(
  accountClassic: string,
  issuanceIdHex: string,
  sequence: number,
  version: number,
): Bytes {
  const acc = accountId20(accountClassic);
  const iss = fromHex(issuanceIdHex);
  return sha512Half(
    concat(be16(TT_CONVERT_BACK), acc, iss, be32(sequence), acc, be32(version >>> 0)),
  );
}

export function getSendContextHash(
  accountClassic: string,
  issuanceIdHex: string,
  sequence: number,
  destClassic: string,
  version: number,
): Bytes {
  const acc = accountId20(accountClassic);
  const dest = accountId20(destClassic);
  const iss = fromHex(issuanceIdHex);
  return sha512Half(
    concat(be16(TT_SEND), acc, iss, be32(sequence), dest, be32(version >>> 0)),
  );
}

export function getClawbackContextHash(
  issuerClassic: string,
  issuanceIdHex: string,
  sequence: number,
  holderClassic: string,
): Bytes {
  const acc = accountId20(issuerClassic);
  const holder = accountId20(holderClassic);
  const iss = fromHex(issuanceIdHex);
  return sha512Half(
    concat(be16(TT_CLAWBACK), acc, iss, be32(sequence), holder, be32(0)),
  );
}

export function pokSkProve(skHex: string, pkHex: string, contextId: Bytes): Bytes {
  const sk = fromHex(skHex);
  const pk = fromHex(pkHex);
  const k = asBytes(secp.utils.randomSecretKey());
  const T = asBytes(secp.getPublicKey(k, true));
  const e = reduce32Nz(sha256(DOMAIN_POK, pk, T, contextId));
  const sN = addMod(intOf(k), mulMod(intOf(e), intOf(sk)));
  return concat(e, ser32(sN));
}

export function clawbackProve(opts: {
  issuerSkHex: string;
  issuerPkHex: string;
  amount: number;
  ciphertext66: Bytes;
  contextHash: Bytes;
}): Bytes {
  const sk = fromHex(opts.issuerSkHex);
  const P = fromHex(opts.issuerPkHex);
  const C1 = opts.ciphertext66.subarray(0, 33);
  const C2 = opts.ciphertext66.subarray(33, 66);
  const k = asBytes(secp.utils.randomSecretKey());
  const T1 = asBytes(secp.getPublicKey(k, true));
  const T2p = ptMul(ptParse(C1), intOf(k));
  if (!T2p) throw new Error("claw T2 infinity");
  const T2 = ptSer(T2p);
  const mG =
    opts.amount > 0
      ? ptSer(gMul(BigInt(opts.amount))!)
      : new Uint8Array(33);
  const e = reduce32Nz(
    sha256(DOMAIN_CLAW, P, C1, C2, mG, T1, T2, opts.contextHash),
  );
  const zN = addMod(intOf(k), mulMod(intOf(e), intOf(sk)));
  return concat(e, ser32(zN));
}

export type ConvertPayload = {
  HolderEncryptedAmount: string;
  IssuerEncryptedAmount: string;
  BlindingFactor: string;
  MPTAmount: string;
  HolderEncryptionKey: string;
  ZKProof: string;
  sk: string;
  pk: string;
};

export async function buildConvertPayload(opts: {
  accountClassic: string;
  issuanceIdHex: string;
  sequence: number;
  amount?: number;
  issuerPubKeyHex: string;
  existingKeypair?: { sk: string; pk: string } | null;
}): Promise<ConvertPayload> {
  const amount = opts.amount ?? 0;
  const pair = opts.existingKeypair || generateElGamalKeypair();
  const blinding = randomScalar();
  const contextHash = getConvertContextHash(
    opts.accountClassic,
    opts.issuanceIdHex,
    opts.sequence,
  );
  const holderCt = elgamalEncrypt(amount, fromHex(pair.pk), blinding);
  const issuerCt = elgamalEncrypt(amount, fromHex(opts.issuerPubKeyHex), blinding);
  const zk = pokSkProve(pair.sk, pair.pk, contextHash);
  return {
    HolderEncryptedAmount: toHex(holderCt),
    IssuerEncryptedAmount: toHex(issuerCt),
    BlindingFactor: toHex(blinding),
    MPTAmount: String(amount),
    HolderEncryptionKey: pair.pk.replace(/^0x/i, "").toUpperCase(),
    ZKProof: toHex(zk),
    sk: pair.sk.replace(/^0x/i, "").toUpperCase(),
    pk: pair.pk.replace(/^0x/i, "").toUpperCase(),
  };
}

function hashPts(pts: Bytes[], extra?: Bytes): Bytes {
  return extra ? sha256(...pts, extra) : sha256(...pts);
}

/** Compact convert-back sigma (128 B): e || z_b || z_rho || z_sk */
export function convertBackSigmaProve(opts: {
  skA: Bytes;
  pkA: Bytes;
  balance: number;
  rho: Bytes;
  B1: Bytes;
  B2: Bytes;
  PCb: Bytes;
  contextHash: Bytes;
}): Bytes {
  const bScalar = u64Scalar(opts.balance);
  const stmt = hashPts([opts.pkA, opts.B1, opts.B2, opts.PCb], opts.contextHash);
  const witness = concat(bScalar, opts.rho, opts.skA);
  const [tB, tSk, tRho] = deterministicNonces(3, witness, stmt, DOMAIN_CB);
  const Tsk1 = gMul(intOf(tSk!));
  const Tsk2 = ptAdd(gMul(intOf(tB!)), ptMul(ptParse(opts.B1), intOf(tSk!)));
  const Tb = ptAdd(gMul(intOf(tB!)), ptMul(hGenerator(), intOf(tRho!)));
  if (!Tsk1 || !Tsk2 || !Tb) throw new Error("convertback T infinity");
  const e = reduce32(
    sha256(
      DOMAIN_CB,
      opts.pkA,
      opts.B1,
      opts.B2,
      opts.PCb,
      ptSer(Tsk1),
      ptSer(Tsk2),
      ptSer(Tb),
      opts.contextHash,
    ),
  );
  const eN = intOf(e);
  const zB = ser32(addMod(intOf(tB!), mulMod(eN, intOf(bScalar))));
  const zRho = ser32(addMod(intOf(tRho!), mulMod(eN, intOf(opts.rho))));
  const zSk = ser32(addMod(intOf(tSk!), mulMod(eN, intOf(opts.skA))));
  return concat(e, zB, zRho, zSk);
}

/** Compact send sigma (192 B): e || z_m || z_r || z_b || z_rho || z_sk */
export function sendSigmaProve(opts: {
  amount: number;
  balance: number;
  rShared: Bytes;
  skA: Bytes;
  rho: Bytes;
  pkVec: Bytes[];
  pkA: Bytes;
  C1: Bytes;
  C2vec: Bytes[];
  PCm: Bytes;
  PCb: Bytes;
  B1: Bytes;
  B2: Bytes;
  contextHash: Bytes;
}): Bytes {
  const n = opts.pkVec.length;
  const mScalar = u64Scalar(opts.amount);
  const bScalar = u64Scalar(opts.balance);
  const stmtParts = [
    ...opts.pkVec,
    opts.pkA,
    opts.C1,
    ...opts.C2vec,
    opts.PCm,
    opts.PCb,
    opts.B1,
    opts.B2,
  ];
  const stmt = hashPts(stmtParts, opts.contextHash);
  const witness = concat(opts.skA, opts.rShared, mScalar, bScalar, opts.rho);
  const [alpha, beta, gamma, delta, epsilon] = deterministicNonces(
    5,
    witness,
    stmt,
    DOMAIN_SEND,
  );
  const T1 = gMul(intOf(alpha!));
  const betaG = gMul(intOf(beta!));
  const T2: Bytes[] = [];
  for (let i = 0; i < n; i++) {
    const p = ptAdd(ptMul(ptParse(opts.pkVec[i]!), intOf(alpha!)), betaG);
    if (!p) throw new Error("send T2 infinity");
    T2.push(ptSer(p));
  }
  const Tm = ptAdd(betaG, ptMul(hGenerator(), intOf(alpha!)));
  const K1 = gMul(intOf(gamma!));
  const Tb = ptAdd(gMul(intOf(epsilon!)), ptMul(hGenerator(), intOf(delta!)));
  const K2 = ptAdd(ptMul(ptParse(opts.B1), intOf(gamma!)), gMul(intOf(epsilon!)));
  if (!T1 || !Tm || !K1 || !Tb || !K2) throw new Error("send T infinity");
  const e = reduce32(
    sha256(
      DOMAIN_SEND,
      ...opts.pkVec,
      opts.pkA,
      opts.C1,
      ...opts.C2vec,
      opts.PCm,
      opts.PCb,
      opts.B1,
      opts.B2,
      ptSer(T1),
      ...T2,
      ptSer(Tm),
      ptSer(Tb),
      ptSer(K1),
      ptSer(K2),
      opts.contextHash,
    ),
  );
  const eN = intOf(e);
  const zM = ser32(addMod(intOf(beta!), mulMod(eN, intOf(mScalar))));
  const zR = ser32(addMod(intOf(alpha!), mulMod(eN, intOf(opts.rShared))));
  const zB = ser32(addMod(intOf(epsilon!), mulMod(eN, intOf(bScalar))));
  const zRho = ser32(addMod(intOf(delta!), mulMod(eN, intOf(opts.rho))));
  const zSk = ser32(addMod(intOf(gamma!), mulMod(eN, intOf(opts.skA))));
  return concat(e, zM, zR, zB, zRho, zSk);
}

export function buildConvertBackProof(opts: {
  holderSkHex: string;
  holderPkHex: string;
  issuerPkHex: string;
  amount: number;
  balance: number;
  spendingCtHex: string;
  contextHashHex: string;
}): {
  ZKProof: string;
  BalanceCommitment: string;
  HolderEncryptedAmount: string;
  IssuerEncryptedAmount: string;
  BlindingFactor: string;
  MPTAmount: string;
} {
  if (opts.amount > opts.balance) throw new Error("convertBack amount > balance");
  const rho = randomScalar();
  const rW = randomScalar();
  const sk = fromHex(opts.holderSkHex);
  const pk = fromHex(opts.holderPkHex);
  const spending = fromHex(opts.spendingCtHex);
  const B1 = spending.subarray(0, 33);
  const B2 = spending.subarray(33, 66);
  const pcB = pedersen(opts.balance, rho);
  const ctx = fromHex(opts.contextHashHex);
  const sigma = convertBackSigmaProve({
    skA: sk,
    pkA: pk,
    balance: opts.balance,
    rho,
    B1,
    B2,
    PCb: pcB,
    contextHash: ctx,
  });
  const rem = opts.balance - opts.amount;
  const bp = bulletproofProveAgg([rem], [rho], ctx);
  const proof = concat(sigma, bp);
  if (proof.length !== 816) throw new Error(`convertBack proof ${proof.length}`);
  return {
    ZKProof: toHex(proof),
    BalanceCommitment: toHex(pcB),
    HolderEncryptedAmount: toHex(elgamalEncrypt(opts.amount, pk, rW)),
    IssuerEncryptedAmount: toHex(elgamalEncrypt(opts.amount, fromHex(opts.issuerPkHex), rW)),
    BlindingFactor: toHex(rW),
    MPTAmount: String(opts.amount),
  };
}

export function buildSendProof(opts: {
  holderSkHex: string;
  holderPkHex: string;
  destPkHex: string;
  issuerPkHex: string;
  amount: number;
  balance: number;
  spendingCtHex: string;
  contextHashHex: string;
}): {
  ZKProof: string;
  AmountCommitment: string;
  BalanceCommitment: string;
  SenderEncryptedAmount: string;
  DestinationEncryptedAmount: string;
  IssuerEncryptedAmount: string;
} {
  if (opts.amount > opts.balance) throw new Error("send amount > balance");
  const rho = randomScalar();
  const rTx = randomScalar();
  const sk = fromHex(opts.holderSkHex);
  const pk = fromHex(opts.holderPkHex);
  const destPk = fromHex(opts.destPkHex);
  const issuerPk = fromHex(opts.issuerPkHex);
  const spending = fromHex(opts.spendingCtHex);
  const B1 = spending.subarray(0, 33);
  const B2 = spending.subarray(33, 66);
  const pcB = pedersen(opts.balance, rho);
  const pcM = pedersen(opts.amount, rTx);
  const senderCt = elgamalEncrypt(opts.amount, pk, rTx);
  const destCt = elgamalEncrypt(opts.amount, destPk, rTx);
  const issuerCt = elgamalEncrypt(opts.amount, issuerPk, rTx);
  const ctx = fromHex(opts.contextHashHex);
  const sigma = sendSigmaProve({
    amount: opts.amount,
    balance: opts.balance,
    rShared: rTx,
    skA: sk,
    rho,
    pkVec: [pk, destPk, issuerPk],
    pkA: pk,
    C1: senderCt.subarray(0, 33),
    C2vec: [
      senderCt.subarray(33, 66),
      destCt.subarray(33, 66),
      issuerCt.subarray(33, 66),
    ],
    PCm: pcM,
    PCb: pcB,
    B1,
    B2,
    contextHash: ctx,
  });
  const rem = opts.balance - opts.amount;
  const rhoRem = ser32((intOf(rho) + (N - (intOf(rTx) % N))) % N);
  const bp = bulletproofProveAgg([opts.amount, rem], [rTx, rhoRem], ctx);
  const proof = concat(sigma, bp);
  if (proof.length !== 946) throw new Error(`send proof ${proof.length}`);
  return {
    ZKProof: toHex(proof),
    AmountCommitment: toHex(pcM),
    BalanceCommitment: toHex(pcB),
    SenderEncryptedAmount: toHex(senderCt),
    DestinationEncryptedAmount: toHex(destCt),
    IssuerEncryptedAmount: toHex(issuerCt),
  };
}
