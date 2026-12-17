/**
 * UOV wallets must publish PQKeySet once before they can sign. Lazy publish + terNO_PQ_KEY heal.
 */
import { decodeSeed } from "ripple-keypairs";
import { PQKEYSET_FEE_CAP_DROPS, pqKeySetFeeDrops } from "../lib/alphanet/pqFees";
import { uovDeriveKeypair } from "../lib/pq/uov";
import { isRecordOk, runTxStep, type BarrageRecord, type BarrageRpc, type EngineCtx } from "./engine";
import type { FireWallet } from "./sign";

/** Pages account_objects for a PQPublicKey ledger object. */
export async function hasPublishedKey(rpc: BarrageRpc, address: string): Promise<boolean | null> {
  let marker: unknown = undefined;
  try {
    for (let page = 0; page < 8; page++) {
      const r = await rpc({
        command: "account_objects",
        account: address,
        ledger_index: "validated",
        limit: 200,
        ...(marker ? { marker } : {}),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const objs = (r?.account_objects || []) as Array<Record<string, any>>;
      if (objs.some((o) => o?.LedgerEntryType === "PQPublicKey")) return true;
      marker = r?.marker;
      if (!marker) return false;
    }
    return false;
  } catch (e) {
    const err = e as { data?: { error?: string }; message?: string };
    if (err?.data?.error === "actNotFound" || /actNotFound|Account not found/i.test(String(err?.message))) return null;
    throw e;
  }
}

export function keyFormOf(w: FireWallet): string {
  return uovDeriveKeypair(decodeSeed(w.seed).bytes).keyForm;
}

function pqPublishNeedsRetry(record: Pick<BarrageRecord, "validated" | "finalResult" | "submitResult" | "error">): boolean {
  if (record.validated && record.finalResult === "tesSUCCESS") return false;
  return record.submitResult === "tesSUCCESS" && /Not validated by LastLedgerSequence/i.test(record.error || "");
}

export type UovHooks = {
  beforeStep: (w: FireWallet, ctx: EngineCtx) => Promise<void>;
  onNoPqKey: (w: FireWallet, ctx: EngineCtx) => Promise<boolean>;
};

export function makeUovHooks(onRecord: (r: BarrageRecord) => void): UovHooks {
  const confirmed = new Set<string>();

  const publish = async (w: FireWallet, ctx: EngineCtx): Promise<boolean> => {
    const keyForm = keyFormOf(w);
    const step = {
      id: `uov-pub-${String(w.role).toLowerCase()}`,
      source: "uov-publish",
      block: "setup" as const,
      kind: "tx" as const,
      txType: "PQKeySet",
      title: "PQKeySet (UOV key publish)",
      role: w.role,
    };
    const fee = await ctx.rpc({ command: "fee" }).catch(() => ({}));
    let floor = pqKeySetFeeDrops(fee, keyForm.length);
    const sleep = ctx.sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let attempt = 0; attempt < 6; attempt++) {
      const { record } = await runTxStep(
        step,
        { tx: { TransactionType: "PQKeySet", PQPublicKey: keyForm }, minFeeDrops: floor },
        { ...ctx, maxFeeDrops: PQKEYSET_FEE_CAP_DROPS },
      );
      record.tag = "alpha";
      record.area = "Quantum signing";
      record.title = "PQKeySet: publish UOV key";
      record.expected = "tesSUCCESS";
      record.note = [`UOV key publish (${keyForm.length / 2} B), fee ${record.feeDrops} drops`, record.note]
        .filter(Boolean)
        .join(". ");
      if (!isRecordOk(record) && pqPublishNeedsRetry(record)) {
        let onLedger = false;
        for (let poll = 0; poll < 3; poll++) {
          await sleep(2000);
          if (await hasPublishedKey(ctx.rpc, w.address).catch(() => false)) {
            onLedger = true;
            break;
          }
        }
        if (onLedger) {
          record.validated = true;
          record.finalResult = "tesSUCCESS";
          record.error = "";
          record.note = `${record.note} Validated on a later ledger.`.trim();
        } else if (attempt < 5) {
          record.note = `${record.note} Retrying publish.`.trim();
          continue;
        }
      }
      record.outcome = isRecordOk(record) ? "ok" : "unexpected";
      onRecord(record);
      if (isRecordOk(record)) {
        confirmed.add(w.address);
        return true;
      }
      const code = record.finalResult || record.submitResult;
      if (!/fee|tefMAX_FEE|telINSUF_FEE/i.test(code) || floor >= PQKEYSET_FEE_CAP_DROPS) return false;
      floor = Math.min(PQKEYSET_FEE_CAP_DROPS, floor * 4);
    }
    return false;
  };

  const beforeStep = async (w: FireWallet, ctx: EngineCtx): Promise<void> => {
    if (w.keyType !== "uov" || confirmed.has(w.address)) return;
    const has = await hasPublishedKey(ctx.rpc, w.address).catch(() => false);
    if (has === null) return;
    if (has) {
      confirmed.add(w.address);
      return;
    }
    await publish(w, ctx);
  };

  const onNoPqKey = async (w: FireWallet, ctx: EngineCtx): Promise<boolean> => {
    if (w.keyType !== "uov") return false;
    confirmed.delete(w.address);
    const has = await hasPublishedKey(ctx.rpc, w.address).catch(() => false);
    if (has) {
      confirmed.add(w.address);
      return true;
    }
    return publish(w, ctx);
  };

  return { beforeStep, onNoPqKey };
}
