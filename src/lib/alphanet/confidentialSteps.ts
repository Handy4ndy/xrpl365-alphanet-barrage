/**
 * AlphaNet confidential MPT + ballot proof builders for browser Barrage.
 * Adapted from Devnet frontend confidentialSteps / confidentialCore / confMptFillLocal.
 * Uses Barrage WebSocket Rpc only (no portal CORS proxy, no labJsonRpc).
 *
 * Live AlphaNet (ConfidentialTransferLattice ON) rejects classic EC IssuerEncryptionKey /
 * ZKProof with temMALFORMED — lattice-only path. Fire omits classic EC conf cards until
 * Lether browser proofs land (see alphaPlan CLASSIC_CONF_EC_CARD_IDS).
 * HolderKeyUpdate and MirrorUpdate still send placeholder proofs (node does not verify them yet).
 */
import type { ConfStep } from "./types";
import {
  fillClawbackLocal,
  fillConvertBackLocal,
  fillConvertLocal,
  fillSendLocal,
} from "./conf/confMptFill";
import type { ConfMptKeyRecord } from "./conf/confMptTypes";
import {
  MemoryKeyStore,
  buildBallotCreateTx,
  buildBallotFinalizeTx,
  buildBallotVoteTx,
  buildHolderKeyRotate,
  buildIssuerKey,
  buildMirrorUpdateIssuer,
  issuanceOf,
  mptokenOf,
  pickKey,
  recordBaseBinding,
  slotHolder,
  slotIssuer,
  type Rpc as CoreRpc,
} from "./conf/confidentialCore";

export type { ConfStep };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Rpc = (method: string, params?: Record<string, any>) => Promise<Record<string, unknown>>;

type Label = "A" | "B" | "C" | "D";

/** Per-lane ElGamal secrets and current ballot id (memory only). */
export type ConfSession = { keys: MemoryKeyStore; ballotId: string };

export const createConfSession = (): ConfSession => ({ keys: new MemoryKeyStore(), ballotId: "" });

export function clearRecipeConfKeys(session?: ConfSession): void {
  if (!session) return;
  session.keys.clear();
  session.ballotId = "";
}

function tamperHex(hex: string): string {
  const c = hex[10] === "0" ? "1" : "0";
  return hex.slice(0, 10) + c + hex.slice(11);
}

async function storedFor(
  account: string,
  issuanceId: string,
  keys: MemoryKeyStore,
  rpc: Rpc,
): Promise<ConfMptKeyRecord> {
  const coreRpc = rpc as CoreRpc;
  const iss = await issuanceOf(coreRpc, issuanceId);
  const mpt = await mptokenOf(coreRpc, account, issuanceId).catch(() => null);
  const issuer = pickKey(keys, slotIssuer(issuanceId), iss?.IssuerEncryptionKey);
  const holder = pickKey(keys, slotHolder(account, issuanceId), mpt?.HolderEncryptionKey);
  return {
    issuerPublicKey: String(iss?.IssuerEncryptionKey || ""),
    issuerSecretKey: issuer?.sk,
    holderPublicKey: holder?.pk,
    holderSecretKey: holder?.sk,
  };
}

/**
 * Build confidential fields for a recipe step. `rpc` must be Barrage's WebSocket-backed Rpc.
 * Returns fields to merge into the tx (including Sequence when a proof binds it).
 */
