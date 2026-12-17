import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { RestoredRunBanner } from "../components/RestoredRunBanner";
import { StartConfirmModal } from "../components/StartConfirmModal";
import { planStatsPreview } from "../fire/plan";
import { formatWaitCountdown } from "../fire/progressLabel";
import type { PlanStatsPreview } from "../fire/types";
import { EXPLORER_LEDGER } from "../net/constants";
import { avgTxPerLedger, maxTxInWindow, txInWindow } from "../net/meter";
import { useBarrageSession } from "../session/BarrageSession";
import { expectedCastCount } from "../wallets/cast";
import { listCastWallets } from "../wallets/store";
import {
  ALPHA_KEY_TYPES,
  KEY_LABEL,
  LANE_NAMES,
  laneIdFor,
  type BarrageKeyType,
  type CastWallet,
} from "../wallets/types";

type Props = {
  onGoReel?: () => void;
  onGoWallets?: (opts?: { autoCreate?: boolean }) => void;
};

function Tile({
  label,
  value,
  sub,
  title,
}: {
  label: string;
  value: string;
  sub?: string;
  title?: string;
}) {
  return (
    <div className="mb-live-tile" title={title || sub || value}>
      <p className="mb-label mb-live-tile-label">{label}</p>
      <p className="mb-mono mb-live-tile-value">{value}</p>
      {sub ? <p className="mb-muted-text mb-live-tile-sub">{sub}</p> : <p className="mb-live-tile-sub mb-live-tile-sub-spacer">&nbsp;</p>}
    </div>
  );
}

function keyLaneReady(wallets: CastWallet[], keyType: BarrageKeyType): boolean {
  const laneId = laneIdFor(keyType);
  return LANE_NAMES.every((name) => wallets.some((w) => w.laneId === laneId && w.name === name));
}

