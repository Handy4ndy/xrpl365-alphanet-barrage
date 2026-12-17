import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { PageHeader } from "../components/PageHeader";
import { Toast, type ToastState } from "../components/Toast";
import type { NodeStatus } from "../net/alphanet";
import { EXPLORER_ACCOUNT } from "../net/constants";
import { createAndFundFullCast, expectedCastCount, missingCastSlots } from "../wallets/cast";
import { balanceMap } from "../wallets/fundCast";
import { clearCastWallets, listCastWallets } from "../wallets/store";
import {
  ALPHA_KEY_TYPES,
  AUTO_CREATE_CAST_KEY,
  BANK_LANE,
  CLAWBACK_LANE,
  KEY_LABEL,
  LANE_NAMES,
  laneIdFor,
  type CastWallet,
} from "../wallets/types";

type Props = {
  status: NodeStatus | null;
  onGoBarrage?: () => void;
};

export function WalletsPage({ status, onGoBarrage }: Props) {
  const [wallets, setWallets] = useState<CastWallet[]>([]);
  const [balances, setBalances] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastState>(null);
  const balTick = useRef(0);

  const reloadWallets = useCallback(async () => {
    const rows = await listCastWallets();
    setWallets(rows);
    return rows;
  }, []);

  const refreshBalances = useCallback(async (rows: CastWallet[]) => {
    if (!rows.length) {
      setBalances({});
      return;
    }
    const tick = ++balTick.current;
    const next = await balanceMap(rows.map((w) => w.address));
    if (tick === balTick.current) setBalances(next);
  }, []);

  const reload = useCallback(async () => {
    const rows = await reloadWallets();
    await refreshBalances(rows);
  }, [reloadWallets, refreshBalances]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const missing = useMemo(() => missingCastSlots(wallets), [wallets]);
  const expected = expectedCastCount();
  const castReady = !busy && missing.length === 0 && wallets.length >= expected;
  const keyPhrase = useMemo(() => {
    const labels = ALPHA_KEY_TYPES.map((k) => KEY_LABEL[k]);
    if (labels.length <= 1) return labels[0] ?? "";
    return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
  }, []);
  const bank = wallets.find((w) => w.name === "Bank" && w.laneId === BANK_LANE);
  const claw = wallets.find((w) => w.name === "Clawback Issuer" && w.laneId === CLAWBACK_LANE);

  const cell = (laneId: string, name: string) => wallets.find((w) => w.laneId === laneId && w.name === name);

  const onProgress = useCallback(
    async (text: string) => {
      setToast({ text, kind: "progress" });
      const rows = await reloadWallets();
      // Skip balance RPC during generate. Only addresses change, which keeps the table calm.
      const funding = /faucet|Bank to|funded|Funding|spendable|ledger/i.test(text);
      if (funding) void refreshBalances(rows);
    },
    [reloadWallets, refreshBalances],
  );

  const onCreateFund = useCallback(async () => {
    setBusy(true);
    setToast({ text: "Starting lab wallets…", kind: "progress" });
    try {
      const result = await createAndFundFullCast(onProgress);
      await reload();
      setToast({
        text: `Done. Created ${result.created} wallet(s), ${result.payments} Bank Batch/Payment submit(s). ${result.wallets.length}/${expected} ready.`,
        kind: "ok",
      });
    } catch (e) {
      await reload();
      setToast({ text: (e as Error).message || "Create and fund wallets failed", kind: "error" });
    } finally {
      setBusy(false);
    }
  }, [onProgress, reload, expected]);

  /** Barrage Setup button: land here and auto-run Create & fund wallets once. */
  useEffect(() => {
    let flag = false;
    try {
      flag = sessionStorage.getItem(AUTO_CREATE_CAST_KEY) === "1";
      if (flag) sessionStorage.removeItem(AUTO_CREATE_CAST_KEY);
    } catch {
      flag = false;
    }
    if (!flag || busy) return;
    void onCreateFund();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount when flagged
  }, []);

  const onClear = async () => {
    if (!window.confirm("Clear every lab wallet from this browser? Seeds cannot be recovered.")) return;
    setBusy(true);
    await clearCastWallets();
    setToast({ text: "Lab wallets cleared.", kind: "ok" });
    await reload();
    setBusy(false);
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <PageHeader
        title="Wallets"
        blurb="Create and fund lab wallets for every AlphaNet key type. Keys stay in this browser."
        meta={`${wallets.length}/${expected}${status?.error ? ` · ${status.error}` : ""}`}
      />

      <div className="mb-card" style={{ padding: 20, display: "grid", gap: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ minWidth: 0, flex: "1 1 280px" }}>
            <p className="mb-label" style={{ margin: 0 }}>
              Lab wallets
            </p>
            <p className="mb-muted-text" style={{ margin: "6px 0 0", fontSize: 13, lineHeight: 1.5, maxWidth: 42 * 16 }}>
              Shared Bank and Clawback for the lab. Alice, Bob, Carol and Issuer for each key type: {keyPhrase}.{" "}
              {missing.length ? `${missing.length} left to create.` : "Ready."}
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" className="mb-btn mb-btn-primary" disabled={busy} onClick={() => void onCreateFund()} data-testid="xb-create-fund-cast">
              {busy ? "Working…" : "Create & fund wallets"}
            </button>
            <button type="button" className="mb-btn mb-btn-danger" disabled={busy || !wallets.length} onClick={() => void onClear()}>
              Clear wallets
            </button>
          </div>
        </div>

        <div style={{ overflowX: "auto", width: "100%" }}>
          <table className="mb-cast-table" style={tableStyle}>
            <colgroup>
              <col style={{ width: "7%" }} />
              {ALPHA_KEY_TYPES.map((k) => (
                <col key={k} style={{ width: `${93 / ALPHA_KEY_TYPES.length}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th style={th}>Role</th>
                {ALPHA_KEY_TYPES.map((k) => (
                  <th key={k} style={th} className="mb-mono">
                    {KEY_LABEL[k]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={tdLabel}>Bank</td>
                <td style={td} colSpan={ALPHA_KEY_TYPES.length}>
                  {bank ? fmtCell(bank, balances[bank.address]) : emptyCell()}
                </td>
              </tr>
              <tr>
                <td style={tdLabel}>Clawback</td>
                <td style={td} colSpan={ALPHA_KEY_TYPES.length}>
                  {claw ? fmtCell(claw, balances[claw.address]) : emptyCell()}
                </td>
              </tr>
              {LANE_NAMES.map((name) => (
                <tr key={name}>
                  <td style={tdLabel}>{name}</td>
                  {ALPHA_KEY_TYPES.map((k) => {
                    const w = cell(laneIdFor(k), name);
                    return (
                      <td key={k} style={td}>
                        {w ? fmtCell(w, balances[w.address]) : emptyCell()}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {castReady ? (
        <div
          className="mb-card"
          style={{
            padding: 20,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            borderColor: "color-mix(in srgb, var(--mb-primary) 40%, var(--mb-border))",
            background: "color-mix(in srgb, var(--mb-primary) 8%, var(--mb-card))",
          }}
          data-testid="xb-barrage-cta"
        >
          <div style={{ minWidth: 0, flex: "1 1 240px" }}>
            <p className="mb-label" style={{ margin: 0 }}>
              Next
            </p>
            <h2 style={{ margin: "6px 0 0", fontSize: 18, fontWeight: 600, letterSpacing: "-0.02em", color: "var(--mb-fg)" }}>
              Wallets ready. Start Barrage next.
            </h2>
            <p className="mb-muted-text" style={{ margin: "8px 0 0", fontSize: 13, lineHeight: 1.5, maxWidth: 36 * 16 }}>
              All {expected} wallets are saved in this browser. Open Barrage to watch AlphaNet live and start your run.
            </p>
          </div>
          <button type="button" className="mb-btn mb-btn-primary" style={{ flexShrink: 0, padding: "0.55rem 1.1rem", fontSize: 13 }} onClick={() => onGoBarrage?.()}>
            Go to Barrage
          </button>
        </div>
      ) : null}

      <Toast toast={toast} busy={busy} onDismiss={() => setToast(null)} />
    </div>
  );
}

const tableStyle: CSSProperties = {
  width: "100%",
  tableLayout: "fixed",
  borderCollapse: "collapse",
  fontSize: 12,
};

const th: CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  borderBottom: "1px solid var(--mb-border)",
  color: "var(--mb-muted-fg)",
  fontWeight: 600,
  fontSize: 11,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const tdLabel: CSSProperties = {
  padding: "8px 10px",
  borderBottom: "1px solid var(--mb-border)",
  fontWeight: 600,
  whiteSpace: "nowrap",
  verticalAlign: "middle",
  overflow: "hidden",
};

const td: CSSProperties = {
  padding: "8px 10px",
  borderBottom: "1px solid var(--mb-border)",
  verticalAlign: "middle",
  fontFamily: "var(--mb-font-mono)",
  fontSize: 11,
  lineHeight: 1.35,
  overflow: "hidden",
};

const cellBox: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  height: 36,
  minHeight: 36,
  maxHeight: 36,
  width: "100%",
  overflow: "hidden",
};

const addrLine: CSSProperties = {
  display: "block",
  width: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
};

const balLine: CSSProperties = {
  display: "block",
  width: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
};

function emptyCell() {
  return (
    <span style={cellBox} aria-hidden>
      <span className="mb-muted-text" style={addrLine}>
        ---
      </span>
      <span className="mb-muted-text" style={balLine}>
        - XRP
      </span>
    </span>
  );
}

function fmtCell(w: CastWallet, bal: number | null | undefined) {
  const balText = bal == null ? "… XRP" : `${bal.toFixed(1)} XRP`;
  return (
    <span style={cellBox}>
      <a
        className="mb-account-link"
        href={EXPLORER_ACCOUNT(w.address)}
        target="_blank"
        rel="noreferrer"
        title={`Open ${w.name} on XRPL Labs explorer`}
        style={addrLine}
      >
        {w.address.slice(0, 8)}…{w.address.slice(-4)}
      </a>
      <span className="mb-muted-text" style={balLine}>
        {balText}
      </span>
    </span>
  );
}
