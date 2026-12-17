import { useEffect, useState } from "react";
import { useBarrageSession } from "../session/BarrageSession";
import { expectedCastCount } from "../wallets/cast";
import { listCastWallets } from "../wallets/store";
import { LANE_NAMES, laneIdFor, ALPHA_KEY_TYPES, type CastWallet } from "../wallets/types";

type Props = {
  /** Optional: when Continue is disabled for missing wallets. */
  onGoWallets?: (opts?: { autoCreate?: boolean }) => void;
  testId?: string;
};

function castIsReady(wallets: CastWallet[]): boolean {
  if (wallets.length < expectedCastCount()) return false;
  return ALPHA_KEY_TYPES.some((k) => {
    const laneId = laneIdFor(k);
    return LANE_NAMES.every((name) => wallets.some((w) => w.laneId === laneId && w.name === name));
  });
}

/** Continue / Reset / Dismiss for an interrupted or stoppable restored run. Shared across Barrage, Reel, Stats. */
export function RestoredRunBanner({ onGoWallets, testId = "xb-restored-note" }: Props) {
  const {
    phase,
    lap,
    restoredNote,
    clearRestoredNote,
    resumeOffer,
    canContinue,
    continueBarrage,
    resetInterruptedRun,
  } = useBarrageSession();
  const [wallets, setWallets] = useState<CastWallet[]>([]);
  const [resetConfirm, setResetConfirm] = useState(false);
  const running = phase === "running";

  useEffect(() => {
    void listCastWallets().then(setWallets);
  }, [phase, resumeOffer]);

  if (!resumeOffer && !restoredNote) return null;

  const ready = castIsReady(wallets);

  return (
    <div className="mb-card mb-restored-note" style={{ padding: "12px 16px" }} data-testid={testId}>
      <div className="mb-restored-row">
        <p className="mb-muted-text" style={{ margin: 0, fontSize: 13, lineHeight: 1.45, flex: 1, minWidth: 0 }}>
          {restoredNote ||
            (canContinue
              ? `Interrupted run ready to resume from where it stopped (lap ${Math.max(1, lap)}).`
              : "Restored run loaded. Start a new Barrage when ready.")}
        </p>
        <div className="mb-restored-actions">
          {canContinue ? (
            <button
              type="button"
              className="mb-btn mb-btn-primary"
              disabled={!ready || running}
              title={
                ready
                  ? "Pick up each unfinished lane from the next step (Reel progress stays)"
                  : "Set up wallets first"
              }
              data-testid="xb-continue-barrage"
              onClick={() => {
                setResetConfirm(false);
                continueBarrage();
              }}
            >
              Continue
            </button>
          ) : null}
          {resumeOffer ? (
            resetConfirm ? (
              <>
                <button
                  type="button"
                  className="mb-btn mb-btn-danger"
                  data-testid="xb-reset-confirm"
                  onClick={() => {
                    setResetConfirm(false);
                    void resetInterruptedRun();
                  }}
                >
                  Remove run
                </button>
                <button type="button" className="mb-btn" onClick={() => setResetConfirm(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className="mb-btn"
                data-testid="xb-reset-interrupted"
                onClick={() => setResetConfirm(true)}
              >
                Reset
              </button>
            )
          ) : null}
          {restoredNote ? (
            <button
              type="button"
              className="mb-btn"
              onClick={() => {
                clearRestoredNote();
                setResetConfirm(false);
              }}
            >
              Dismiss
            </button>
          ) : null}
        </div>
      </div>
      {resetConfirm ? (
        <p className="mb-muted-text" style={{ margin: "8px 0 0", fontSize: 12 }}>
          Remove this interrupted run from saved history? Other runs stay for Stats.
        </p>
      ) : null}
      {canContinue && !ready ? (
        <p className="mb-muted-text" style={{ margin: "8px 0 0", fontSize: 12 }}>
          Lab wallets needed before Continue.
          {onGoWallets ? (
            <>
              {" "}
              <button
                type="button"
                className="mb-btn"
                style={{ marginLeft: 4 }}
                onClick={() => onGoWallets({ autoCreate: true })}
              >
                Setup
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
