import type { XrplDefinitions } from "ripple-binary-codec";
import { Client, Wallet } from "xrpl";
import { xrplDefinitionsFromServer } from "../lib/serverDefs";
import { FAUCET_URL, NETWORK_ID, WS_URL } from "./constants";

export type NodeStatus = {
  buildVersion: string;
  networkId: number | null;
  serverState: string;
  validatedSeq: number | null;
  peers: number | null;
  loadFactor: number | null;
  /** Seconds validators took to agree on the last closed ledger (`last_close.converge_time_s`). */
  convergeTimeS: number | null;
  /** Trusted proposers in that close (`last_close.proposers`). */
  proposers: number | null;
  validationQuorum: number | null;
  error?: string;
};

export type FaucetResult =
  | { ok: true; hash: string; balance?: string }
  | { ok: false; error: string; cors?: boolean };

let client: Client | null = null;
let connecting: Promise<Client> | null = null;

/**
 * Shared AlphaNet WS client. Reuse the same Client across drops so xrpl.js can
 * auto-reconnect and so ledger stream handlers stay attached. Creating a fresh
 * Client on every drop orphaned the subscription and froze Live on AlphaNet.
 */
async function getClient(): Promise<Client> {
  if (client?.isConnected()) return client;
  if (connecting) return connecting;
  connecting = (async () => {
    if (client) {
      // Same instance: wait out xrpl auto-reconnect, or force connect.
      try {
        if (!client.isConnected()) await client.connect();
        return client;
      } catch {
        try {
          client.removeAllListeners();
          await client.disconnect();
        } catch {
          /* dispose */
        }
        client = null;
      }
    }
    const c = new Client(WS_URL, { connectionTimeout: 15_000 });
    await c.connect();
    client = c;
    return c;
  })();
  try {
    return await connecting;
  } finally {
    connecting = null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rpc(req: Record<string, any>): Promise<any> {
  const c = await getClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = (await (c as any).request(req)) as { result: any };
  return res.result;
}

export async function fetchNodeStatus(): Promise<NodeStatus> {
  try {
    const si = await rpc({ command: "server_info" });
    const info = si?.info || {};
    const vl = info.validated_ledger || {};
    const lc = info.last_close || {};
    const nid = typeof info.network_id === "number" ? info.network_id : null;
    const converge =
      typeof lc.converge_time_s === "number"
        ? lc.converge_time_s
        : typeof lc.converge_time === "number"
          ? lc.converge_time / 1000
          : null;
    return {
      buildVersion: String(info.build_version || ""),
      networkId: nid,
      serverState: String(info.server_state || ""),
      validatedSeq: Number(vl.seq) || null,
      peers: typeof info.peers === "number" ? info.peers : null,
      loadFactor: typeof info.load_factor === "number" ? info.load_factor : null,
      convergeTimeS: converge != null && Number.isFinite(converge) ? converge : null,
      proposers: typeof lc.proposers === "number" ? lc.proposers : null,
      validationQuorum: typeof info.validation_quorum === "number" ? info.validation_quorum : null,
      error: nid != null && nid !== NETWORK_ID ? `Unexpected network_id ${nid}` : undefined,
    };
  } catch (e) {
    return {
      buildVersion: "",
      networkId: null,
      serverState: "",
      validatedSeq: null,
      peers: null,
      loadFactor: null,
      convergeTimeS: null,
      proposers: null,
      validationQuorum: null,
      error: (e as Error)?.message || "WS failed",
    };
  }
}

export type LedgerTick = { index: number; txnCount: number; atMs: number };

export type LedgerStreamStatus = {
  connected: boolean;
  /** Short UI line while down or reconnecting. */
  error?: string;
};

/** No ledgerClosed for this long → treat the stream as stale and force a resubscribe. */
const LEDGER_STALE_MS = 45_000;
const RESUBSCRIBE_MIN_GAP_MS = 2_000;

/**
 * Subscribe to validated ledger closes with reconnect + resubscribe.
 * xrpl.js may restore the socket, but server-side stream subscriptions do not
 * survive a drop, so we re-issue `subscribe` on every `connected` and when the
 * tick watchdog goes stale.
 */
export async function subscribeLedgers(
  onTick: (t: LedgerTick) => void,
  onStatus?: (s: LedgerStreamStatus) => void,
): Promise<() => void> {
  let stopped = false;
  let lastTickAt = 0;
  let lastSubscribeAt = 0;
  let watchdog: number | null = null;
  let attached: Client | null = null;

  const handler = (l: { ledger_index: number; txn_count?: number }) => {
    lastTickAt = Date.now();
    onStatus?.({ connected: true });
    onTick({ index: Number(l.ledger_index), txnCount: Number(l.txn_count || 0), atMs: lastTickAt });
  };

  const onDisconnected = () => {
    if (stopped) return;
    onStatus?.({ connected: false, error: "Ledger stream disconnected. Reconnecting…" });
  };

  const onConnected = () => {
    if (stopped) return;
    // Bypass the min-gap so a reconnect always re-issues subscribe.
    lastSubscribeAt = 0;
    void ensureSubscribed("reconnect");
  };

  const onReconnecting = () => {
    if (stopped) return;
    onStatus?.({ connected: false, error: "Reconnecting to ledger stream…" });
  };

  const onConnError = () => {
    if (stopped) return;
    onStatus?.({ connected: false, error: "Ledger stream error. Reconnecting…" });
  };

  const unbind = (c: Client) => {
    c.off("ledgerClosed", handler as never);
    c.off("disconnected", onDisconnected as never);
    c.off("connected", onConnected as never);
    c.off("error", onConnError as never);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (c as any).connection?.off?.("reconnecting", onReconnecting);
    } catch {
      /* optional */
    }
  };

  const bind = (c: Client) => {
    if (attached === c) return;
    if (attached) unbind(attached);
    c.on("ledgerClosed", handler as never);
    c.on("disconnected", onDisconnected as never);
    c.on("connected", onConnected as never);
    c.on("error", onConnError as never);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (c as any).connection?.on?.("reconnecting", onReconnecting);
    } catch {
      /* optional */
    }
    attached = c;
  };

  async function ensureSubscribed(why: string) {
    if (stopped) return;
    const now = Date.now();
    if (now - lastSubscribeAt < RESUBSCRIBE_MIN_GAP_MS) return;
    lastSubscribeAt = now;
    try {
      const c = await getClient();
      if (stopped) return;
      bind(c);
      await c.request({ command: "subscribe", streams: ["ledger"] });
      onStatus?.({ connected: true });
    } catch (e) {
      onStatus?.({
        connected: false,
        error: (e as Error)?.message || `Ledger stream ${why} failed. Reconnecting…`,
      });
    }
  }

  await ensureSubscribed("start");
  lastTickAt = Date.now();

  watchdog = globalThis.setInterval(() => {
    if (stopped) return;
    if (!lastTickAt) return;
    if (Date.now() - lastTickAt < LEDGER_STALE_MS) return;
    onStatus?.({ connected: false, error: "Ledger stream stalled. Reconnecting…" });
    void (async () => {
      try {
        const c = await getClient();
        if (stopped) return;
        bind(c);
        // Prefer xrpl reconnect so the same Client (and our handlers) stay put.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const conn = (c as any).connection;
        if (conn && typeof conn.reconnect === "function") {
          await conn.reconnect();
        } else if (!c.isConnected()) {
          await c.connect();
        }
        lastSubscribeAt = 0;
        await ensureSubscribed("stale");
      } catch {
        lastSubscribeAt = 0;
        await ensureSubscribed("stale-retry");
      }
    })();
  }, 10_000) as unknown as number;

  return () => {
    stopped = true;
    if (watchdog != null) {
      globalThis.clearInterval(watchdog);
      watchdog = null;
    }
    if (attached) {
      void attached.request({ command: "unsubscribe", streams: ["ledger"] }).catch(() => undefined);
      unbind(attached);
      attached = null;
    }
  };
}

