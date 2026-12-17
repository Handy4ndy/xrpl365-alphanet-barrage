/**
 * Confidential voting (AlphaNet ConfidentialVoting) proofs, built only from the portal's existing
 * mpt-crypto port (../xrpl-lab/mptCrypto, mptBulletproof, mptBytes). Those files are not edited, so
 * Devnet behaviour is unchanged. Proven on AlphaNet (NetworkID 24100) on 5 Dec 2026 (wave 4 script,
 * then the wave 5 recipe): BallotCreate, BallotCastVote, BallotFinalize all tesSUCCESS, a tampered
 * vote linkage proof tecBAD_PROOF.
 *
 * What the AlphaNet node (rippled 797495e, mpt-crypto 1.0.2) checks:
 *   BallotCreate   ZKProof = 64 byte Schnorr proof of possession of the tally key (the Convert prover),
 *                  bound to the ballot index sha512Half(0x0058 | owner | Sequence).
 *   BallotCastVote per option: EncryptedVote Enc(m_i, r_i) under the tally key, AmountCommitment
 *                  m_i G + r_i H, ZKProof 192 byte compact standard (Send) sigma with the vacuous balance
 *                  witness (sk 1, pkA G, B1 B2 G, PCb H, balance 0). Top level ZKProof is the aggregated
 *                  bulletproof over the commitments; BlindingFactor = sum of r_i so the node can check
 *                  the votes add up to the voter weight. Context sha512Half(0x4243 | voter | ballot | seq).
 *   BallotFinalize one 64 byte clawback sigma per option proving EncryptedTally[i] decrypts to the
 *                  published weight under the tally key. Context sha512Half(0x4246 | account | ballot | seq).
 *
 * Limit: the node's aggregated bulletproof verifier (mpt-crypto 1.0.2) accepts 1 or 2 values only, and so
 * does the portal prover, so only 2 option ballots can be voted on this node build.
 *
 * Secrets (tally secret key, vote blinding factors) are returned to the caller only; nothing here logs.
 */
import { decodeAccountID } from "ripple-address-codec";
import { clawbackProve, elgamalEncrypt, generateElGamalKeypair, pokSkProve, sendSigmaProve } from "./mptCrypto";
import { bulletproofProveAgg } from "./mptBulletproof";
import { N, be16, be32, concat, fromHex, gMul, hGenerator, intOf, pedersen, ptSer, randomScalar, ser32, sha512Half, toHex, utf8 } from "./mptBytes";

/** Largest ballot this node build can tally (mpt-crypto 1.0.2 aggregated bulletproof, m of 1 or 2). */
export const BALLOT_MAX_OPTIONS_THIS_BUILD = 2;
/** Protocol bounds from BallotCreate.cpp (temINVALID_COUNT outside them). */
export const BALLOT_MIN_OPTIONS = 2;
export const BALLOT_MAX_OPTIONS_PROTOCOL = 8;
/** Proof sizes the node checks (kEcSchnorrProofLength, kEcSendSigmaProofLength, kEcClawbackProofLength). */
export const BALLOT_CREATE_PROOF_BYTES = 64;
export const BALLOT_VOTE_LINK_PROOF_BYTES = 192;
export const BALLOT_FINALIZE_PROOF_BYTES_PER_OPTION = 64;
/** Ciphertext and commitment sizes (kEcGamalEncryptedTotalLength, compressed point). */
export const ELGAMAL_CT_BYTES = 66;
export const COMMITMENT_BYTES = 33;

const up = (b: Uint8Array) => toHex(b).toUpperCase();
const acct = (a: string) => Uint8Array.from(decodeAccountID(a.trim()));

/** Ballot ledger index: sha512Half(be16 0x0058 'X' | owner AccountID | be32 Sequence of the BallotCreate). */
export function ballotIndex(owner: string, sequence: number): string {
  return up(sha512Half(concat(be16(0x58), acct(owner), be32(sequence))));
}

export function ballotCastContext(voter: string, ballotId: string, sequence: number): Uint8Array {
  return sha512Half(concat(be16(0x4243), acct(voter), fromHex(ballotId), be32(sequence)));
}

export function ballotFinalizeContext(account: string, ballotId: string, sequence: number): Uint8Array {
  return sha512Half(concat(be16(0x4246), acct(account), fromHex(ballotId), be32(sequence)));
}

/** Digest field: sha512Half of the question text (any 32 bytes is accepted). */
export function ballotDigest(text: string): string {
  return up(sha512Half(utf8(text)));
}

export type BallotCreateBuild = {
  fields: { TallyPublicKey: string; ZKProof: string };
  ballotId: string;
  tally: { sk: string; pk: string };
};

