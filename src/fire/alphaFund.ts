/**
 * Barrage funding floors (AlphaNet). Cast roles use the same floors as Wallets.
 */
import type { CastName } from "../wallets/types";
import { XRP, readyFloorDrops as castReadyFloor } from "../wallets/types";

export { XRP };

/** Portal/foundation AlphaNet Bank top-up size (ledger target is BANK_TARGET_XRP). */
export const BANK_FAUCET_XRP = 10_000;
export const BANK_FAUCET_DROPS = BANK_FAUCET_XRP * XRP;

/** Refill Bank from faucet when spendable falls below this. */
export const BANK_REFILL_BELOW_DROPS = 1_000 * XRP;

/** Extra drops on each Bank → role Payment beyond the floor gap. */
export const FUND_SLACK_DROPS = 5 * XRP;

export type AlphaName = CastName | "Dilithium" | "UOV" | "Falcon" | "ML-DSA-65" | "Sphincs";

/** Spendable XRP floor before Fire / lazy use. */
export function readyFloorDrops(name: AlphaName, keyType?: import("../wallets/types").BarrageKeyType): number {
  if (
    name === "Alice" ||
    name === "Bob" ||
    name === "Carol" ||
    name === "Issuer" ||
    name === "Clawback Issuer" ||
    name === "Bank"
  ) {
    return castReadyFloor(name, keyType);
  }
  return 20 * XRP;
}
