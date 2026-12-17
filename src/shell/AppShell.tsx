import type { ReactNode } from "react";
import { ShareButton } from "../components/ShareButton";
import type { NodeStatus } from "../net/alphanet";
import { NETWORK_ID, NETWORK_LABEL, WS_URL } from "../net/constants";
import type { BarrageRunPhase } from "../session/BarrageSession";

export type SectionId = "wallets" | "barrage" | "reel" | "stats";
/** Root landing plus in-app sections. */
export type AppView = "home" | SectionId;

const NAV: { id: SectionId; label: string }[] = [
  { id: "wallets", label: "Wallets" },
  { id: "barrage", label: "Barrage" },
  { id: "reel", label: "Reel" },
  { id: "stats", label: "Stats" },
];

type Props = {
  section: AppView;
  onSection: (id: AppView) => void;
  status: NodeStatus | null;
  runPhase?: BarrageRunPhase;
  children: ReactNode;
};

export function AppShell({ section, onSection, status, runPhase = "idle", children }: Props) {
  const netOk = status?.networkId == null || status.networkId === NETWORK_ID;
  const ledger = status?.validatedSeq;
  const converge = status?.convergeTimeS;
  const buildTitle = status?.buildVersion || undefined;
  const inApp = section !== "home";

  return (
    <div className="mb365">
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          borderBottom: "1px solid var(--mb-border)",
          background: "color-mix(in srgb, var(--mb-bg) 95%, transparent)",
          backdropFilter: "blur(8px)",
        }}
      >
        <div className="mb-wrap" style={{ display: "flex", height: 58, alignItems: "center", gap: 12 }}>
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onSection("home");
            }}
            style={{ display: "flex", minWidth: 0, alignItems: "center", gap: 12, textDecoration: "none" }}
            aria-label="XRPL 365 AlphaNet Barrage home"
          >
            <span
              style={{
                display: "flex",
                height: 36,
                width: 36,
                flexShrink: 0,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                borderRadius: 10,
                border: "1px solid var(--mb-border)",
                background: "var(--mb-muted)",
              }}
            >
              <img src={`${import.meta.env.BASE_URL}xrpl365/mark.svg`} alt="" width={36} height={36} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 15, fontWeight: 600, letterSpacing: "-0.02em", color: "var(--mb-fg)" }}>XRPL 365</span>
              <span className="mb-mono" style={{ display: "block", fontSize: 10, letterSpacing: "1.4px", color: "var(--mb-muted-fg)", textTransform: "uppercase" }}>
                AlphaNet Barrage
              </span>
            </span>
          </a>

          {inApp ? (
            <nav className="mb-desktop-nav" style={{ marginLeft: 8, display: "none", alignItems: "center", gap: 4 }} aria-label="Barrage sections">
              {NAV.map((item) => (
                <button key={item.id} type="button" className={`mb-nav-link${section === item.id ? " is-active" : ""}`} onClick={() => onSection(item.id)}>
                  {item.label}
                </button>
              ))}
            </nav>
          ) : null}

          <div className="mb-header-chips" style={{ marginLeft: "auto", display: "flex", flexWrap: "nowrap", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden" }}>
            <ShareButton view={section} variant="header" />
            <span
              className={`mb-pill${netOk ? " mb-pill-ok" : " mb-pill-warn"}`}
              title={buildTitle || `${NETWORK_LABEL} · Network ID ${NETWORK_ID}`}
            >
              {NETWORK_LABEL} {NETWORK_ID}
            </span>
            {inApp && ledger != null ? (
              <span className="mb-pill mb-chip-md" title="Latest validated ledger">
                Ledger {ledger}
              </span>
            ) : null}
            {inApp && status?.serverState ? (
              <span className="mb-pill mb-chip-md" title="Node state">
                {status.serverState}
              </span>
            ) : null}
            {inApp && converge != null ? (
              <span className="mb-pill mb-chip-lg" title="Validator agreement time on the last close">
                Agree {Number(converge).toFixed(converge < 10 ? 2 : 1)}s
              </span>
            ) : null}
            {runPhase === "running" ? <span className="mb-pill mb-pill-ok">Barrage</span> : null}
          </div>
        </div>

        {inApp ? (
          <nav
            style={{ display: "flex", gap: 4, overflowX: "auto", borderTop: "1px solid var(--mb-border)", padding: "6px 20px" }}
            className="mb-mobile-nav"
            aria-label="Barrage sections"
          >
            {NAV.map((item) => (
              <button key={item.id} type="button" className={`mb-nav-link${section === item.id ? " is-active" : ""}`} style={{ flexShrink: 0, fontSize: 12 }} onClick={() => onSection(item.id)}>
                {item.label}
              </button>
            ))}
          </nav>
        ) : null}
      </header>

      <main className="mb-wrap" style={{ paddingTop: 20, paddingBottom: 32, minWidth: 0, overflowX: "hidden" }}>
        {children}
      </main>

      <footer style={{ borderTop: "1px solid var(--mb-border)", padding: "14px 0" }}>
        <div
          className="mb-wrap"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "8px 24px",
          }}
        >
          <p className="mb-mono" style={{ margin: 0, fontSize: 11, lineHeight: 1.45, color: "var(--mb-muted-fg)" }}>
            <span style={{ color: "var(--mb-primary)" }}>{NETWORK_LABEL}</span>
            {" · "}Net {NETWORK_ID}
            {" · "}
            <span title={WS_URL}>{WS_URL.replace(/^wss:\/\//, "")}</span>
            {" · "}
            <a href="https://pages.xrpl.foundation/alphanet-status/" target="_blank" rel="noreferrer">
              Status
            </a>
          </p>
          <p
            className="mb-mono"
            style={{ margin: 0, fontSize: 11, lineHeight: 1.45, color: "var(--mb-muted-fg)", textAlign: "right", maxWidth: 420 }}
          >
            © XRPL 365
            {" · "}browser only
            {" · "}
            <a href="https://xrpl365.com/" target="_blank" rel="noreferrer">
              xrpl365.com
            </a>
            {" · "}not affiliated with the XRPL Foundation
          </p>
        </div>
      </footer>

      <style>{`
        @media (min-width: 768px) {
          .mb-desktop-nav { display: flex !important; }
          .mb-mobile-nav { display: none !important; }
        }
        @media (max-width: 900px) {
          .mb365 .mb-chip-lg { display: none !important; }
        }
        @media (max-width: 640px) {
          .mb365 .mb-chip-md { display: none !important; }
        }
      `}</style>
    </div>
  );
}
