import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { RestoredRunBanner } from "../components/RestoredRunBanner";
import type { KeyTypeStats } from "../persist/keyStats";
import type { PersistedRun } from "../persist/runsDb";
import { useBarrageSession } from "../session/BarrageSession";
import { ALPHA_KEY_TYPES, KEY_LABEL, type BarrageKeyType } from "../wallets/types";

const RUN_HUES = ["var(--mb-primary)", "var(--mb-ok)", "var(--mb-warn)"] as const;

function fmtMs(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "-";
  if (n >= 1000) return `${(n / 1000).toFixed(1)}s`;
  return `${Math.round(n)}ms`;
}

function fmtB(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "-";
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${Math.round(n)} B`;
}

function fmtFee(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "-";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

function runLabel(run: PersistedRun, index: number): string {
  const t = new Date(run.savedAt || run.startedAt).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `R${index + 1} · ${t}`;
}

function runStatusLabel(run: PersistedRun): { text: string; cls: string } {
  if (run.status === "running") return { text: "Interrupted", cls: "is-interrupted" };
  if (run.status === "stopped") {
    const unfinished = (run.lanes || []).some((l) => l.status !== "done" && l.status !== "setup");
    if (unfinished) return { text: "Stopped", cls: "is-stopped" };
    return { text: "Stopped", cls: "is-stopped" };
  }
  return { text: "Done", cls: "is-done" };
}

function GroupedBarChart({
  title,
  keys,
  runs,
  valueOf,
  format = String,
}: {
  title: string;
  keys: BarrageKeyType[];
  runs: PersistedRun[];
  valueOf: (s: KeyTypeStats | undefined) => number | null;
  format?: (n: number) => string;
}) {
  const series = useMemo(() => {
    return keys.map((k) => ({
      key: k,
      label: KEY_LABEL[k],
      values: runs.map((run) => {
        const st = (run.keyStats || []).find((s) => s.keyType === k);
        return valueOf(st);
      }),
    }));
  }, [keys, runs, valueOf]);

  const max = Math.max(
    1,
    ...series.flatMap((row) => row.values.map((v) => (v == null || !Number.isFinite(v) ? 0 : v))),
  );

  if (!runs.length) return null;

  return (
    <div className="mb-stats-chart-card">
      <p className="mb-label" style={{ margin: "0 0 10px" }}>
        {title}
      </p>
      <div className="mb-stats-chart" role="img" aria-label={title}>
        {series.map((row) => (
          <div key={row.key} className="mb-stats-chart-row">
            <span className="mb-stats-chart-label">{row.label}</span>
            <div className="mb-stats-chart-bars">
              {row.values.map((v, i) => {
                const n = v == null || !Number.isFinite(v) ? 0 : v;
                const pct = Math.max(2, Math.round((n / max) * 100));
                return (
                  <div key={runs[i]!.id} className="mb-stats-bar-wrap" title={`${runLabel(runs[i]!, i)}: ${v == null ? "-" : format(n)}`}>
                    <div
                      className="mb-stats-bar"
                      style={{
                        width: v == null ? "0%" : `${pct}%`,
                        background: RUN_HUES[i % RUN_HUES.length],
                      }}
                    />
                    <span className="mb-mono mb-stats-bar-val">{v == null ? "-" : format(n)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mb-stats-legend">
        {runs.map((r, i) => (
          <span key={r.id} className="mb-stats-legend-item">
            <span className="mb-stats-swatch" style={{ background: RUN_HUES[i % RUN_HUES.length] }} />
            {runLabel(r, i)}
          </span>
        ))}
      </div>
    </div>
  );
}

function downloadText(name: string, body: string, type: string) {
  const blob = new Blob([body], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function StatsPage() {
  const { phase, liveKeyStats, savedRuns, refreshSavedRuns, activeRunId } = useBarrageSession();
  const running = phase === "running";
  const [selected, setSelected] = useState<string[]>([]);
  const [showFees, setShowFees] = useState(false);

  useEffect(() => {
    void refreshSavedRuns();
  }, [refreshSavedRuns, phase]);

  // Default: select all saved runs (max 3). Prefer ones with keyStats.
  useEffect(() => {
    const withStats = savedRuns.filter((r) => (r.keyStats?.length || 0) > 0);
    const pool = withStats.length ? withStats : savedRuns;
    setSelected((prev) => {
      if (prev.length && prev.every((id) => pool.some((r) => r.id === id))) return prev;
      return pool.slice(0, 3).map((r) => r.id);
    });
  }, [savedRuns]);

  const compareRuns = useMemo(() => {
    const picked = savedRuns.filter((r) => selected.includes(r.id));
    // Live overlay: if running, inject a synthetic "live" run at front for charts/table.
    if (running && liveKeyStats.length) {
      const live: PersistedRun = {
        id: activeRunId || "live",
        savedAt: Date.now(),
        startedAt: Date.now(),
        status: "running",
        continuous: false,
        lap: 1,
        lanes: [],
        cells: [],
        keyStats: liveKeyStats,
        byteEstimate: 0,
      };
      return [live, ...picked.filter((r) => r.id !== live.id)].slice(0, 3);
    }
    return picked.slice(0, 3);
  }, [savedRuns, selected, running, liveKeyStats, activeRunId]);

  const keys = useMemo(() => {
    const seen = new Set<BarrageKeyType>();
    for (const run of compareRuns) {
      for (const s of run.keyStats || []) seen.add(s.keyType);
    }
    return ALPHA_KEY_TYPES.filter((k) => seen.has(k));
  }, [compareRuns]);

  const toggleRun = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const exportCsv = () => {
    if (!compareRuns.length) return;
    const lines = ["runId,key,tx,passed,expected,unexpected,skipped,blobB,sigB,signMs,signMsP95,ledgerMs,ledgerMsP95,feeDropsP50,feeDropsSum"];
    for (const run of compareRuns) {
      for (const s of run.keyStats || []) {
        lines.push(
          [
            run.id,
            s.keyType,
            s.tx,
            s.passed,
            s.expected,
            s.unexpected,
            s.skipped,
            s.blobB ?? "",
            s.sigB ?? "",
            s.signMs ?? "",
            s.signMsP95 ?? "",
            s.ledgerMs ?? "",
            s.ledgerMsP95 ?? "",
            s.feeDropsP50 ?? "",
            s.feeDropsSum,
          ].join(","),
        );
      }
    }
    // Second sheet-style block: skip / unexpected cells from lean Reel (when present).
    lines.push("");
    lines.push("runId,lap,lane,area,tt,title,score,result,note,hash");
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    for (const run of compareRuns) {
      for (const c of run.cells || []) {
        if (c.score !== "skipped" && c.score !== "unexpected") continue;
        lines.push(
          [
            run.id,
            String(c.lap || 1),
            c.lane,
            c.area,
            c.tt,
            c.title || "",
            c.score,
            c.result || "",
            c.note || "",
            c.hash || "",
          ]
            .map((x) => esc(String(x)))
            .join(","),
        );
      }
    }
    downloadText(`barrage-stats-${Date.now()}.csv`, lines.join("\n"), "text/csv");
  };

  const exportJson = () => {
    if (!compareRuns.length) return;
    const payload = compareRuns.map((r) => {
      const skips = (r.cells || []).filter((c) => c.score === "skipped" || c.score === "unexpected");
      return {
        id: r.id,
        savedAt: r.savedAt,
        status: r.status,
        lap: r.lap,
        lapsCompleted: r.lapsCompleted,
        keyStats: r.keyStats || [],
        skipUnexpected: skips,
      };
    });
    downloadText(`barrage-stats-${Date.now()}.json`, JSON.stringify(payload, null, 2), "application/json");
  };

  return (
    <div style={{ display: "grid", gap: 14, minWidth: 0 }}>
      <PageHeader
        title="Stats"
        blurb="Per-keytype report across saved runs. Sign is local crypto time (differs by key). Ledger is submit-return to validated sighting on AlphaNet, so similar times across keys are normal."
        meta={compareRuns.length ? `${compareRuns.length} run(s) · ${keys.length} keys` : "No runs yet"}
      />

      <RestoredRunBanner testId="xb-stats-restored" />

      {running ? (
        <div className="mb-card" style={{ padding: "12px 16px" }} data-testid="xb-stats-live">
          <p className="mb-muted-text" style={{ margin: 0, fontSize: 13 }}>
            Updating from the live Barrage run. Checkpointed rollups land in saved history as the run progresses.
          </p>
        </div>
      ) : null}

      <div className="mb-card" style={{ padding: 20, display: "grid", gap: 14 }} data-testid="xb-stats">
        <div className="mb-stats-toolbar">
          <div className="mb-stats-run-picks">
            <span className="mb-label" style={{ margin: 0 }}>
              Compare runs
            </span>
            {!savedRuns.length && !running ? (
              <span className="mb-muted-text" style={{ fontSize: 13 }}>
                Finish a Barrage run to populate Stats.
              </span>
            ) : (
              savedRuns.slice(0, 3).map((r, i) => {
                const st = running && r.id === activeRunId ? { text: "Live", cls: "is-live" } : runStatusLabel(r);
                return (
                  <label key={r.id} className={`mb-stats-run-chip${selected.includes(r.id) ? " is-on" : ""}`}>
                    <input
                      type="checkbox"
                      checked={selected.includes(r.id)}
                      onChange={() => toggleRun(r.id)}
                      disabled={running && r.id === activeRunId}
                    />
                    <span>
                      {runLabel(r, i)}
                      <span className={`mb-stats-status ${st.cls}`}>{st.text}</span>
                      {r.keyStats?.length ? "" : " · no rollup"}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          <div className="mb-stats-actions">
            <label className="mb-muted-text" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={showFees} onChange={(e) => setShowFees(e.target.checked)} />
              Fees
            </label>
            <button type="button" className="mb-btn" disabled={!compareRuns.length} onClick={exportCsv}>
              CSV
            </button>
            <button type="button" className="mb-btn" disabled={!compareRuns.length} onClick={exportJson}>
              JSON
            </button>
          </div>
        </div>

        {!compareRuns.length || !keys.length ? (
          <p className="mb-muted-text" style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>
            No keytype rollups yet. Start Barrage, then return here. Each finished run keeps a lean per-key report (sign,
            ledger, blob, sig, outcomes) for comparison. Interrupted runs resume from Barrage with Continue.
          </p>
        ) : (
          <>
            <div className="mb-stats-table-scroll">
              <table className="mb-stats-table">
                <thead>
                  <tr>
                    <th rowSpan={2} className="mb-stats-key">
                      Key
                    </th>
                    {compareRuns.map((r, i) => {
                      const isLive = r.status === "running" && r.id === (activeRunId || "live");
                      const st = runStatusLabel(r);
                      return (
                        <th key={r.id} colSpan={showFees ? 11 : 9} className="mb-stats-run-head">
                          <span className="mb-stats-run-head-inner">
                            <span className="mb-stats-swatch" style={{ background: RUN_HUES[i % RUN_HUES.length] }} />
                            {isLive ? (
                              <span className="mb-stats-status is-live">Live</span>
                            ) : (
                              <>
                                <span className="mb-stats-run-title">{runLabel(r, i)}</span>
                                <span className={`mb-stats-status ${st.cls}`}>{st.text}</span>
                              </>
                            )}
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                  <tr>
                    {compareRuns.map((r) => (
                      <FragmentCols key={r.id} showFees={showFees} />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k}>
                      <td className="mb-stats-key">{KEY_LABEL[k]}</td>
                      {compareRuns.map((run) => {
                        const s = (run.keyStats || []).find((x) => x.keyType === k);
                        return <FragmentCells key={run.id} s={s} showFees={showFees} />;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mb-stats-charts">
              <GroupedBarChart
                title="Sign p50 (local)"
                keys={keys}
                runs={compareRuns}
                valueOf={(s) => s?.signMs ?? null}
                format={(n) => fmtMs(n)}
              />
              <GroupedBarChart
                title="Ledger p50 (submit → validated)"
                keys={keys}
                runs={compareRuns}
                valueOf={(s) => s?.ledgerMs ?? null}
                format={(n) => fmtMs(n)}
              />
              <GroupedBarChart
                title="Blob size p50"
                keys={keys}
                runs={compareRuns}
                valueOf={(s) => s?.blobB ?? null}
                format={(n) => fmtB(n)}
              />
              <GroupedBarChart
                title="Signature size p50"
                keys={keys}
                runs={compareRuns}
                valueOf={(s) => s?.sigB ?? null}
                format={(n) => fmtB(n)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function FragmentCols({ showFees }: { showFees: boolean }) {
  return (
    <>
      <th className="mb-stats-metric mb-stats-run-start" title="Transactions">
        Tx
      </th>
      <th className="mb-stats-metric" title="Passed">
        Pass
      </th>
      <th className="mb-stats-metric" title="Expected fail">
        Exp
      </th>
      <th className="mb-stats-metric" title="Unexpected fail">
        Bad
      </th>
      <th className="mb-stats-metric" title="Blob size p50">
        Blob
      </th>
      <th className="mb-stats-metric" title="Signature size p50">
        Sig
      </th>
      <th className="mb-stats-metric" title="Sign time p50 (local)">
        Sign
      </th>
      <th className="mb-stats-metric" title="Sign time p95 (local)">
        p95
      </th>
      <th className="mb-stats-metric" title="Ledger time p50 (submit return → validated). Similar across keys.">
        Ledger
      </th>
      {showFees ? (
        <>
          <th className="mb-stats-metric" title="Fee p50 (drops)">
            Fee
          </th>
          <th className="mb-stats-metric" title="Fee sum (drops)">
            Fee Σ
          </th>
        </>
      ) : null}
    </>
  );
}

function FragmentCells({ s, showFees }: { s: KeyTypeStats | undefined; showFees: boolean }) {
  return (
    <>
      <td className="mb-mono mb-stats-metric mb-stats-run-start">{s?.tx ?? "-"}</td>
      <td className="mb-mono mb-stats-metric">{s?.passed ?? "-"}</td>
      <td className="mb-mono mb-stats-metric">{s?.expected ?? "-"}</td>
      <td className="mb-mono mb-stats-metric">{s?.unexpected ?? "-"}</td>
      <td className="mb-mono mb-stats-metric">{fmtB(s?.blobB)}</td>
      <td className="mb-mono mb-stats-metric">{fmtB(s?.sigB)}</td>
      <td className="mb-mono mb-stats-metric">{fmtMs(s?.signMs)}</td>
      <td className="mb-mono mb-stats-metric">{fmtMs(s?.signMsP95)}</td>
      <td className="mb-mono mb-stats-metric">{fmtMs(s?.ledgerMs)}</td>
      {showFees ? (
        <>
          <td className="mb-mono mb-stats-metric">{fmtFee(s?.feeDropsP50)}</td>
          <td className="mb-mono mb-stats-metric">{fmtFee(s?.feeDropsSum)}</td>
        </>
      ) : null}
    </>
  );
}
