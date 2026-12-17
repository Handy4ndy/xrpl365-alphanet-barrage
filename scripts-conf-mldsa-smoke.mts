/**
 * AlphaNet smoke: Confidential MPT first steps + ML-DSA-65 AccountSet/Payment.
 * WS wss://alphanet.ws.xrplf.org NetworkID 24100. Writes /tmp/conf-mldsa-smoke.md.
 */
import { writeFileSync } from "node:fs";
import { Client, Wallet, decodeAccountID } from "xrpl";
import { encode, encodeForSigning, XrplDefinitions } from "ripple-binary-codec";
import { sign as kpSign } from "ripple-keypairs";

import {
  MemoryKeyStore,
  buildIssuerKey,
  slotHolder,
  slotIssuer,
} from "/home/xrplacc/Documents/xrpl365-alphanet-barrage/src/lib/alphanet/conf/confidentialCore.ts";
import {
  fillConvertLocal,
} from "/home/xrplacc/Documents/xrpl365-alphanet-barrage/src/lib/alphanet/conf/confMptFill.ts";
import { decodeSeed, deriveAddress, generateSeed } from "ripple-keypairs";
import { hexToBytes } from "/home/xrplacc/Documents/xrpl365-alphanet-barrage/src/lib/pq/dilithium.ts";
import { mldsa65DeriveKeypair, mldsa65Sign } from "/home/xrplacc/Documents/xrpl365-alphanet-barrage/src/lib/pq/mldsa65.ts";

function makeMldsa65() {
  const entropy = new Uint8Array(16);
  crypto.getRandomValues(entropy);
  const seed = generateSeed({ entropy, algorithm: "ecdsa-secp256k1" });
  const decoded = decodeSeed(seed);
  const kp = mldsa65DeriveKeypair(decoded.bytes);
  const address = deriveAddress(kp.publicKey);
  return {
    seed,
    publicKey: kp.publicKey,
    privateKey: kp.privateKey,
    classicAddress: address,
    sign(tx: Record<string, unknown>, definitions: XrplDefinitions) {
      const body = { ...tx, SigningPubKey: kp.publicKey };
      delete body.TxnSignature;
      const signing = encodeForSigning(body as never, definitions);
      body.TxnSignature = mldsa65Sign(hexToBytes(signing), kp.privateKey);
      const blob = encode(body as never, definitions);
      return { tx_blob: blob, hash: "" };
    },
  };
}

const WS = "wss://alphanet.ws.xrplf.org";
const FAUCET = "https://alphanet.faucet.xrplf.org/accounts";
const NETWORK_ID = 24100;
const LINES: string[] = [];

function log(s: string) {
  console.log(s);
  LINES.push(s);
}

function xrplDefinitionsFromServer(result: unknown): XrplDefinitions {
  const defs = new XrplDefinitions(result as ConstructorParameters<typeof XrplDefinitions>[0]);
  defs.associateTypes({});
  return defs;
}

async function faucet(destination: string, xrpAmount = "2000") {
  const r = await fetch(FAUCET, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ destination, xrpAmount }),
  });
  const j = (await r.json().catch(() => ({}))) as { detail?: string; amount?: string };
  if (!r.ok) throw new Error(`Faucet ${r.status}: ${j.detail || JSON.stringify(j)}`);
  log(`  faucet ${destination.slice(0, 8)}… → ${j.amount ?? xrpAmount} XRP`);
}

function mptIdFromCreate(raw: Record<string, unknown>, issuer: string): string {
  const meta = (raw.meta || raw.metaData || {}) as { AffectedNodes?: Array<Record<string, unknown>> };
  for (const n of meta.AffectedNodes || []) {
    const c = n.CreatedNode as { LedgerEntryType?: string; NewFields?: { Sequence?: number; Issuer?: string } } | undefined;
    if (c?.LedgerEntryType === "MPTokenIssuance") {
      const seq = Number(c.NewFields?.Sequence);
      const iss = String(c.NewFields?.Issuer || issuer);
      const seqHex = seq.toString(16).toUpperCase().padStart(8, "0");
      const acct = Array.from(decodeAccountID(iss))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase();
      return seqHex + acct;
    }
  }
  throw new Error("No MPTokenIssuance in meta");
}

type SubResult = {
  engine_result: string;
  engine_result_message: string;
  hash?: string;
  fee?: string;
  blobBytes?: number;
  sequence?: number;
  raw?: unknown;
};

