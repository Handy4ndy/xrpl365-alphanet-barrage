export type BarrageKeyType =
  | "ed25519"
  | "secp256k1"
  | "dilithium"
  | "uov"
  | "falcon"
  | "ml-dsa-65"
  | "sphincs";

export const ALPHA_KEY_TYPES: BarrageKeyType[] = [
  "ed25519",
  "secp256k1",
  "dilithium",
  "uov",
  "falcon",
  "ml-dsa-65",
  "sphincs",
];

export const KEY_LABEL: Record<BarrageKeyType, string> = {
  ed25519: "Ed25519",
  secp256k1: "secp256k1",
  dilithium: "ML-DSA-44",
  uov: "UOV",
  falcon: "Falcon",
  "ml-dsa-65": "ML-DSA-65",
  sphincs: "Sphincs",
};

export type CastName = "Bank" | "Clawback Issuer" | "Alice" | "Bob" | "Carol" | "Issuer";
export const LANE_NAMES: CastName[] = ["Alice", "Bob", "Carol", "Issuer"];
/** Funded from Bank in the one-click cast action (full Fire readiness). */
export const FUND_ON_CREATE: CastName[] = ["Alice", "Bob", "Carol", "Issuer", "Clawback Issuer"];

export const BANK_LANE = "bank";
export const CLAWBACK_LANE = "clawback";

/** sessionStorage flag: Barrage Setup → Wallets should auto-run Create & fund cast. */
export const AUTO_CREATE_CAST_KEY = "xb365-auto-create-cast";

export type CastRole = "O" | "H" | "T";

export type CastWallet = {
  laneId: string;
  name: CastName;
  role: CastRole;
  keyType: BarrageKeyType;
  address: string;
  publicKey: string;
  /** Browser only. Never exported. */
  seed: string;
  createdAt: number;
};

export const XRP = 1_000_000;

/**
 * Spendable floors before Fire.
 * PQ lanes (especially Sphincs) burn more fee + still need VaultDeposit 50 / MarginDeposit 100 mid-rail.
 */
export function readyFloorDrops(name: CastName, keyType?: BarrageKeyType): number {
  const pq =
    keyType === "sphincs" ||
    keyType === "dilithium" ||
    keyType === "uov" ||
    keyType === "falcon" ||
    keyType === "ml-dsa-65";
  const sphincs = keyType === "sphincs";
  switch (name) {
    case "Alice":
      if (sphincs) return 700 * XRP;
      if (pq) return 500 * XRP;
      return 400 * XRP;
    case "Bob":
      if (sphincs) return 200 * XRP;
      if (pq) return 150 * XRP;
      return 120 * XRP;
    case "Carol":
      if (sphincs) return 160 * XRP;
      if (pq) return 120 * XRP;
      return 100 * XRP;
    case "Issuer":
    case "Clawback Issuer":
      return (pq ? 80 : 50) * XRP;
    case "Bank":
      return 10_000 * XRP;
    default:
      return 60 * XRP;
  }
}

export function laneIdFor(keyType: BarrageKeyType): string {
  return `${keyType}-1`;
}

export function roleOf(name: CastName): CastRole {
  if (name === "Bob" || name === "Carol") return "H";
  if (name === "Issuer") return "T";
  return "O";
}
