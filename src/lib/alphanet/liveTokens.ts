/**
 * Live unwind tokens for Alpha rails (shares, balances, margin). Uses injectable RPC.
 */
import { resolveRecipeTx, type SessionWallet, type StepRun } from "./runner";

export type LiveRpc = (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

let rpcImpl: LiveRpc = async () => null;

/** Wire Barrage WebSocket RPC before a rail lap. */
export function setLiveTokensRpc(rpc: LiveRpc): void {
  rpcImpl = rpc;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function runEnv(r: StepRun): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw = r.raw as any;
  return raw?.result || raw || {};
}

async function mptBalance(account: string, issuance: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = await rpcImpl("ledger_entry", {
    mptoken: { mpt_issuance_id: issuance, account },
    ledger_index: "validated",
  }).catch(() => null);
  return String(r?.node?.MPTAmount ?? "0");
}

export async function liveTokens(
  v: unknown,
  w: Record<string, SessionWallet>,
  runs: StepRun[],
  parent?: Record<string, unknown>,
): Promise<unknown> {
  if (Array.isArray(v)) return Promise.all(v.map((x) => liveTokens(x, w, runs)));
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) out[k] = await liveTokens(x, w, runs, o);
    return out;
  }
  if (typeof v !== "string") return v;
  const m = v.match(/^\{\{(shares|lineBal|mptBal|mptOf|seqOf|margin|zeroMpt):([^}]+)\}\}$/);
  if (!m) return v;
  const [kind, arg] = [m[1], m[2]];
  const addr = (L: string) => {
    const a = w[L]?.address;
    if (!a) throw new Error(`Wallet ${L} is not ready.`);
    return a;
  };
  if (kind === "mptOf" || kind === "seqOf") {
    const r = [...runs].reverse().find((x) => x.stepId === arg);
    if (!r) throw new Error(`Step ${arg} has not run on this set yet.`);
    const env = runEnv(r);
    const val = kind === "mptOf" ? env.meta?.mpt_issuance_id : env.tx_json?.Sequence || env.tx_json?.TicketSequence;
    if (val == null) {
      throw new Error(`Step ${arg} did not report ${kind === "mptOf" ? "an MPT issuance id" : "a sequence"}.`);
    }
    return kind === "seqOf" ? Number(val) : String(val);
  }
  if (kind === "zeroMpt") {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r: any = await rpcImpl("account_objects", {
      account: addr(arg),
      type: "mptoken",
      ledger_index: "validated",
    }).catch(() => null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const z = (r?.account_objects || []).find(
      (x: any) => x.LedgerEntryType === "MPToken" && Number(x.MPTAmount || 0) === 0,
    );
    return String(z?.MPTokenIssuanceID || "0".repeat(48));
  }
  if (kind === "mptBal") {
    const iid = String(await resolveRecipeTx({ x: "{{mpt}}" }, w, runs).then((r) => r.x));
    return mptBalance(addr(arg), iid);
  }
  if (kind === "shares") {
    const [L, which] = arg.split(":");
    const vid = String(
      (await resolveRecipeTx({ x: which === "first" ? "{{first:Vault}}" : "{{obj:Vault}}" }, w, runs)).x,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const vr: any = await rpcImpl("ledger_entry", { index: vid, ledger_index: "validated" }).catch(() => null);
    const share = vr?.node?.ShareMPTID;
    if (!share) throw new Error("The vault is not on ledger any more (nothing to withdraw).");
    return { mpt_issuance_id: share, value: await mptBalance(addr(L), String(share)) };
  }
  if (kind === "lineBal") {
    const [L, I] = arg.split(":");
    const cur = String(parent?.currency || "");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r: any = await rpcImpl("account_lines", {
      account: addr(L),
      peer: addr(I),
      ledger_index: "validated",
    }).catch(() => null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const line = (r?.lines || []).find((x: any) => x.currency === cur);
    const bal = Number(line?.balance || 0);
    return String(bal > 0 ? line.balance : "0");
  }
  const ex = String((await resolveRecipeTx({ x: "{{obj:PerpExchange}}" }, w, runs)).x);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = await rpcImpl("account_objects", {
    account: addr(arg),
    ledger_index: "validated",
  }).catch(() => null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ma = (r?.account_objects || []).find(
    (x: any) => x.LedgerEntryType === "MarginAccount" && (!x.ExchangeID || x.ExchangeID === ex),
  );
  if (!ma) return "0";
  for (const f of ["Cash", "Balance", "Margin", "Collateral", "Amount", "Deposit"]) {
    if (ma[f] != null) return typeof ma[f] === "object" ? ma[f] : String(ma[f]);
  }
  return "0";
}
