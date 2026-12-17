/** In-memory ElGamal key material for one account / issuance (never logged). */
export type ConfMptKeyRecord = {
  holderSecretKey?: string;
  holderPublicKey?: string;
  issuerSecretKey?: string;
  issuerPublicKey?: string;
  plaintextBalance?: string;
};
