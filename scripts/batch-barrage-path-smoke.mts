/**
 * Smoke Barrage runBatchOrFallback on AlphaNet (same helper railStage/stitch use).
 * Classic ed25519 only — avoids PQ import graph under tsx.
 */
import { Client, Wallet } from "xrpl";
import fs from "fs";
import { encodeForSigning } from "ripple-binary-codec";
import { sign as kpSign } from "ripple-keypairs";
import { runBatchOrFallback } from "../src/fire/batchSubmit.ts";
import { NetCache, type EngineCtx } from "../src/fire/engine.ts";
import { xrplDefinitionsFromServer } from "../src/fire/serverDefs.ts";
import type { FireWallet } from "../src/fire/sign.ts";
import type { BarrageStep } from "../src/fire/steps.ts";
import { NETWORK_ID, WS_URL } from "../src/net/constants.ts";

const FAUCET = "https://alphanet.faucet.xrplf.org/accounts";

type Probe = { name: string; ok: boolean; detail: string };

async function fund(address: string, xrp = "5000") {
  const r = await fetch(FAUCET, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ destination: address, xrpAmount: xrp }),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`faucet ${r.status} ${t.slice(0, 80)}`);
}

function step(id: string, tt: string, title: string): BarrageStep {
  return { id, source: "smoke", block: "setup", kind: "tx", txType: tt, title, role: "A" };
}

const probes: Probe[] = [];
const client = new Client(WS_URL);
await client.connect();

const a = Wallet.generate();
const b = Wallet.generate();
await fund(a.classicAddress);
await fund(b.classicAddress, "1000");
await new Promise((r) => setTimeout(r, 2500));

const rpc = async (req: Record<string, unknown>) => {
  const { command, ...rest } = req;
  const res = await client.request({ command, ...rest } as never);
  return res.result;
};

const defRaw = await rpc({ command: "server_definitions" });
const definitions = xrplDefinitionsFromServer(defRaw);
const net = new NetCache(rpc);
const fw: FireWallet = {
  address: a.classicAddress,
  seed: a.seed!,
  publicKey: a.publicKey,
  keyType: "ed25519",
  role: "A",
  name: "SmokeA",
  laneId: "smoke",
};
const ctx: EngineCtx = {
  rpc,
  definitions,
  networkId: NETWORK_ID,
  sign: async (payloadHex, w) => {
    void encodeForSigning;
    return kpSign(payloadHex, Wallet.fromSeed(w.seed).privateKey);
  },
  runId: "batch-smoke",
  laneId: "smoke",
  keyType: "ed25519",
  lap: 1,
  wallets: { A: fw },
  seqs: new Map(),
  net,
  networkLabel: "AlphaNet",
};

{
  const items = [
    {
      step: step("as1", "AccountSet", "AccountSet Domain"),
      built: { tx: { TransactionType: "AccountSet", Domain: Buffer.from("barrage.smoke").toString("hex") } },
    },
    {
      step: step("as2", "AccountSet", "AccountSet EmailHash"),
      built: {
        tx: { TransactionType: "AccountSet", EmailHash: "00000000000000000000000000000000" },
      },
    },
  ];
  const out = await runBatchOrFallback(items, ctx);
  const ok = out.length === 2 && out.every((x) => x.batched && x.record.finalResult === "tesSUCCESS");
  probes.push({
    name: "Barrage Batch AccountSet×2",
    ok,
    detail: out.map((x) => `${x.batched ? "B" : "S"}:${x.record.finalResult}:${x.record.note || ""}`).join(" | "),
  });
}

{
  const items = [
    {
      step: step("of1", "OfferCreate", "Offer 1"),
      built: {
        tx: {
          TransactionType: "OfferCreate",
          TakerGets: "1000000",
          TakerPays: { currency: "FOO", issuer: b.classicAddress, value: "1" },
        },
      },
    },
    {
      step: step("of2", "OfferCreate", "Offer 2"),
      built: {
        tx: {
          TransactionType: "OfferCreate",
          TakerGets: "2000000",
          TakerPays: { currency: "FOO", issuer: b.classicAddress, value: "2" },
        },
      },
    },
  ];
  const out = await runBatchOrFallback(items, ctx);
  const ok = out.length === 2 && out.every((x) => x.batched && x.record.finalResult === "tesSUCCESS");
  probes.push({
    name: "Barrage Batch OfferCreate×2",
    ok,
    detail: out.map((x) => `${x.batched ? "B" : "S"}:${x.record.finalResult}:${(x.record.hash || "").slice(0, 12)}`).join(" | "),
  });
}

{
  const items = [
    {
      step: step("p1", "Payment", "Pay 1"),
      built: { tx: { TransactionType: "Payment", Destination: b.classicAddress, Amount: "1000000" } },
    },
    {
      step: step("p2", "Payment", "Pay 2"),
      built: { tx: { TransactionType: "Payment", Destination: b.classicAddress, Amount: "2000000" } },
    },
  ];
  const out = await runBatchOrFallback(items, ctx);
  const ok = out.length === 2 && out.every((x) => x.batched && x.record.finalResult === "tesSUCCESS");
  probes.push({
    name: "Barrage Batch Payment×2",
    ok,
    detail: out.map((x) => `${x.batched ? "B" : "S"}:${x.record.finalResult}:seq=${x.record.sequence}`).join(" | "),
  });
}

await client.disconnect();

const report = {
  at: new Date().toISOString(),
  ok: probes.every((p) => p.ok),
  probes,
};
fs.writeFileSync("/tmp/batch-barrage-path-smoke.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.ok ? 0 : 1);
