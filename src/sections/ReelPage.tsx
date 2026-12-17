import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import { RestoredRunBanner } from "../components/RestoredRunBanner";
import { areaProgressModel } from "../fire/areaExpect";
import type { ReelRow, ReelScore } from "../fire/types";
import { EXPLORER_TX } from "../net/constants";
import { useBarrageSession } from "../session/BarrageSession";
import { ALPHA_KEY_TYPES, KEY_LABEL, type BarrageKeyType } from "../wallets/types";

type Tally = Record<ReelScore, number> & { total: number };

type MatrixRow = {
  key: string;
  tt: string;
  title: string;
  card?: string;
  cells: Partial<Record<BarrageKeyType, ReelRow>>;
};

function tallyRows(rows: ReelRow[]): Tally {
  const t: Tally = { ok: 0, expected: 0, unexpected: 0, skipped: 0, total: rows.length };
  for (const r of rows) t[r.score] += 1;
  return t;
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "total" | "ok" | "expected" | "skipped" | "bad";
}) {
  return (
    <div className={`mb-reel-stat-card mb-reel-stat-card-${tone}`}>
      <p className="mb-label mb-reel-stat-label">{label}</p>
      <p className="mb-mono mb-reel-stat-value">{value}</p>
    </div>
  );
}

function AreaProgress({
  area,
  tally,
  keys,
  lap,
  running,
  lastAtMs,
  nowMs,
}: {
  area: string;
  tally: Tally;
  /** Key lanes that have cells in this area (not every Barrage column). */
  keys: BarrageKeyType[];
  lap: number;
  running: boolean;
  lastAtMs?: number;
  nowMs: number;
}) {
  const { total, ok, expected, unexpected, skipped } = tally;
  if (!total) return null;
  const model = areaProgressModel({
    area,
    submitted: total,
    keys,
    lap: Math.max(1, lap || 1),
    running,
    lastAtMs,
    nowMs,
  });
  // submitted/expected only. areaProgressModel grows expected past plan so no "+N".
  const countLabel = `${total}/${model.expected}`;
  const fillPct = Math.max(0, Math.min(100, model.fillPct));
  return (
    <div className="mb-reel-preview">
      <div className="mb-reel-stat-cards">
        <StatCard label="Submitted" value={total} tone="total" />
        <StatCard label="Passed" value={ok} tone="ok" />
        <StatCard label="Expected" value={expected} tone="expected" />
        <StatCard label="Skipped" value={skipped} tone="skipped" />
        <StatCard label="Unexpected" value={unexpected} tone="bad" />
      </div>
      <div
        className={`mb-reel-bar-card${model.live ? " is-live" : ""}`}
        aria-label={
          model.live
            ? `Area still running ${countLabel}`
            : `Area progress ${countLabel}`
        }
      >
        <div className="mb-reel-bar-head">
          <p className="mb-label mb-reel-stat-label">{model.live ? "Running" : "Progress"}</p>
          <p className="mb-mono mb-reel-bar-count">{countLabel}</p>
        </div>
        <div className="mb-reel-progress-track" aria-hidden>
          <span className="mb-reel-seg mb-reel-seg-run" style={{ width: `${fillPct}%` }} />
        </div>
      </div>
    </div>
  );
}

function resultTone(score: ReelScore): string {
  if (score === "ok") return "mb-reel-cell-ok";
  if (score === "expected") return "mb-reel-cell-expected";
  if (score === "skipped") return "mb-reel-cell-skipped";
  return "mb-reel-cell-bad";
}

function MatrixCell({ row }: { row?: ReelRow }) {
  const code = row ? row.result || (row.score === "skipped" ? "skipped" : "-") : "-";
  const tone = row ? resultTone(row.score) : "mb-reel-cell-empty";
  return (
    <div className={`mb-reel-cell ${tone}`} title={row?.detail || row?.title || undefined}>
      <span className="mb-mono mb-reel-cell-code">{code}</span>
      {/* Always reserve the hash line so late fills do not reflow the row. */}
      {row?.hash ? (
        <a className="mb-mono mb-reel-cell-hash" href={EXPLORER_TX(row.hash)} target="_blank" rel="noreferrer">
          {row.hash.slice(0, 6)}…{row.hash.slice(-4)}
        </a>
      ) : (
        <span className="mb-mono mb-reel-cell-hash mb-reel-cell-hash-slot" aria-hidden>
          ----…----
        </span>
      )}
    </div>
  );
}

