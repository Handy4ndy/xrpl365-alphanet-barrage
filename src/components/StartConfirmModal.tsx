import { useEffect, useId, useRef } from "react";
import type { PlanStatsPreview } from "../fire/types";

type Props = {
  open: boolean;
  laneCount: number;
  continuous: boolean;
  stats: PlanStatsPreview;
  /** New run would drop the oldest of the last 3 saved runs. */
  willOverwrite?: boolean;
  /** An interrupted run is loaded; Start creates a new run instead of Continue. */
  hasInterrupted?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="mb-start-stat">
      <p className="mb-label mb-start-stat-label">{label}</p>
      <p className="mb-mono mb-start-stat-value">{value}</p>
    </div>
  );
}

export function StartConfirmModal({
  open,
  laneCount,
  continuous,
  stats,
  willOverwrite,
  hasInterrupted,
  onCancel,
  onConfirm,
}: Props) {
  const titleId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const gateMins = Math.max(1, Math.round(stats.timeGateSec / 60));
  const approx = stats.alphaApprox ? "~" : "";

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="mb-modal-root"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      data-testid="xb-start-confirm"
    >
      <div className="mb-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="mb-modal-head">
          <h2 id={titleId} className="mb-modal-title">
            Start Barrage?
          </h2>
          <p className="mb-muted-text mb-modal-lead">
            One run fires the full AlphaNet matrix on every ready key lane. Stay on Barrage or open the Reel while it
            runs. Plan on about 1½ hours or more for one lap.
          </p>
        </header>

        <div className="mb-start-stats" aria-label="Run size">
          <Stat label="Lanes" value={String(laneCount)} />
          <Stat label="Tx / lane" value={`${approx}${stats.stepsPerLane}`} />
          <Stat label="Expected fails" value={`~${stats.expectedErrors}`} />
          <Stat label="Rough time" value="~1½ hr+" />
        </div>

        <ul className="mb-modal-list">
          <li>
            <strong>Expect a long run.</strong> One full lap often takes about 1½ hours or longer. That is normal.
            Ledger time gates are only about {gateMins} minutes. Signing, submits, and waits fill the rest.
          </li>
          <li>
            Each lane runs the core set (payments, escrow, DEX, NFT, MPT, vaults, lending), then every Alpha rail:
            Passkeys, Firewall, Beneficiary, Subscriptions, Smart contracts, and more.
          </li>
          <li>
            About {stats.expectedErrors} steps are meant to fail on ledger. The Reel marks those as expected.
          </li>
          {continuous ? (
            <li>
              <strong>Continuous</strong> is on. Up to <strong>3 laps</strong>, then auto-stop. That can mean several
              hours. Between laps, Bank and lab wallets refill.
            </li>
          ) : (
            <li>One lap only. Turn on Continuous before Start for up to 3 laps.</li>
          )}
          {hasInterrupted ? (
            <li>
              An interrupted run is still loaded. This starts a <strong>new</strong> run. Use <strong>Continue</strong>{" "}
              on the banner to pick up each unfinished lane from the next step instead.
            </li>
          ) : null}
          {willOverwrite ? (
            <li>
              This browser keeps the last <strong>3</strong> runs. Starting now removes the oldest saved run.
            </li>
          ) : (
            <li>Lean results stay in this browser (last 3 runs). Leave and come back anytime.</li>
          )}
          <li>Stop Barrage aborts new steps. AlphaNet test XRP only.</li>
        </ul>

        <footer className="mb-modal-actions">
          <button type="button" className="mb-btn" onClick={onCancel} data-testid="xb-start-cancel">
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="mb-btn mb-btn-primary"
            onClick={onConfirm}
            data-testid="xb-start-confirm-go"
          >
            Start Barrage
          </button>
        </footer>
      </div>
    </div>
  );
}