async function submitSigned(
  client: Client,
  defs: XrplDefinitions,
  tx: Record<string, unknown>,
  sign: (payloadHex: string) => string,
  label: string,
): Promise<SubResult> {
  const body = { ...tx };
  delete body.TxnSignature;
  const payload = encodeForSigning(body as never, defs);
  body.TxnSignature = sign(payload);
  const blob = encode(body as never, defs);
  const sub = await client.request({ command: "submit", tx_blob: blob });
  const r = sub.result as {
    engine_result?: string;
    engine_result_message?: string;
    tx_json?: { hash?: string; Fee?: string; Sequence?: number };
  };
  const out: SubResult = {
    engine_result: String(r.engine_result || ""),
    engine_result_message: String(r.engine_result_message || ""),
    hash: r.tx_json?.hash,
    fee: r.tx_json?.Fee ?? String(tx.Fee || ""),
    blobBytes: blob.length / 2,
    sequence: Number(r.tx_json?.Sequence ?? tx.Sequence),
    raw: r,
  };
  log(
    `  [${label}] ${out.engine_result} | ${out.engine_result_message} | fee=${out.fee} blob=${out.blobBytes}B seq=${out.sequence} hash=${out.hash || "-"}`,
  );
  return out;
}

async function autofill(
  client: Client,
  account: string,
  partial: Record<string, unknown>,
  feeFloor = 500,
): Promise<Record<string, unknown>> {
  const info = await client.request({
    command: "account_info",
    account,
    ledger_index: "current",
  });
  const seq = Number(info.result.account_data.Sequence);
  const led = await client.request({ command: "ledger", ledger_index: "validated" });
  const index = Number(led.result.ledger_index || led.result.ledger?.ledger_index);
  const fee = await client.request({ command: "fee" });
  const drops = fee.result.drops || {};
  const open = Number(drops.open_ledger_fee || drops.base_fee || 10);
  const feeDrops = String(Math.max(feeFloor, open * 2, 12));
  return {
    ...partial,
    Account: account,
    NetworkID: NETWORK_ID,
    Sequence: partial.Sequence != null ? Number(partial.Sequence) : seq,
    Fee: String(partial.Fee || feeDrops),
    LastLedgerSequence: index + 30,
    Flags: partial.Flags ?? 0,
  };
}