export async function buildConfStep(
  step: ConfStep,
  tx: Record<string, unknown>,
  signer: string,
  wallets: Record<string, { address: string }>,
  onLog: (s: string) => void = () => {},
  session: ConfSession = createConfSession(),
  rpc?: Rpc,
): Promise<Record<string, unknown>> {
  if (!rpc) throw new Error("buildConfStep requires Barrage WebSocket Rpc.");
  const keys = session.keys;
  const id = String(tx.MPTokenIssuanceID || "").toUpperCase();
  const coreRpc = rpc as CoreRpc;
  const addr = (l: Label) => {
    const w = wallets[l];
    if (!w) throw new Error(`Wallet ${l} is not ready.`);
    return w.address;
  };
  const done = (fields: Record<string, unknown>, notes: string[]) => {
    for (const n of notes) onLog(n);
    return fields;
  };
  switch (step.kind) {
    case "issuerKey": {
      const b = buildIssuerKey(keys, id);
      return done(b.fields, b.notes);
    }
    case "convert": {
      const stored = await storedFor(signer, id, keys, rpc);
      const r = await fillConvertLocal({
        rpc,
        account: signer,
        issuanceId: id,
        amount: String(step.amount),
        stored,
      });
      if (r.keys.holderSecretKey && r.keys.holderPublicKey) {
        keys.add(slotHolder(signer, id), { sk: r.keys.holderSecretKey, pk: r.keys.holderPublicKey });
      }
      // Sequence must be the one fillConvertLocal bound into ZKProof (not a second account_info).
      const seq = Number(r.fields.Sequence);
      await recordBaseBinding(coreRpc, "ConfidentialMPTConvert", signer, id, r.fields.ZKProof, seq);
      return done({ ...r.fields }, r.notes);
    }
    case "merge":
      return { MPTokenIssuanceID: id };
    case "send": {
      const stored = await storedFor(signer, id, keys, rpc);
      const r = await fillSendLocal({
        rpc,
        account: signer,
        issuanceId: id,
        destination: addr(step.to),
        amount: String(step.amount),
        stored,
      });
      const f: Record<string, unknown> = { ...r.fields };
      const seq = Number(r.fields.Sequence);
      await recordBaseBinding(coreRpc, "ConfidentialMPTSend", signer, id, r.fields.ZKProof, seq);
      if (step.tamper) f.ZKProof = tamperHex(String(f.ZKProof));
      return done(f, step.tamper ? ["Proof deliberately altered: the node should answer tecBAD_PROOF."] : r.notes);
    }
    case "convertBack": {
      const stored = await storedFor(signer, id, keys, rpc);
      const r = await fillConvertBackLocal({
        rpc,
        account: signer,
        issuanceId: id,
        amount: String(step.amount),
        stored,
      });
      const seq = Number(r.fields.Sequence);
      await recordBaseBinding(coreRpc, "ConfidentialMPTConvertBack", signer, id, r.fields.ZKProof, seq);
      return done({ ...r.fields }, r.notes);
    }
    case "clawback": {
      const stored = await storedFor(signer, id, keys, rpc);
      const r = await fillClawbackLocal({
        rpc,
        account: signer,
        issuanceId: id,
        holder: addr(step.holder),
        stored,
      });
      const seq = Number(r.fields.Sequence);
      await recordBaseBinding(coreRpc, "ConfidentialMPTClawback", signer, id, r.fields.ZKProof, seq);
      return done({ ...r.fields }, r.notes);
    }
    case "holderKeyRotate": {
      const b = await buildHolderKeyRotate(coreRpc, keys, signer, id);
      return done(b.fields, b.notes);
    }
    case "mirrorIssuer": {
      const b = await buildMirrorUpdateIssuer(coreRpc, keys, signer, addr(step.holder), id);
      return done(b.fields, b.notes);
    }
    case "ballotCreate": {
      const b = await buildBallotCreateTx(coreRpc, keys, {
        owner: signer,
        issuanceId: id,
        optionCount: step.optionCount,
        openInSec: step.openInSec,
        closeInSec: step.closeInSec,
        question: step.question,
      });
      session.ballotId = b.ballotId;
      return done(b.fields, b.notes);
    }
    case "ballotVote": {
      if (!session.ballotId) throw new Error("No ballot was created earlier in this run.");
      const b = await buildBallotVoteTx(coreRpc, signer, session.ballotId, {
        minority: step.minority,
        wait: true,
        onStatus: onLog,
      });
      const f = { ...b.fields };
      if (step.tamper) {
        const ev = (f.EncryptedVotes as { BallotOption: { ZKProof: string } }[]).map((x, i) =>
          i === 0 ? { BallotOption: { ...x.BallotOption, ZKProof: tamperHex(x.BallotOption.ZKProof) } } : x,
        );
        f.EncryptedVotes = ev;
      }
      return done(
        f,
        step.tamper ? ["Vote linkage proof deliberately altered: the node should answer tecBAD_PROOF."] : b.notes,
      );
    }
    case "ballotFinalize": {
      if (!session.ballotId) throw new Error("No ballot was created earlier in this run.");
      const b = await buildBallotFinalizeTx(coreRpc, keys, signer, session.ballotId, {
        wait: true,
        onStatus: onLog,
      });
      return done(b.fields, b.notes);
    }
    case "ballotDelete":
      if (!session.ballotId) throw new Error("No ballot was created earlier in this run.");
      return { BallotID: session.ballotId };
  }
}
