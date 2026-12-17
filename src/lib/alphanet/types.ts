/** Confidential recipe hint (proofs built at submit time when supported). */
export type ConfStep =
  | { kind: "issuerKey" }
  | { kind: "convert"; amount: number }
  | { kind: "merge" }
  | { kind: "send"; to: "A" | "B" | "C" | "D"; amount: number; tamper?: boolean }
  | { kind: "convertBack"; amount: number }
  | { kind: "clawback"; holder: "A" | "B" | "C" | "D" }
  | { kind: "holderKeyRotate" }
  | { kind: "mirrorIssuer"; holder: "A" | "B" | "C" | "D" }
  | {
      kind: "ballotCreate";
      optionCount: number;
      openInSec: number;
      closeInSec: number;
      question: string;
    }
  | { kind: "ballotVote"; minority?: number; tamper?: boolean }
  | { kind: "ballotFinalize" }
  | { kind: "ballotDelete" };

export type StepTemplate = {
  id: string;
  label: string;
  /** Which session wallet signs: A, B, C or D. */
  as: "A" | "B" | "C" | "D";
  /** Session wallet that adds a CounterpartySignature (CPT prefix), e.g. the firewall counterparty. */
  cosignBy?: "A" | "B" | "C" | "D";
  /** Engine result this step is meant to return (default tesSUCCESS). Shown as an expected result. */
  expect?: string;
  tx: Record<string, unknown>;
  /** Seconds to wait before this step (ledger time gates). */
  waitSec?: number;
  note?: string;
  /** Confidential MPT or ballot step: proofs and ciphertexts are built in the browser just before submit. */
  conf?: ConfStep;
  /** Wave 10 rail phase: Create sets up objects, Use runs the amendment, Unwind removes what the set made. */
  phase?: "create" | "use" | "unwind";
  /**
   * Wave 10: engine results besides tesSUCCESS that still complete an Unwind step, for objects AlphaNet will not
   * let us remove yet. The rail records them as known leftovers instead of hiding them.
   */
  okResults?: string[];
};

export type Recipe = {
  id: string;
  title: string;
  summary: string;
  /** Number of session wallets the recipe needs (A, then B, C, D). */
  wallets: 1 | 2 | 3 | 4;
  /** Generate a new set of wallets for this recipe only (never shared with other cards or the lab). */
  freshWallets?: boolean;
  /** Shown above the run buttons; the user must tick it before anything is submitted. */
  warning?: string;
  /** Sign with this key type whatever the page picker says (wave 6 key type recipes). Implies fresh wallets. */
  keyType?: "ed25519" | "secp256k1" | "dilithium" | "uov" | "falcon" | "ml-dsa-65" | "sphincs";
  steps: StepTemplate[];
};

export type SubmitState = "yes" | "partial" | "workbench" | "readonly";

export type AmendmentCard = {
  /** The amendment name as the AlphaNet node lists it. */
  id: string;
  title: string;
  group: "foundation" | "standard";
  blurb: string;
  explainer: string[];
  adds: string[];
  objects?: string[];
  submit: SubmitState;
  /** Shown on the card whenever it is not fully submittable here. */
  reason?: string;
  recipes?: Recipe[];
  /** Where Workbench or another portal page already covers it. */
  link?: { href: string; label: string };
  /** Facts learned from live AlphaNet submissions. */
  findings?: string[];
};
