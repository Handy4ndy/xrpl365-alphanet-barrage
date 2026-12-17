import { XrplDefinitions } from "ripple-binary-codec";

/**
 * AlphaNet (rippled alphanet builds) fields/TTs are ahead of stock xrpl.js codec defs.
 * Always encode/sign against the connected node's server_definitions.
 */
export function xrplDefinitionsFromServer(result: unknown): XrplDefinitions {
  const defs = new XrplDefinitions(result as ConstructorParameters<typeof XrplDefinitions>[0]);
  defs.associateTypes({});
  return defs;
}

export function isUnknownCodecError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  if (name === "ValidationError") return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /Unknown TransactionType|Unknown field|Invalid field|ValidationError|missing field|cannot encode|BinaryError|fromParser|Unable to interpret|not defined in the definitions/i.test(
    msg,
  );
}
