/** AlphaNet only. No xrpdev / Devnet / portal API. */
export const NETWORK_ID = 24100;
export const NETWORK_LABEL = "AlphaNet";
export const WS_URL = "wss://alphanet.ws.xrplf.org";
export const FAUCET_URL = "https://alphanet.faucet.xrplf.org/accounts";
/**
 * XRPL Labs Technical Explorer (explorer.xrplf.org) pointed at AlphaNet WS.
 * Custom node path: `/wss:host/` then ledger index, `/tx/:hash`, or account.
 * @see https://github.com/XRPLF/XRPL-Technical-Explorer
 */
export const EXPLORER_BASE = "https://explorer.xrplf.org/wss:alphanet.ws.xrplf.org";
export const EXPLORER_TX = (hash: string) => `${EXPLORER_BASE}/tx/${hash}`;
export const EXPLORER_LEDGER = (index: number) => `${EXPLORER_BASE}/${index}`;
/** Account page opened on the transaction list (`/r…/tx`). */
export const EXPLORER_ACCOUNT = (address: string) => `${EXPLORER_BASE}/${address}/tx`;

/** Bank fill target for a full multi-key Fire. Foundation accepts xrpAmount "10000" in one hit. */
export const BANK_TARGET_XRP = 10_000;
/** Per-request amount sent as string `xrpAmount` (Foundation rejects a number). */
export const BANK_FAUCET_XRP_AMOUNT = "10000";
/** Safety cap if a hit lands short and we need to top up again. */
export const BANK_FAUCET_MAX_HITS = 3;
