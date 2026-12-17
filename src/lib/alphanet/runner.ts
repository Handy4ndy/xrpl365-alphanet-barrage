/**
 * Recipe token resolver for Alpha rails (no portal submit / faucet).
 */
import { Wallet } from "xrpl";
import { decodeAccountID } from "xrpl";
import type { LabKeyType } from "../pq/pqWallet";
import { channelClaimPublicKey } from "./keySigners";

export type SessionWallet = {
  label: "A" | "B" | "C" | "D";
  address: string;
  seed: string;
  keyType?: LabKeyType;
};

export type StepRun = {
  stepId: string;
  txType: string;
  engineResult: string;
  hash: string;
  message?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw?: any;
  expected: string;
};

export function stepPassed(run: StepRun | undefined): boolean {
  return Boolean(run && run.engineResult === run.expected);
}

const RIPPLE_EPOCH = 946684800;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function envOf(raw: any): any {
  return raw && typeof raw === "object" && raw.result && typeof raw.result === "object" ? raw.result : raw || {};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function createdNodes(raw: any): { type: string; index: string; fields: any }[] {
  const env = envOf(raw);
  const meta = env.meta || env.metaData || {};
  const out: { type: string; index: string; fields: unknown }[] = [];
  for (const n of meta.AffectedNodes || []) {
    const c = n.CreatedNode;
    if (c) out.push({ type: c.LedgerEntryType, index: c.LedgerIndex, fields: c.NewFields || {} });
  }
  return out as never;
}

function newest(runs: StepRun[], type: string) {
  for (let i = runs.length - 1; i >= 0; i--) {
    const hit = createdNodes(runs[i].raw).find((n) => n.type === type);
    if (hit) return hit;
  }
  return null;
}

function mptId(runs: StepRun[]): string {
  const n = newest(runs, "MPTokenIssuance");
  if (!n) throw new Error("No MPT issuance was created earlier in this recipe.");
  const seq = Number(n.fields.Sequence);
  const issuer = String(n.fields.Issuer);
  const seqHex = seq.toString(16).toUpperCase().padStart(8, "0");
  const acct = Array.from(decodeAccountID(issuer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return seqHex + acct;
}

async function p256Key(): Promise<string> {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  raw[0] = 0xf6;
  return Array.from(raw)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function rand16(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b)
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

type Ctx = { wallets: Record<string, SessionWallet>; runs: StepRun[] };

async function resolveValue(v: unknown, ctx: Ctx): Promise<unknown> {
  if (typeof v === "string") {
    const m = v.match(/^\{\{(.+)\}\}$/);
    if (m) return resolveToken(m[1], ctx);
    return v;
  }
  if (Array.isArray(v)) return Promise.all(v.map((x) => resolveValue(x, ctx)));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = await resolveValue(x, ctx);
    return out;
  }
  return v;
}

async function resolveToken(tok: string, ctx: Ctx): Promise<unknown> {
  const now = Math.floor(Date.now() / 1000);
  let m: RegExpMatchArray | null;
  if (tok === "A" || tok === "B" || tok === "C" || tok === "D") {
    const w = ctx.wallets[tok];
    if (!w) throw new Error(`Wallet ${tok} is not ready.`);
    return w.address;
  }
  if ((m = tok.match(/^T\+(\d+)$/))) return now - RIPPLE_EPOCH + Number(m[1]);
  if ((m = tok.match(/^U\+(\d+)$/))) return now + Number(m[1]);
  if ((m = tok.match(/^obj:(.+)$/))) {
    const n = newest(ctx.runs, m[1]);
    if (!n) throw new Error(`An earlier step did not create a ${m[1]} object.`);
    return n.index;
  }
  if ((m = tok.match(/^first:(.+)$/))) {
    for (const r of ctx.runs) {
      const hit = createdNodes(r.raw).find((n) => n.type === m![1]);
      if (hit) return hit.index;
    }
    throw new Error(`An earlier step did not create a ${m[1]} object.`);
  }
  if ((m = tok.match(/^pub:([ABCD])$/))) {
    const w = ctx.wallets[m[1]];
    if (!w) throw new Error(`Wallet ${m[1]} is not ready.`);
    return channelClaimPublicKey(w.seed, w.keyType, w.address);
  }
  if ((m = tok.match(/^field:([A-Za-z]+)\.([A-Za-z]+)$/))) {
    const n = newest(ctx.runs, m[1]);
    const v = n?.fields?.[m[2]];
    if (v === undefined || v === null) throw new Error(`An earlier step did not create a ${m[1]} with ${m[2]}.`);
    return v;
  }
  if (tok === "mpt") return mptId(ctx.runs);
  if ((m = tok.match(/^seq:(.+)$/))) {
    for (let i = ctx.runs.length - 1; i >= 0; i--) {
      if (ctx.runs[i].txType === m[1]) {
        const env = envOf(ctx.runs[i].raw);
        const s = env.tx_json?.Sequence ?? env.Sequence;
        if (s != null) return Number(s);
      }
    }
    throw new Error(`No earlier ${m[1]} to take a Sequence from.`);
  }
  if (tok === "ticketseq") {
    const n = newest(ctx.runs, "Ticket");
    if (!n) throw new Error("No ticket was created earlier in this recipe.");
    return Number(n.fields.TicketSequence);
  }
  if (tok === "nft") {
    for (let i = ctx.runs.length - 1; i >= 0; i--) {
      const meta = envOf(ctx.runs[i].raw).meta;
      if (meta && typeof meta.nftoken_id === "string") return meta.nftoken_id;
    }
    throw new Error("No NFT was minted earlier in this recipe.");
  }
  if (tok === "p256") return p256Key();
  if (tok === "rand16") return rand16();
  throw new Error(`Unknown token ${tok}`);
}

export async function resolveRecipeTx(
  tx: Record<string, unknown>,
  wallets: Record<string, SessionWallet>,
  runs: StepRun[],
): Promise<Record<string, unknown>> {
  return (await resolveValue(tx, { wallets, runs })) as Record<string, unknown>;
}

/** Keep Wallet referenced for classic key helpers used by channelClaimPublicKey callers. */
void Wallet;