/** New tally key plus its proof of possession bound to the ballot this BallotCreate will make. */
export function buildBallotCreate(owner: string, sequence: number, existing?: { sk: string; pk: string }): BallotCreateBuild {
  const tally = existing && existing.sk && existing.pk ? existing : generateElGamalKeypair();
  const ballotId = ballotIndex(owner, sequence);
  const pok = pokSkProve(tally.sk, tally.pk, fromHex(ballotId));
  return { fields: { TallyPublicKey: tally.pk.toUpperCase(), ZKProof: up(pok) }, ballotId, tally };
}

export type BallotVoteBuild = {
  EncryptedVotes: { BallotOption: { EncryptedVote: string; AmountCommitment: string; ZKProof: string } }[];
  ZKProof: string;
  BlindingFactor: string;
};

/**
 * Encrypted votes for one voter. votes[i] is the weight put on option i; the votes must add up to the
 * voter's weight (token mode: the voter's public MPT balance) or the node returns tecBAD_PROOF.
 */
export function buildBallotVote(opts: { voter: string; ballotId: string; sequence: number; tallyPk: string; votes: number[] }): BallotVoteBuild {
  const { votes } = opts;
  if (votes.length < 1 || votes.length > BALLOT_MAX_OPTIONS_THIS_BUILD) {
    throw new Error(`This AlphaNet build can only prove votes for ballots with up to ${BALLOT_MAX_OPTIONS_THIS_BUILD} options (got ${votes.length}).`);
  }
  if (votes.some((v) => !Number.isInteger(v) || v < 0)) throw new Error("Each vote must be a whole number of at least 0.");
  const ctx = ballotCastContext(opts.voter, opts.ballotId, opts.sequence);
  const pk = fromHex(opts.tallyPk);
  const G = ptSer(gMul(1n)!);
  const H = ptSer(hGenerator());
  const one = ser32(1n);
  const rs = votes.map(() => randomScalar());
  const EncryptedVotes = votes.map((m, i) => {
    const ct = elgamalEncrypt(m, pk, rs[i]);
    const pc = pedersen(m, rs[i]);
    const link = sendSigmaProve({
      amount: m,
      balance: 0,
      rShared: rs[i],
      skA: one,
      rho: one,
      pkVec: [pk],
      pkA: G,
      C1: ct.subarray(0, 33),
      C2vec: [ct.subarray(33, 66)],
      PCm: pc,
      PCb: H,
      B1: G,
      B2: G,
      contextHash: ctx,
    });
    return { BallotOption: { EncryptedVote: up(ct), AmountCommitment: up(pc), ZKProof: up(link) } };
  });
  const bp = bulletproofProveAgg(votes, rs, ctx);
  let sum = 0n;
  for (const r of rs) sum = (sum + intOf(r)) % N;
  return { EncryptedVotes, ZKProof: up(bp), BlindingFactor: up(ser32(sum)) };
}

/** Read the EncryptedVote ciphertexts out of a Ballot ledger object's EncryptedTally array. */
export function tallyCiphertexts(ballot: Record<string, unknown>): string[] {
  const arr = Array.isArray(ballot.EncryptedTally) ? (ballot.EncryptedTally as Record<string, unknown>[]) : [];
  return arr.map((x) => {
    const inner = (x.BallotOption || x.BallotTally || Object.values(x)[0]) as Record<string, unknown>;
    return String(inner?.EncryptedVote || "");
  });
}

export type BallotFinalizeBuild = {
  Results: { BallotResult: { BallotWeight: string } }[];
  ZKProof: string;
};

/**
 * Finalize proof: one clawback sigma per option over the on-ledger tally ciphertexts, with the published
 * per option weights. results[i] must be the true decrypted tally (the caller decrypts with the tally key).
 */
export function buildBallotFinalize(opts: { account: string; ballotId: string; sequence: number; tally: { sk: string; pk: string }; tallyCts: string[]; results: number[] }): BallotFinalizeBuild {
  if (opts.tallyCts.length !== opts.results.length) throw new Error("Results must have one weight per option.");
  const ctx = ballotFinalizeContext(opts.account, opts.ballotId, opts.sequence);
  const proofs = opts.results.map((m, i) =>
    clawbackProve({ issuerSkHex: opts.tally.sk, issuerPkHex: opts.tally.pk, amount: m, ciphertext66: fromHex(opts.tallyCts[i]), contextHash: ctx }),
  );
  return {
    Results: opts.results.map((m) => ({ BallotResult: { BallotWeight: m.toString(16).toUpperCase() } })),
    ZKProof: up(concat(...proofs)),
  };
}