async function waitValidated(client: Client, hash: string, maxMs = 45_000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try {
      const tx = await client.request({ command: "tx", transaction: hash });
      if ((tx.result as { validated?: boolean }).validated) return true;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

async function main() {
  log("# conf + ML-DSA-65 AlphaNet smoke");
  log(`time: ${new Date().toISOString()}`);
  log(`ws: ${WS} networkId: ${NETWORK_ID}`);

  const client = new Client(WS, { connectionTimeout: 25_000 });
  await client.connect();
  const defsRaw = await client.request({ command: "server_definitions" });
  const defs = xrplDefinitionsFromServer(defsRaw.result);
  const confRpc = async (method: string, params: Record<string, unknown> = {}) => {
    const res = await client.request({ command: method, ...params } as never);
    return (res as { result: Record<string, unknown> }).result;
  };

  const A = Wallet.generate();
  const B = Wallet.generate();
  const C = Wallet.generate();
  log("\n## A) Confidential MPT first steps (ed25519 A/B/C)");
  log(`A=${A.classicAddress}`);
  log(`B=${B.classicAddress}`);
  log(`C=${C.classicAddress}`);

  for (const w of [A, B, C]) await faucet(w.classicAddress, "2000");
  await new Promise((r) => setTimeout(r, 4000));

  const classicSign = (w: Wallet) => (payload: string) => kpSign(payload, w.privateKey);

  // 1) MPTokenIssuanceCreate Flags 224
  let createTx = await autofill(client, A.classicAddress, {
    TransactionType: "MPTokenIssuanceCreate",
    Flags: 224,
    MaximumAmount: "1000000",
  });
  createTx.SigningPubKey = A.publicKey;
  const createRes = await submitSigned(client, defs, createTx, classicSign(A), "MPTokenIssuanceCreate");
  let mpt = "";
  let firstConfFail: SubResult | null = createRes.engine_result === "tesSUCCESS" ? null : createRes;

  if (createRes.engine_result === "tesSUCCESS" && createRes.hash) {
    await waitValidated(client, createRes.hash);
    // Re-fetch tx for meta
    const full = await client.request({ command: "tx", transaction: createRes.hash });
    mpt = mptIdFromCreate(full.result as Record<string, unknown>, A.classicAddress);
    log(`  mpt=${mpt}`);
  } else {
    log("  STOP: create failed");
  }

  const keys = new MemoryKeyStore();
  let issuerKeyRes: SubResult | null = null;
  let authRes: SubResult | null = null;
  let payRes: SubResult | null = null;
  let convertRes: SubResult | null = null;

  if (mpt) {
    // 2) IssuerEncryptionKey
    const built = buildIssuerKey(keys, mpt);
    let issTx = await autofill(client, A.classicAddress, {
      TransactionType: "MPTokenIssuanceSet",
      ...built.fields,
    });
    issTx.SigningPubKey = A.publicKey;
    issuerKeyRes = await submitSigned(client, defs, issTx, classicSign(A), "MPTokenIssuanceSet IssuerEncryptionKey");
    if (issuerKeyRes.engine_result !== "tesSUCCESS") firstConfFail ??= issuerKeyRes;
    if (issuerKeyRes.hash) await waitValidated(client, issuerKeyRes.hash);

    // 3) MPTokenAuthorize B
    let authTx = await autofill(client, B.classicAddress, {
      TransactionType: "MPTokenAuthorize",
      MPTokenIssuanceID: mpt,
    });
    authTx.SigningPubKey = B.publicKey;
    authRes = await submitSigned(client, defs, authTx, classicSign(B), "MPTokenAuthorize B");
    if (authRes.engine_result !== "tesSUCCESS") firstConfFail ??= authRes;
    if (authRes.hash) await waitValidated(client, authRes.hash);

    // 4) Payment A→B of MPT 500
    let payTx = await autofill(client, A.classicAddress, {
      TransactionType: "Payment",
      Destination: B.classicAddress,
      Amount: { mpt_issuance_id: mpt, value: "500" },
    });
    payTx.SigningPubKey = A.publicKey;
    payRes = await submitSigned(client, defs, payTx, classicSign(A), "Payment MPT 500 A→B");
    if (payRes.engine_result !== "tesSUCCESS") firstConfFail ??= payRes;
    if (payRes.hash) await waitValidated(client, payRes.hash);

    // 5) ConfidentialMPTConvert 400 by B
    if (payRes?.engine_result === "tesSUCCESS" || authRes?.engine_result === "tesSUCCESS") {
      try {
        const stored = {
          issuerPublicKey: String(built.fields.IssuerEncryptionKey),
          issuerSecretKey: keys.list(slotIssuer(mpt))[0]?.sk,
        };
        const filled = await fillConvertLocal({
          rpc: confRpc,
          account: B.classicAddress,
          issuanceId: mpt,
          amount: "400",
          stored,
        });
        if (filled.keys.holderSecretKey && filled.keys.holderPublicKey) {
          keys.add(slotHolder(B.classicAddress, mpt), {
            sk: String(filled.keys.holderSecretKey),
            pk: String(filled.keys.holderPublicKey),
          });
        }
        log(`  convert proof bound Sequence=${filled.fields.Sequence} zkBytes=${String(filled.fields.ZKProof).length / 2}`);
        let convTx = await autofill(
          client,
          B.classicAddress,
          {
            TransactionType: "ConfidentialMPTConvert",
            ...filled.fields,
          },
          2000,
        );
        // Keep proof-bound Sequence
        convTx.Sequence = Number(filled.fields.Sequence);
        convTx.SigningPubKey = B.publicKey;
        convertRes = await submitSigned(client, defs, convTx, classicSign(B), "ConfidentialMPTConvert 400");
        if (convertRes.engine_result !== "tesSUCCESS") {
          firstConfFail ??= convertRes;
          if (convertRes.engine_result === "tecBAD_PROOF") {
            log(`  tecBAD_PROOF detail: seq_on_tx=${convTx.Sequence} proof_seq=${filled.fields.Sequence}`);
          }
        }
        if (convertRes.hash) await waitValidated(client, convertRes.hash);
      } catch (e) {
        log(`  convert build/submit error: ${(e as Error).message}`);
        firstConfFail ??= {
          engine_result: "BUILD_ERROR",
          engine_result_message: (e as Error).message,
        };
      }
    }
  }

  log("\n## B) ML-DSA-65");
  const m = makeMldsa65();
  log(`ML-DSA address=${m.classicAddress} pubKeyBytes=${m.publicKey.length / 2}`);
  await faucet(m.classicAddress, "2000");
  await new Promise((r) => setTimeout(r, 5000));

  // Confirm funded
  try {
    const ai = await client.request({
      command: "account_info",
      account: m.classicAddress,
      ledger_index: "validated",
    });
    log(`  balance drops=${ai.result.account_data.Balance} seq=${ai.result.account_data.Sequence}`);
  } catch (e) {
    log(`  account_info after faucet: ${(e as Error).message}`);
  }

  let asRes: SubResult;
  {
    let asTx = await autofill(client, m.classicAddress, {
      TransactionType: "AccountSet",
      Domain: Buffer.from("mldsa65-smoke").toString("hex").toUpperCase(),
    });
    asTx.SigningPubKey = m.publicKey;
    delete (asTx as { TxnSignature?: string }).TxnSignature;
    const signed = m.sign(asTx, defs);
    const sub = await client.request({ command: "submit", tx_blob: signed.tx_blob });
    const r = sub.result as {
      engine_result?: string;
      engine_result_message?: string;
      tx_json?: { hash?: string; Fee?: string; Sequence?: number };
    };
    asRes = {
      engine_result: String(r.engine_result || ""),
      engine_result_message: String(r.engine_result_message || ""),
      hash: r.tx_json?.hash,
      fee: r.tx_json?.Fee,
      blobBytes: signed.tx_blob.length / 2,
      sequence: Number(r.tx_json?.Sequence ?? asTx.Sequence),
    };
    log(
      `  [AccountSet ML-DSA] ${asRes.engine_result} | ${asRes.engine_result_message} | fee=${asRes.fee} blob=${asRes.blobBytes}B seq=${asRes.sequence} hash=${asRes.hash || "-"}`,
    );
    if (asRes.hash) await waitValidated(client, asRes.hash);
  }

  let payM: SubResult | null = null;
  {
    const dest = A.classicAddress;
    let tx = await autofill(client, m.classicAddress, {
      TransactionType: "Payment",
      Destination: dest,
      Amount: "1000000",
    });
    tx.SigningPubKey = m.publicKey;
    const signed = m.sign(tx, defs);
    const sub = await client.request({ command: "submit", tx_blob: signed.tx_blob });
    const r = sub.result as {
      engine_result?: string;
      engine_result_message?: string;
      tx_json?: { hash?: string; Fee?: string; Sequence?: number };
    };
    payM = {
      engine_result: String(r.engine_result || ""),
      engine_result_message: String(r.engine_result_message || ""),
      hash: r.tx_json?.hash,
      fee: r.tx_json?.Fee,
      blobBytes: signed.tx_blob.length / 2,
      sequence: Number(r.tx_json?.Sequence ?? tx.Sequence),
    };
    log(
      `  [Payment ML-DSA] ${payM.engine_result} | ${payM.engine_result_message} | fee=${payM.fee} blob=${payM.blobBytes}B seq=${payM.sequence} hash=${payM.hash || "-"}`,
    );
  }

  // Optional: ConfidentialMPTConvert signed by ML-DSA after setup with B's issuance — skip if create failed;
  // instead try Convert 0 register on same MPT if we have keys and mpt (issuer key already set).
  let mldsaConvert: SubResult | null = null;
  if (mpt && keys.list(slotIssuer(mpt)).length) {
    try {
      // Authorize ML-DSA as holder
      let auth = await autofill(client, m.classicAddress, {
        TransactionType: "MPTokenAuthorize",
        MPTokenIssuanceID: mpt,
      });
      auth.SigningPubKey = m.publicKey;
      const authSigned = m.sign(auth, defs);
      const authSub = await client.request({ command: "submit", tx_blob: authSigned.tx_blob });
      const ar = authSub.result as { engine_result?: string; engine_result_message?: string; tx_json?: { hash?: string } };
      log(`  [MPTokenAuthorize ML-DSA] ${ar.engine_result} | ${ar.engine_result_message}`);
      if (ar.tx_json?.hash) await waitValidated(client, ar.tx_json.hash);

      // Payment some MPT to ML-DSA from A
      let pay = await autofill(client, A.classicAddress, {
        TransactionType: "Payment",
        Destination: m.classicAddress,
        Amount: { mpt_issuance_id: mpt, value: "50" },
      });
      pay.SigningPubKey = A.publicKey;
      const payR = await submitSigned(client, defs, pay, classicSign(A), "Payment MPT 50 A→ML-DSA");
      if (payR.hash) await waitValidated(client, payR.hash);

      const issPk = keys.list(slotIssuer(mpt))[0];
      const filled = await fillConvertLocal({
        rpc: confRpc,
        account: m.classicAddress,
        issuanceId: mpt,
        amount: "10",
        stored: { issuerPublicKey: issPk.pk, issuerSecretKey: issPk.sk },
      });
      let conv = await autofill(
        client,
        m.classicAddress,
        { TransactionType: "ConfidentialMPTConvert", ...filled.fields },
        2000,
      );
      conv.Sequence = Number(filled.fields.Sequence);
      conv.SigningPubKey = m.publicKey;
      const signed = m.sign(conv, defs);
      const sub = await client.request({ command: "submit", tx_blob: signed.tx_blob });
      const r = sub.result as {
        engine_result?: string;
        engine_result_message?: string;
        tx_json?: { hash?: string; Fee?: string; Sequence?: number };
      };
      mldsaConvert = {
        engine_result: String(r.engine_result || ""),
        engine_result_message: String(r.engine_result_message || ""),
        hash: r.tx_json?.hash,
        fee: r.tx_json?.Fee,
        blobBytes: signed.tx_blob.length / 2,
        sequence: Number(r.tx_json?.Sequence ?? conv.Sequence),
      };
      log(
        `  [ConfidentialMPTConvert ML-DSA] ${mldsaConvert.engine_result} | ${mldsaConvert.engine_result_message} | fee=${mldsaConvert.fee} blob=${mldsaConvert.blobBytes}B`,
      );
    } catch (e) {
      log(`  ML-DSA ConfidentialMPTConvert path: ${(e as Error).message}`);
      mldsaConvert = { engine_result: "BUILD_ERROR", engine_result_message: (e as Error).message };
    }
  }

  log("\n## Summary");
  log(`Confidential first failure: ${firstConfFail ? `${firstConfFail.engine_result} — ${firstConfFail.engine_result_message}` : "none (all ok through Convert or create aborted)"}`);
  log(`Create: ${createRes.engine_result}`);
  log(`IssuerKey: ${issuerKeyRes?.engine_result ?? "n/a"}`);
  log(`Authorize B: ${authRes?.engine_result ?? "n/a"}`);
  log(`Payment MPT: ${payRes?.engine_result ?? "n/a"}`);
  log(`Convert: ${convertRes?.engine_result ?? "n/a"} ${convertRes?.engine_result_message ?? ""}`);
  log(`ML-DSA AccountSet: ${asRes.engine_result} — ${asRes.engine_result_message} fee=${asRes.fee} blob=${asRes.blobBytes}`);
  log(`ML-DSA Payment: ${payM?.engine_result ?? "n/a"} — ${payM?.engine_result_message ?? ""} fee=${payM?.fee} blob=${payM?.blobBytes}`);
  log(`ML-DSA Convert: ${mldsaConvert?.engine_result ?? "n/a"} — ${mldsaConvert?.engine_result_message ?? ""}`);

  await client.disconnect();

  const md = [
    "# Confidential MPT + ML-DSA-65 AlphaNet smoke",
    "",
    `Generated: ${new Date().toISOString()}`,
    `WS: ${WS} · NetworkID ${NETWORK_ID}`,
    "",
    "## Exact error codes",
    "",
    `- **Confidential first failure:** \`${firstConfFail?.engine_result ?? "none"}\` — ${firstConfFail?.engine_result_message ?? "n/a"}`,
    `- **ML-DSA AccountSet:** \`${asRes.engine_result}\` — ${asRes.engine_result_message} (fee=${asRes.fee}, blob=${asRes.blobBytes}B)`,
    `- **ML-DSA Payment:** \`${payM?.engine_result ?? "n/a"}\` — ${payM?.engine_result_message ?? ""} (fee=${payM?.fee}, blob=${payM?.blobBytes}B)`,
    `- **ML-DSA ConfidentialMPTConvert:** \`${mldsaConvert?.engine_result ?? "n/a"}\` — ${mldsaConvert?.engine_result_message ?? ""}`,
    "",
    "## Step log",
    "",
    "```",
    ...LINES,
    "```",
    "",
    "## Code fixes applied",
    "",
    "- `confMptFill.ts`: return proof-bound `Sequence` in fill fields for Convert/Send/ConvertBack/Clawback.",
    "- `confidentialSteps.ts`: stop re-fetching `accountSeq` and overwriting fill Sequence (was a tecBAD_PROOF risk).",
    "",
  ].join("\n");
  writeFileSync("/tmp/conf-mldsa-smoke.md", md);
  log("\nWrote /tmp/conf-mldsa-smoke.md");
}

main().catch((e) => {
  console.error(e);
  writeFileSync(
    "/tmp/conf-mldsa-smoke.md",
    `# Smoke crashed\n\n${(e as Error).stack || e}\n\nLog:\n\n\`\`\`\n${LINES.join("\n")}\n\`\`\`\n`,
  );
  process.exit(1);
});