export function BarragePage({ onGoReel, onGoWallets }: Props) {
  const {
    node,
    samples,
    streamErr,
    netTps,
    phase,
    startedAt,
    stopBarrage,
    startBarrage,
    lanes,
    continuous,
    setContinuous,
    lap,
    clearReel,
    willOverwrite,
    refreshWillOverwrite,
    clearRestoredNote,
    resumeOffer,
  } = useBarrageSession();
  const [wallets, setWallets] = useState<CastWallet[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmStats, setConfirmStats] = useState<PlanStatsPreview | null>(null);
  const expected = expectedCastCount();
  const castCount = wallets.length;

  useEffect(() => {
    void listCastWallets().then(setWallets);
  }, [phase]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const last = samples.length ? samples[samples.length - 1] : null;
  const prev = samples.length > 1 ? samples[samples.length - 2] : null;
  const ledger = last?.index ?? node?.validatedSeq ?? null;
  const buildFull = node?.buildVersion || "";
  const buildShort = buildFull
    ? buildFull.replace(/^rippled[- ]?/i, "").replace(/alphanet\.3\+/i, "a3+")
    : "-";
  const load = node?.loadFactor == null ? "-" : node.loadFactor >= 1 ? node.loadFactor.toFixed(2) : node.loadFactor.toFixed(3);
  const castReady = castCount >= expected;
  const running = phase === "running";

  /** Newest on the left - same reading order as the ledger cards. */
  const strip = samples.slice(-40).slice().reverse();
  const peak = Math.max(1, maxTxInWindow(samples, 40));
  const tx10 = txInWindow(samples, 10);
  const avgTx = avgTxPerLedger(samples, 10);
  const converge = node?.convergeTimeS;
  const proposers = node?.proposers;
  const lastGapSec = last && prev ? ((last.closeMs - prev.closeMs) / 1000).toFixed(1) : null;
  const ageSec = last ? Math.max(0, Math.round((now - last.closeMs) / 1000)) : null;

  /** Newest first - full ring, horizontal scroll. */
  const recent = useMemo(() => {
    const xs = samples.slice().reverse();
    return xs.map((s, i) => {
      const older = xs[i + 1];
      const gap = older ? ((s.closeMs - older.closeMs) / 1000).toFixed(1) : "-";
      return { ...s, gap };
    });
  }, [samples]);

  const sessionAge =
    startedAt && running
      ? (() => {
          const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
          const m = Math.floor(sec / 60);
          const s = sec % 60;
          return `${m}:${String(s).padStart(2, "0")}`;
        })()
      : null;

  const readyLaneCount = useMemo(
    () => ALPHA_KEY_TYPES.filter((k) => keyLaneReady(wallets, k)).length,
    [wallets],
  );

  const onStartClick = () => {
    const lanesReady = Math.max(1, readyLaneCount);
    setConfirmStats(planStatsPreview(lanesReady));
    void refreshWillOverwrite().finally(() => setConfirmOpen(true));
  };

  const onConfirmStart = () => {
    setConfirmOpen(false);
    clearRestoredNote();
    clearReel();
    startBarrage({ continuous });
  };

  return (
    <div style={{ display: "grid", gap: 14, minWidth: 0, overflowX: "hidden" }}>
      {confirmOpen && confirmStats ? (
        <StartConfirmModal
          open
          laneCount={Math.max(1, readyLaneCount)}
          continuous={continuous}
          stats={confirmStats}
          willOverwrite={willOverwrite}
          hasInterrupted={resumeOffer}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={onConfirmStart}
        />
      ) : null}
      <PageHeader title="Barrage" blurb="Live AlphaNet pulse. Stay here or open the Reel anytime." />
      <RestoredRunBanner onGoWallets={onGoWallets} />

      <div
        className="mb-card"
        style={{
          padding: 20,
          display: "grid",
          gap: 14,
          borderColor: running ? "color-mix(in srgb, var(--mb-primary) 40%, var(--mb-border))" : undefined,
          background: running ? "color-mix(in srgb, var(--mb-primary) 8%, var(--mb-card))" : undefined,
        }}
        data-testid="xb-start-strip"
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "6px 12px", minWidth: 0, flex: "1 1 14rem" }}>
            <p className="mb-label" style={{ margin: 0 }}>
              Start Barrage
            </p>
            <p className="mb-muted-text" style={{ margin: 0, fontSize: 13, lineHeight: 1.4 }}>
              {running
                ? `Running${continuous ? ` · Lap ${lap}` : ""}${sessionAge ? ` · ${sessionAge}` : ""}${startedAt ? ` · since ${new Date(startedAt).toLocaleTimeString()}` : ""}`
                : castReady
                  ? "All key lanes ready. Fire when you want."
                  : "Set up wallets first, then start the run."}
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <label
              className="mb-muted-text"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 13,
                cursor: running ? "default" : "pointer",
                userSelect: "none",
                opacity: running ? 0.7 : 1,
              }}
              title="Up to 3 laps, then auto-stop. Between laps, Bank refill and wallet cleanup. Stats keeps the last 3 runs for compare."
              data-testid="xb-continuous"
            >
              <input
                type="checkbox"
                checked={continuous}
                disabled={running}
                onChange={(e) => setContinuous(e.target.checked)}
                style={{ accentColor: "var(--mb-primary)" }}
              />
              Continuous ×3
            </label>
            {running ? (
              <button type="button" className="mb-btn mb-btn-danger" onClick={() => stopBarrage()}>
                Stop Barrage
              </button>
            ) : castReady ? (
              <button type="button" className="mb-btn mb-btn-primary" onClick={onStartClick} data-testid="xb-start-barrage">
                Start Barrage
              </button>
            ) : (
              <button
                type="button"
                className="mb-btn mb-btn-primary"
                title="Open Wallets and create lab wallets"
                onClick={() => onGoWallets?.({ autoCreate: true })}
              >
                Setup
              </button>
            )}
            <button type="button" className="mb-btn" onClick={() => onGoReel?.()} disabled={!running && phase === "idle"}>
              Open Reel
            </button>
          </div>
        </div>

        <div className="mb-lanes" data-testid="xb-lanes" aria-label="Key type lanes">
          {ALPHA_KEY_TYPES.map((k) => {
            const lane = lanes.find((l) => l.keyType === k);
            const setupOk = keyLaneReady(wallets, k);
            const liveStatus = running ? lane?.status || "running" : lane?.status === "done" ? "done" : "ready";
            const status = !setupOk ? "setup" : liveStatus;
            const waiting = status === "waiting";
            const waitLeft =
              waiting && lane?.waitEndsAtMs != null ? formatWaitCountdown(lane.waitEndsAtMs, now) : null;
            const pill =
              status === "ready"
                ? "Ready"
                : waiting
                  ? "Wait"
                  : status === "running"
                    ? "Running"
                    : status === "done"
                      ? "Done"
                      : status === "failed"
                        ? "Failed"
                        : "Setup";
            const pillClass =
              status === "ready" || status === "done"
                ? "mb-pill mb-pill-ok"
                : waiting
                  ? "mb-pill mb-pill-wait"
                  : status === "running"
                    ? "mb-pill mb-pill-warn"
                    : status === "failed" || status === "setup"
                      ? "mb-pill mb-pill-warn"
                      : "mb-pill";
            const done = lane?.done ?? 0;
            const detail = waiting
              ? waitLeft
                ? `Wait · ${waitLeft}`
                : "Wait"
              : lane?.text
                ? lane.text
                : !setupOk
                  ? "needs wallets"
                  : "";
            return (
              <div key={k} className={`mb-lane${waiting ? " is-waiting" : ""}`} data-testid={`xb-lane-${k}`}>
                <div className="mb-lane-head">
                  <span className="mb-lane-name">{KEY_LABEL[k]}</span>
                  <span className={pillClass}>{pill}</span>
                </div>
                <div className="mb-lane-bar" aria-hidden>
                  <span style={{ width: running || done ? `${Math.min(100, done ? Math.max(4, done % 100) : 8)}%` : "0%" }} />
                </div>
                <p className="mb-mono mb-lane-text">
                  {done} tx{detail ? ` · ${detail}` : ""}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mb-card" style={{ padding: 20, display: "grid", gap: 18, minWidth: 0, overflow: "hidden" }} data-testid="xb-live-alphanet">
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Live on AlphaNet</h2>
          <p className="mb-mono mb-muted-text" style={{ margin: 0, fontSize: 12, whiteSpace: "nowrap" }}>
            {streamErr
              ? streamErr
              : last
                ? `Ledger ${last.index} · ${ageSec ?? "0"}s ago`
                : node
                  ? "Waiting for next close…"
                  : "Connecting…"}
          </p>
        </div>

        <div className="mb-live-grid">
          <Tile label="Current ledger" value={ledger != null ? String(ledger) : "-"} sub={ageSec != null ? `Closed ${ageSec}s ago` : "Latest confirmed"} />
          <Tile
            label="Transactions just now"
            value={last ? String(last.txnCount) : "-"}
            sub={lastGapSec ? `${lastGapSec}s after the last one` : "In the latest close"}
          />
          <Tile label="Tx in last 10" value={samples.length ? String(tx10) : "-"} sub="Recent activity" />
          <Tile label="Avg per ledger" value={avgTx == null ? "-" : avgTx.toFixed(1)} sub="Last 10 closes" />
          <Tile label="Network speed" value={netTps == null ? "n/a" : `${netTps.toFixed(2)}/s`} sub="Transactions per second" />
          <Tile
            label="Agreement time"
            value={converge == null ? "-" : `${Number(converge).toFixed(converge < 10 ? 3 : 1)}s`}
            sub={
              proposers != null
                ? `${proposers} validators agreed${node?.validationQuorum != null ? ` · quorum ${node.validationQuorum}` : ""}`
                : "From the last ledger close"
            }
            title="How long trusted validators took to agree on the latest ledger (server_info last_close.converge_time_s)"
          />
          <Tile label="Peers" value={node?.peers != null ? String(node.peers) : "-"} sub="Connected nodes" />
          <Tile label="Network state" value={node?.serverState || "-"} sub="How the node is running" />
          <Tile label="Load" value={load} sub="How busy the node is" />
          <Tile label="Software" value={buildShort} sub="Node build" title={buildFull || undefined} />
        </div>

        <div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
            <p className="mb-label" style={{ margin: 0 }}>
              Activity
            </p>
            <span className="mb-muted-text" style={{ fontSize: 11 }}>
              {last ? `Peak ${peak} tx` : "Waiting for ledger closes"}
            </span>
          </div>
          <div className="mb-ledger-strip" role="img" aria-label="Recent ledger transaction counts">
            {strip.length ? (
              strip.map((s) => {
                const h = Math.max(6, Math.round((s.txnCount / peak) * 56));
                return (
                  <div key={s.index} className="mb-ledger-bar-wrap" title={`#${s.index} · ${s.txnCount} tx`}>
                    <span className="mb-mono mb-ledger-bar-count">{s.txnCount}</span>
                    <span
                      className="mb-ledger-bar"
                      style={{
                        height: h,
                        background:
                          s.txnCount > peak * 0.66
                            ? "var(--mb-primary-em)"
                            : s.txnCount > peak * 0.33
                              ? "var(--mb-primary)"
                              : "color-mix(in srgb, var(--mb-primary) 40%, var(--mb-border))",
                      }}
                    />
                  </div>
                );
              })
            ) : (
              <span className="mb-muted-text" style={{ fontSize: 12, padding: "20px 0" }}>
                Waiting for closed ledgers…
              </span>
            )}
          </div>
        </div>

        <details className="mb-ledger-fold">
          <summary className="mb-ledger-fold-summary">
            <span className="mb-label" style={{ margin: 0 }}>
              Recent ledgers
            </span>
            <span className="mb-muted-text" style={{ fontSize: 11 }}>
              {recent.length ? `${recent.length} closed · scroll sideways · tap to explore` : "Waiting for closes"}
            </span>
          </summary>
          <div className="mb-ledger-rail" role="list" aria-label="Closed ledgers">
            {recent.length ? (
              recent.map((s) => {
                const age = Math.max(0, Math.round((now - s.closeMs) / 1000));
                return (
                  <a
                    key={s.index}
                    role="listitem"
                    className="mb-ledger-card"
                    href={EXPLORER_LEDGER(s.index)}
                    target="_blank"
                    rel="noreferrer"
                    title={`Open ledger ${s.index}`}
                  >
                    <p className="mb-label" style={{ margin: 0, fontSize: 10 }}>
                      Ledger
                    </p>
                    <p className="mb-mono mb-ledger-card-index">{s.index}</p>
                    <div className="mb-ledger-card-meta">
                      <span>
                        <span className="mb-muted-text">Transactions </span>
                        <span className="mb-mono">{s.txnCount}</span>
                      </span>
                      <span>
                        <span className="mb-muted-text">Gap </span>
                        <span className="mb-mono">{s.gap === "-" ? "-" : `${s.gap}s`}</span>
                      </span>
                      <span>
                        <span className="mb-muted-text">Age </span>
                        <span className="mb-mono">{age}s</span>
                      </span>
                    </div>
                    <span className="mb-ledger-card-cta">Open explorer</span>
                  </a>
                );
              })
            ) : (
              <p className="mb-muted-text" style={{ margin: 0, fontSize: 13, padding: "8px 0" }}>
                No closed ledgers yet
              </p>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