function buildMatrix(rows: ReelRow[], lanes: BarrageKeyType[]): MatrixRow[] {
  const order: string[] = [];
  const info = new Map<string, { tt: string; title: string; card?: string }>();
  const cells = new Map<string, ReelRow>();
  for (const r of rows) {
    const key = `${r.area}|${r.stepId || r.tt}|${r.tt}`;
    if (!info.has(key)) {
      order.push(key);
      info.set(key, { tt: r.tt || "-", title: r.title, card: r.card });
    }
    cells.set(`${key}|${r.lane}`, r);
  }
  return order.map((key) => {
    const meta = info.get(key)!;
    const cellMap: Partial<Record<BarrageKeyType, ReelRow>> = {};
    for (const lane of lanes) {
      const hit = cells.get(`${key}|${lane}`);
      if (hit) cellMap[lane] = hit;
    }
    return { key, tt: meta.tt, title: meta.title, card: meta.card, cells: cellMap };
  });
}

function AreaBlock({
  area,
  rows,
  lanes,
  expanded,
  onToggle,
  lap,
  running,
  nowMs,
}: {
  area: string;
  rows: ReelRow[];
  lanes: BarrageKeyType[];
  expanded: boolean;
  onToggle: () => void;
  lap: number;
  running: boolean;
  nowMs: number;
}) {
  const lapN = Math.max(1, lap || 1);
  /** Progress follows the active lap when Continuous kept prior-lap cells. */
  const progressRows = useMemo(() => {
    const forLap = rows.filter((r) => (r.lap || 1) === lapN);
    return forLap.length ? forLap : rows;
  }, [rows, lapN]);
  const tally = useMemo(() => tallyRows(progressRows), [progressRows]);
  /** Plan only the keys that actually have cells in this area. */
  const areaKeys = useMemo(() => {
    const seen = new Set(progressRows.map((r) => r.lane));
    const ordered = ALPHA_KEY_TYPES.filter((k) => seen.has(k));
    return ordered.length ? ordered : lanes;
  }, [progressRows, lanes]);
  const matrix = useMemo(() => buildMatrix(rows, lanes), [rows, lanes]);
  const lastAtMs = useMemo(
    () => progressRows.reduce((m, r) => Math.max(m, r.atMs || 0), 0),
    [progressRows],
  );

  return (
    <div className={`mb-reel-area${expanded ? " is-open" : ""}`} data-testid={`xb-reel-area-${area}`}>
      <button type="button" className="mb-reel-area-head" onClick={onToggle} aria-expanded={expanded}>
        <span className="mb-reel-chevron" aria-hidden>
          {expanded ? "▾" : "▸"}
        </span>
        <span className="mb-label mb-reel-area-title">{area}</span>
        <AreaProgress
          area={area}
          tally={tally}
          keys={areaKeys}
          lap={1}
          running={running}
          lastAtMs={lastAtMs || undefined}
          nowMs={nowMs}
        />
      </button>
      {expanded ? (
        <div className="mb-reel-area-body">
          <div className="mb-reel-matrix-scroll">
            <table className="mb-reel-matrix">
              <thead>
                <tr>
                  <th className="mb-reel-matrix-tx">Tx</th>
                  {lanes.map((k) => (
                    <th key={k}>{KEY_LABEL[k]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.map((row, i) => {
                  const prev = i > 0 ? matrix[i - 1] : null;
                  const recipeBreak = Boolean(row.card && prev?.card && row.card !== prev.card);
                  return (
                    <tr key={row.key} className={recipeBreak ? "mb-reel-recipe-break" : undefined}>
                      <td
                        className="mb-mono mb-reel-matrix-tx"
                        title={row.card ? `${row.card} · ${row.title}` : row.title}
                      >
                        {row.card ? (
                          <>
                            <span className="mb-reel-matrix-recipe">{row.card}</span>
                            <span className="mb-reel-matrix-tt">{row.tt}</span>
                          </>
                        ) : (
                          row.tt
                        )}
                      </td>
                      {lanes.map((k) => (
                        <td key={k}>
                          <MatrixCell row={row.cells[k]} />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ReelPage() {
  const { phase, continuous, lap, reelRows, clearSavedRuns } = useBarrageSession();
  const running = phase === "running";
  /** Accordion: at most one area open. */
  const [openArea, setOpenArea] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const lanes = useMemo(() => {
    const seen = new Set(reelRows.map((r) => r.lane));
    const ordered = ALPHA_KEY_TYPES.filter((k) => seen.has(k));
    return ordered.length ? ordered : ALPHA_KEY_TYPES;
  }, [reelRows]);

  const groups = useMemo(() => {
    const map = new Map<string, ReelRow[]>();
    for (const row of reelRows) {
      const list = map.get(row.area) || [];
      list.push(row);
      map.set(row.area, list);
    }
    return [...map.entries()];
  }, [reelRows]);

  useEffect(() => {
    if (openArea && !groups.some(([a]) => a === openArea)) setOpenArea(null);
  }, [groups, openArea]);

  const toggleArea = (area: string) => {
    setOpenArea((cur) => (cur === area ? null : area));
  };

  const blurb = running
    ? `Live step matrix${continuous ? ` · Lap ${lap}` : ""}. One area open at a time.`
    : reelRows.length
      ? "One area open at a time. Expand for the Tx × key matrix. Lean results stay in this browser."
      : "Submits land here by feature area when Barrage fires. Start from Barrage first.";

  const onClearHistory = () => {
    if (!window.confirm("Clear all saved Barrage runs from this browser?")) return;
    void clearSavedRuns();
  };

  const exportCsv = () => {
    if (!reelRows.length) return;
    const cols = ["lap", "lane", "area", "tt", "title", "stepId", "score", "result", "hash", "note"];
    const lines = [cols.join(",")];
    const esc = (v: string) => {
      if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
      return v;
    };
    for (const r of reelRows) {
      lines.push(
        [
          String(r.lap || 1),
          r.lane,
          r.area,
          r.tt,
          r.title || "",
          r.stepId || "",
          r.score,
          r.result || "",
          r.hash || "",
          r.note || r.detail || "",
        ]
          .map((x) => esc(String(x)))
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `barrage-reel-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: "grid", gap: 14, minWidth: 0 }}>
      <PageHeader
        title="Reel"
        blurb={blurb}
        meta={`${reelRows.length} cell${reelRows.length === 1 ? "" : "s"}${continuous || lap > 0 ? ` · Lap ${Math.max(1, lap)}` : ""}`}
      />

      <RestoredRunBanner testId="xb-reel-restored" />

      <div className="mb-card" style={{ padding: 20, display: "grid", gap: 12 }} data-testid="xb-reel">
        {reelRows.length ? (
          <div className="mb-reel-toolbar">
            <button type="button" className="mb-btn" onClick={exportCsv} data-testid="xb-reel-export">
              Export CSV
            </button>
            <button type="button" className="mb-btn" onClick={onClearHistory} data-testid="xb-clear-runs">
              Clear saved runs
            </button>
          </div>
        ) : null}
        {!reelRows.length ? (
          <p className="mb-muted-text" style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>
            No submits yet. Each area opens as a step matrix: Tx down the left, one column per key lane.
          </p>
        ) : (
          groups.map(([area, rows]) => (
            <AreaBlock
              key={area}
              area={area}
              rows={rows}
              lanes={lanes}
              expanded={openArea === area}
              onToggle={() => toggleArea(area)}
              lap={Math.max(1, lap)}
              running={running}
              nowMs={nowMs}
            />
          ))
        )}
      </div>
    </div>
  );
}
