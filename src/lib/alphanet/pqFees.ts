/**
 * Post quantum fee and size facts for AlphaNet signing (staging wave 6). Pure, unit testable.
 *
 * PQKeySet: same size aware rule as the /pqc lab (components/prototype/pqc/engine.ts pqKeySetFee), copied so
 * the /pqc lab file stays untouched: (base + one drop per key form byte) x open ledger load x 1.25. About
 * 58,000 drops on an idle AlphaNet node, which validated tesSUCCESS on 5 Dec 2026.
 * Every other type pays the normal fee: Dilithium and UOV signed Payment and AccountSet validated on AlphaNet
 * with the standard fee, so the larger key and signature do not raise it.
 */
export const PQKEYSET_FEE_CAP_DROPS = 60_000_000;
export const UOV_KEY_FORM_HEX_LEN = 46_593 * 2;
export const DILITHIUM_PUBKEY_BYTES = 1312;
export const DILITHIUM_SIG_BYTES = 2420;
export const FALCON_PUBKEY_BYTES = 897;
export const FALCON_SIG_BYTES = 666;
export const MLDSA65_PUBKEY_BYTES = 1952;
export const MLDSA65_SIG_BYTES = 3309;
export const SPHINCS_PUBKEY_BYTES = 33;
export const SPHINCS_SIG_BYTES = 7856;
export const UOV_REFERENCE_BYTES = 21;
export const UOV_SIG_BYTES = 135;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function pqKeySetFeeDrops(feeResult: any, keyFormHexLen: number = UOV_KEY_FORM_HEX_LEN): number {
  const d = feeResult?.drops || {};
  const base = Math.max(Number(d.open_ledger_fee || 10), Number(d.base_fee || 10), Number(d.minimum_fee || 10));
  const lv = feeResult?.levels || {};
  const load = Math.max(1, Number(lv.open_ledger_level || 256) / Number(lv.reference_level || 256));
  const bytes = Math.ceil(keyFormHexLen / 2);
  return Math.min(PQKEYSET_FEE_CAP_DROPS, Math.ceil((base + bytes) * load * 1.25));
}

/** Extra bytes a signature adds over a secp256k1 signature (33 byte key, about 71 byte signature). */
export function pqExtraBytes(keyType: string): number {
  if (keyType === "dilithium") return DILITHIUM_PUBKEY_BYTES + DILITHIUM_SIG_BYTES - 33 - 71;
  if (keyType === "falcon") return FALCON_PUBKEY_BYTES + FALCON_SIG_BYTES - 33 - 71;
  if (keyType === "ml-dsa-65") return MLDSA65_PUBKEY_BYTES + MLDSA65_SIG_BYTES - 33 - 71;
  if (keyType === "sphincs") return SPHINCS_PUBKEY_BYTES + SPHINCS_SIG_BYTES - 33 - 71;
  if (keyType === "uov") return UOV_REFERENCE_BYTES + UOV_SIG_BYTES - 33 - 71;
  return 0;
}
