/**
 * What a browser built confidential proof was bound to (AlphaNet staging, wave 5). The fill code records
 * the account Sequence and ConfidentialBalanceVersion it used, keyed by the ZKProof hex, so Review can
 * tell when a proof has gone stale (the node then answers tecBAD_PROOF). Memory only; holds no secrets.
 */
export type ProofBinding = { tt: string; account: string; issuanceId?: string; sequence: number; version?: number; ballotId?: string };

const BINDINGS = new Map<string, ProofBinding>();
const MAX = 64;

const key = (zk: unknown) => String(zk || "").replace(/^0x/i, "").toUpperCase().slice(0, 128);

export function recordProofBinding(zk: unknown, b: ProofBinding): void {
  const k = key(zk);
  if (!k) return;
  BINDINGS.delete(k);
  BINDINGS.set(k, b);
  while (BINDINGS.size > MAX) BINDINGS.delete(BINDINGS.keys().next().value as string);
}

export function proofBindingFor(zk: unknown): ProofBinding | null {
  const k = key(zk);
  return (k && BINDINGS.get(k)) || null;
}

export function clearProofBindings(): void {
  BINDINGS.clear();
}
