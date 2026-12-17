/**
 * Root landing for AlphaNet Barrage: purpose, AlphaNet caveat, XRPL 365 attribution.
 * Bump LANDING_UPDATED when this page copy changes.
 */
import { ShareButton } from "../components/ShareButton";
import { LANDING_UPDATED } from "../seo/pages";

export { LANDING_UPDATED };

type Props = {
  onEnter: () => void;
};

function formatUpdated(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[m - 1]} ${y}`;
}

export function LandingPage({ onEnter }: Props) {
  return (
    <div className="mb-landing" data-testid="xb-landing" style={{ display: "grid", gap: 16 }}>
      <section className="mb-card mb-landing-hero" style={{ padding: "28px 24px" }}>
        <p className="mb-label" style={{ margin: "0 0 10px" }}>
          XRPL 365 product
        </p>
        <h1 className="mb-landing-title" style={{ margin: "0 0 12px", fontSize: "clamp(1.45rem, 3.2vw, 1.85rem)", fontWeight: 650, letterSpacing: "-0.03em", lineHeight: 1.2 }}>
          AlphaNet Barrage
        </h1>
        <p style={{ margin: "0 0 18px", fontSize: 15, lineHeight: 1.55, color: "var(--mb-fg)", maxWidth: 52 * 16 }}>
          Fire the AlphaNet transaction matrix from your browser. Watch live ledgers, a per-step Reel, and key-lane stats while you stress-test amendments and signing paths on Network ID 24100.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <button type="button" className="mb-btn mb-btn-primary" data-testid="xb-landing-enter" onClick={onEnter} style={{ padding: "0.55rem 1.1rem", fontSize: 13 }}>
            Open Barrage
          </button>
          <ShareButton view="home" variant="page" />
          <span className="mb-mono mb-muted-text" style={{ fontSize: 11 }}>
            Page updated {formatUpdated(LANDING_UPDATED)}
          </span>
        </div>
      </section>

      <section className="mb-landing-grid" style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        <div className="mb-card" style={{ padding: 18 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>What it is for</h2>
          <p className="mb-muted-text" style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>
            Barrage is a live lab for builders and testers. Create a funded cast of wallets across classic and post-quantum key types, then run the full AlphaNet recipe matrix in one session. Use it to see what lands, what fails as expected, and how each lane behaves under real ledger time.
          </p>
        </div>
        <div className="mb-card" style={{ padding: 18 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>How a session works</h2>
          <ul className="mb-muted-text" style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.55 }}>
            <li>Fund wallets from the Bank with the public AlphaNet faucet</li>
            <li>Start Barrage to fire core and Alpha amendment recipes per key lane</li>
            <li>Follow the Reel for each step, then compare Stats across saved runs</li>
          </ul>
        </div>
        <div className="mb-card" style={{ padding: 18 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>Browser only</h2>
          <p className="mb-muted-text" style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>
            Keys and run history stay in this browser. There is no XRPL 365 account login and no hosted key custody. Clear the cast or site data when you are done if you want a clean slate.
          </p>
        </div>
      </section>

      <aside className="mb-card mb-landing-disclaimer" data-testid="xb-landing-disclaimer" style={{ padding: 18, borderColor: "color-mix(in srgb, var(--mb-warn) 40%, var(--mb-border))" }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600, color: "var(--mb-warn)" }}>AlphaNet disclaimer</h2>
        <p className="mb-muted-text" style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.55 }}>
          AlphaNet is a live development network. Features, amendments, and node behaviour change often. We cannot promise that every recipe, signing path, or UI path will succeed on any given day. Treat failures and skips as part of exploring a moving network, not as a product guarantee.
        </p>
        <p className="mb-mono mb-muted-text" style={{ margin: 0, fontSize: 11 }}>
          Landing copy last updated {formatUpdated(LANDING_UPDATED)} ({LANDING_UPDATED})
        </p>
      </aside>

      <section className="mb-card" data-testid="xb-landing-attribution" style={{ padding: 18 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>About this product</h2>
        <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.55, color: "var(--mb-fg)" }}>
          AlphaNet Barrage is an <strong>XRPL 365</strong> product from XRPL365 LTD. It connects to the public AlphaNet endpoints for convenience.
        </p>
        <p className="mb-muted-text" style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>
          XRPL 365 is not endorsed by, affiliated with, or sponsored by the XRPL Foundation. AlphaNet status pages and faucets linked from this app are third-party services. XRPL 365 does not speak for the Foundation.
        </p>
      </section>
    </div>
  );
}
