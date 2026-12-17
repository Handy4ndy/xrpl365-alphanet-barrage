import { NETWORK_ID, NETWORK_LABEL, WS_URL } from "../net/constants";

/** AlphaNet-only standalone Barrage: always Network ID 24100. */
export function networkIdForTx(): number {
  return NETWORK_ID;
}

export function getLabNetwork(): { id: number; label: string; ws: string } {
  return { id: NETWORK_ID, label: NETWORK_LABEL, ws: WS_URL };
}