/**
 * Foundation AlphaNet faucet (browser CORS). No portal proxy.
 * `xrpAmount` must be a string; "10000" is accepted and deposits 10k XRP in one hit.
 */
export async function faucetAccount(
  destination: string,
  xrpAmount: string | number = 10_000,
): Promise<FaucetResult> {
  const amount = String(xrpAmount);
  try {
    const r = await fetch(FAUCET_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ destination, xrpAmount: amount }),
      signal: AbortSignal.timeout(90_000),
    });
    const j = (await r.json().catch(() => ({}))) as {
      account?: { classicAddress?: string };
      balance?: { xrp?: string | number };
      amount?: string | number;
      detail?: string;
      title?: string;
      transactionHash?: string;
      hash?: string;
      error?: string;
      message?: string;
    };
    if (!r.ok) {
      return { ok: false, error: j.detail || j.message || j.error || j.title || `Faucet HTTP ${r.status}` };
    }
    return {
      ok: true,
      hash: String(j.transactionHash || j.hash || ""),
      balance: j.amount != null ? String(j.amount) : j.balance?.xrp != null ? String(j.balance.xrp) : undefined,
    };
  } catch (e) {
    const msg = (e as Error)?.message || "Faucet request failed";
    const cors = /Failed to fetch|NetworkError|CORS/i.test(msg);
    return { ok: false, error: msg, cors };
  }
}

export async function accountBalanceXrp(address: string): Promise<number | null> {
  try {
    const info = await rpc({ command: "account_info", account: address, ledger_index: "validated" });
    const drops = Number(info?.account_data?.Balance || 0);
    return drops / 1_000_000;
  } catch {
    return null;
  }
}

export function newClassicWallet(): Wallet {
  return Wallet.generate();
}

export function walletFromSeed(seed: string): Wallet {
  return Wallet.fromSeed(seed.trim());
}

let defsCache: XrplDefinitions | null = null;

/** AlphaNet codec defs from the live node (required for new TTs). */
export async function loadDefinitions(force = false): Promise<XrplDefinitions> {
  if (defsCache && !force) return defsCache;
  const raw = await rpc({ command: "server_definitions" });
  defsCache = xrplDefinitionsFromServer(raw);
  return defsCache;
}

export async function featureEnabledSet(): Promise<Set<string>> {
  const enabled = new Set<string>();
  try {
    const f = await rpc({ command: "feature" });
    for (const v of Object.values((f?.features || {}) as Record<string, { name?: string; enabled?: boolean }>)) {
      if (v?.enabled && v.name) enabled.add(v.name);
    }
  } catch {
    /* probe failed */
  }
  return enabled;
}
