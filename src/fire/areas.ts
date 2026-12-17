/**
 * User-facing Barrage area labels. Internal Lab block ids stay in ported step data;
 * never surface Beginner / Advanced / stitch / pathway in the UI or Reel.
 */

export type CoreBlockId =
  | "setup"
  | "beginner-payment"
  | "beginner-escrow"
  | "beginner-iou"
  | "beginner-dex"
  | "beginner-nft"
  | "beginner-observe"
  | "adv-identity"
  | "adv-mpt"
  | "adv-token-escrow"
  | "adv-vault"
  | "adv-lending"
  | "adv-gate"
  | "alpha";

/** Same strings as Lab BLOCK_LABEL — already feature areas, not path tiers. */
export const CORE_AREA_LABEL: Record<CoreBlockId, string> = {
  setup: "Setup",
  "beginner-payment": "Wallets + Payment",
  "beginner-escrow": "XRP escrow",
  "beginner-iou": "Issuer + IOU",
  "beginner-dex": "DEX offer",
  "beginner-nft": "NFT",
  "beginner-observe": "Observe",
  "adv-identity": "Identity",
  "adv-mpt": "MPT",
  "adv-token-escrow": "Token escrow",
  "adv-vault": "Vault",
  "adv-lending": "Lending",
  "adv-gate": "Deposit gate",
  alpha: "Alpha rails",
};

/** Alpha family titles from Launchpad FAMILIES (Reel primary group). */
export const ALPHA_FAMILY_TITLES = [
  "Accounts and payments",
  "Permissions",
  "Escrow and channels",
  "MPTs",
  "Vaults",
  "Lending",
  "AMM",
  "Derivatives",
  "NFTs",
  "Confidential",
  "Quantum signing",
  "Contracts",
  "Identity and data",
] as const;

export function coreAreaLabel(block: string): string {
  return CORE_AREA_LABEL[block as CoreBlockId] || block;
}

/** Strip Lab path wording if it ever leaks into a string. */
export function sanitizeAreaCopy(s: string): string {
  return s
    .replace(/\bBeginner and Advanced\b/gi, "Core")
    .replace(/\bBeginner\b/gi, "")
    .replace(/\bAdvanced\b/gi, "")
    .replace(/\bstitch(ed)?\b/gi, "")
    .replace(/\bpathway\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}


