/** MPT / vault share defaults used by core pathway builders. */

export const MPT_LAB_CREATE_FLAGS = 8 | 16 | 32 | 64; // CanEscrow|CanTrade|CanTransfer|CanClawback
export const MPT_LAB_SET_CAN_LOCK = 4;
export const MPT_LAB_ASSET_SCALE = 6;
export const MPT_LAB_TRANSFER_FEE = 500;
export const MPT_LAB_MAXIMUM_AMOUNT = "1000000000000000";

const MPT_LAB_METADATA = {
  t: "TST",
  n: "Test",
  d: "XRPL 365 AlphaNet Barrage token.",
  i: "xrpl365.com/favicon.ico",
  ac: "other",
  in: "xrpl365",
} as const;

const VAULT_SHARE_METADATA = {
  t: "VSHARE",
  n: "Vault Share",
  d: "XRPL 365 Barrage vault shares.",
  i: "xrpl365.com/favicon.ico",
  ac: "rwa",
  as: "other",
  in: "xrpl365",
} as const;

export function mptLabMetadataJson(): string {
  return JSON.stringify(MPT_LAB_METADATA);
}

export function mptLabUnits(whole: number): string {
  return String(Math.round(whole * 10 ** MPT_LAB_ASSET_SCALE));
}

export function vaultShareMetadataJson(): string {
  return JSON.stringify(VAULT_SHARE_METADATA);
}
