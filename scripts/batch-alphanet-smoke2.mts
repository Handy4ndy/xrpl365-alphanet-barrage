import { Client, Wallet } from "xrpl";
import fs from "fs";

const WS = "wss://alphanet.ws.xrplf.org";
const FAUCET = "https://alphanet.faucet.xrplf.org/accounts";
const NETWORK_ID = 24100;
const TF_ALL_OR_NOTHING = 65536;
const TF_INNER = 0x40000000;

type Probe = { name: string; ok: boolean; code: string; detail: string };

async function fund(address: string, xrp = "5000") {
  const r = await fetch(FAUCET, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ destination: address, xrpAmount: xrp }),
  });
  return `${r.status} ${(await r.text()).slice(0, 60)}`;
}

async function seq(client: Client, account: string) {
  const info = await client.request({ command: "account_info", account, ledger_index: "current" });
  return Number(info.result.account_data.Sequence);
}

async function submitBatch(
  client: Client,
  wallet: Wallet,
  buildInners: (baseSeq: number) => Record<string, unknown>[],
  label: string,
): Promise<Probe> {
  const baseSeq = await seq(client, wallet.classicAddress);
  const RawTransactions = buildInners(baseSeq).map((tx) => ({ RawTransaction: tx }));
  const feeFloor = Math.max(1000, 12 * (2 + RawTransactions.length));
  try {
    const prepared = await client.autofill({
      TransactionType: "Batch",
      Account: wallet.classicAddress,
      Flags: TF_ALL_OR_NOTHING,
      RawTransactions,
      NetworkID: NETWORK_ID,
      Fee: String(feeFloor),
      Sequence: baseSeq,
    } as never);
    const signed = wallet.sign(prepared);
    const result = await client.submitAndWait(signed.tx_blob);
    const meta = result.result.meta as { TransactionResult?: string };
    const code = String(meta?.TransactionResult || result.result.engine_result || "");
    return { name: label, ok: code === "tesSUCCESS", code, detail: `hash=${result.result.hash}` };
  } catch (e) {
    return { name: label, ok: false, code: "THROW", detail: ((e as Error).message || String(e)).slice(0, 220) };
  }
}

async function submitOne(client: Client, wallet: Wallet, tx: Record<string, unknown>) {
  const prepared = await client.autofill({ ...tx, Account: wallet.classicAddress, NetworkID: NETWORK_ID } as never);
  const signed = wallet.sign(prepared);
  const result = await client.submitAndWait(signed.tx_blob);
  const meta = result.result.meta as { TransactionResult?: string; AffectedNodes?: unknown[]; mpt_issuance_id?: string };
  return { code: String(meta?.TransactionResult || ""), hash: result.result.hash, meta };
}

function issuanceId(meta: any): string | null {
  if (meta?.mpt_issuance_id) return String(meta.mpt_issuance_id).toUpperCase();
  for (const n of meta?.AffectedNodes || []) {
    const c = n.CreatedNode;
    if (c?.LedgerEntryType === "MPTokenIssuance") {
      // Prefer NewFields / IssuanceID if present
      const fields = c.NewFields || {};
      if (fields.IssuanceID) return String(fields.IssuanceID).toUpperCase();
      if (c.LedgerIndex) return String(c.LedgerIndex).toUpperCase();
    }
  }
  return null;
}

const probes: Probe[] = [];
const client = new Client(WS);
await client.connect();

const a = Wallet.generate();
const b = Wallet.generate();
console.log("A", a.classicAddress);
console.log("B", b.classicAddress);
console.log("fundA", await fund(a.classicAddress));
console.log("fundB", await fund(b.classicAddress, "1000"));
await new Promise((r) => setTimeout(r, 5000));

// Payment A→B ×2 (fundCast pattern)
probes.push(
  await submitBatch(
    client,
    a,
    (s) => [
      {
        TransactionType: "Payment",
        Flags: TF_INNER,
        Account: a.classicAddress,
        Destination: b.classicAddress,
        Amount: "1000000",
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 1,
        NetworkID: NETWORK_ID,
      },
      {
        TransactionType: "Payment",
        Flags: TF_INNER,
        Account: a.classicAddress,
        Destination: b.classicAddress,
        Amount: "1000000",
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 2,
        NetworkID: NETWORK_ID,
      },
    ],
    "Batch: 2× Payment A→B",
  ),
);

// Payment self ×2
probes.push(
  await submitBatch(
    client,
    a,
    (s) => [
      {
        TransactionType: "Payment",
        Flags: TF_INNER,
        Account: a.classicAddress,
        Destination: a.classicAddress,
        Amount: "1",
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 1,
        NetworkID: NETWORK_ID,
      },
      {
        TransactionType: "Payment",
        Flags: TF_INNER,
        Account: a.classicAddress,
        Destination: a.classicAddress,
        Amount: "1",
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 2,
        NetworkID: NETWORK_ID,
      },
    ],
    "Batch: 2× Payment self",
  ),
);

// AccountSet ×2 (confirm still OK)
probes.push(
  await submitBatch(
    client,
    a,
    (s) => [
      {
        TransactionType: "AccountSet",
        Flags: TF_INNER,
        Account: a.classicAddress,
        Domain: "424154434832",
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 1,
        NetworkID: NETWORK_ID,
      },
      {
        TransactionType: "AccountSet",
        Flags: TF_INNER,
        Account: a.classicAddress,
        SetFlag: 8,
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 2,
        NetworkID: NETWORK_ID,
      },
    ],
    "Batch: 2× AccountSet",
  ),
);

// VaultCreate inner
probes.push(
  await submitBatch(
    client,
    a,
    (s) => [
      {
        TransactionType: "VaultCreate",
        Flags: TF_INNER,
        Account: a.classicAddress,
        Asset: { currency: "XRP" },
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 1,
        NetworkID: NETWORK_ID,
      },
      {
        TransactionType: "Payment",
        Flags: TF_INNER,
        Account: a.classicAddress,
        Destination: b.classicAddress,
        Amount: "1",
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 2,
        NetworkID: NETWORK_ID,
      },
    ],
    "Batch: VaultCreate+Payment (expect fail)",
  ),
);

// MPT create then IssuanceSet batch — try LedgerIndex vs derived
const created = await submitOne(client, a, {
  TransactionType: "MPTokenIssuanceCreate",
  MaximumAmount: "1000000",
});
const id = issuanceId(created.meta);
probes.push({
  name: "Solo MPTokenIssuanceCreate",
  ok: created.code === "tesSUCCESS",
  code: created.code,
  detail: `id=${id} metaKeys=${Object.keys(created.meta || {}).join(",")}`,
});
console.log("issuance meta sample", JSON.stringify(created.meta).slice(0, 500));

if (id) {
  probes.push(
    await submitBatch(
      client,
      a,
      (s) =>
        [0, 1].map((i) => ({
          TransactionType: "MPTokenIssuanceSet",
          Flags: TF_INNER,
          Account: a.classicAddress,
          MPTokenIssuanceID: id,
          Fee: "0",
          SigningPubKey: "",
          Sequence: s + 1 + i,
          NetworkID: NETWORK_ID,
        })),
      "Batch: 2× MPTokenIssuanceSet",
    ),
  );
}

// OfferCreate ×2
probes.push(
  await submitBatch(
    client,
    a,
    (s) => [
      {
        TransactionType: "OfferCreate",
        Flags: TF_INNER,
        Account: a.classicAddress,
        TakerGets: "1000000",
        TakerPays: { currency: "USD", issuer: a.classicAddress, value: "1" },
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 1,
        NetworkID: NETWORK_ID,
      },
      {
        TransactionType: "OfferCreate",
        Flags: TF_INNER,
        Account: a.classicAddress,
        TakerGets: "2000000",
        TakerPays: { currency: "USD", issuer: a.classicAddress, value: "2" },
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 2,
        NetworkID: NETWORK_ID,
      },
    ],
    "Batch: 2× OfferCreate",
  ),
);

// TrustSet FOO + BAR with issuer B (B needs DefaultRipple? for trust from A to B)
await submitOne(client, b, { TransactionType: "AccountSet", SetFlag: 8 });
probes.push(
  await submitBatch(
    client,
    a,
    (s) => [
      {
        TransactionType: "TrustSet",
        Flags: TF_INNER,
        Account: a.classicAddress,
        LimitAmount: { currency: "FOO", issuer: b.classicAddress, value: "100" },
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 1,
        NetworkID: NETWORK_ID,
      },
      {
        TransactionType: "TrustSet",
        Flags: TF_INNER,
        Account: a.classicAddress,
        LimitAmount: { currency: "BAR", issuer: b.classicAddress, value: "100" },
        Fee: "0",
        SigningPubKey: "",
        Sequence: s + 2,
        NetworkID: NETWORK_ID,
      },
    ],
    "Batch: 2× TrustSet to B",
  ),
);

await client.disconnect();
console.log("\n=== RESULTS ===");
for (const p of probes) {
  console.log(`${p.ok ? "OK " : "NO "} | ${String(p.code).padEnd(18)} | ${p.name}`);
  console.log(`     ${p.detail}`);
}
fs.writeFileSync("/tmp/batch-alphanet-smoke2.json", JSON.stringify({ at: new Date().toISOString(), probes }, null, 2));
