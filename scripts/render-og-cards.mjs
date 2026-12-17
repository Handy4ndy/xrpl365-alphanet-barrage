/**
 * Render 1200×630 OG PNGs into public/og/ via Playwright.
 * Run: npx -p playwright node scripts/render-og-cards.mjs
 */
import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "../public/og");
fs.mkdirSync(outDir, { recursive: true });

/** Shown on every card footer so shares point at the live Pages host. */
const LIVE_HOST = "handy4ndy.github.io/xrpl365-alphanet-barrage";

const PAGES = [
  {
    id: "home",
    kicker: "XRPL 365 product",
    title: "AlphaNet Barrage",
    blurb: "Browser-only live lab for the AlphaNet transaction matrix. Fire every Ready key lane and watch the Reel.",
  },
  {
    id: "wallets",
    kicker: "Wallets",
    title: "Fund the lab wallets",
    blurb: "Bank and Clawback, plus Alice, Bob, Carol and Issuer across classic and post-quantum keys on Network ID 24100.",
  },
  {
    id: "barrage",
    kicker: "Barrage",
    title: "Fire the AlphaNet matrix",
    blurb: "Start a live session. Ledgers close while each key lane submits the amendment recipe set.",
  },
  {
    id: "reel",
    kicker: "Reel",
    title: "Every step on the tape",
    blurb: "Pass, expected fail, skip and unexpected results across key lanes in one matrix.",
  },
  {
    id: "stats",
    kicker: "Stats",
    title: "Compare key-lane runs",
    blurb: "Sign time, ledger time, blob size, pass rates, plus CSV and JSON export across your last saved Barrage runs.",
  },
];

function cardHtml(p) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1200px; height: 630px; overflow: hidden; }
  body {
    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
    color: #eef0f8;
    background: #07080f;
  }
  .frame {
    width: 1200px; height: 630px;
    padding: 48px 56px;
    display: flex; flex-direction: column;
    background:
      radial-gradient(90% 70% at 0% 0%, rgba(62,166,255,0.22), transparent 55%),
      radial-gradient(70% 60% at 100% 100%, rgba(62,166,255,0.08), transparent 50%),
      #07080f;
    border: 1px solid #1e2136;
  }
  .top { display: flex; align-items: center; justify-content: space-between; }
  .brand { display: flex; align-items: center; gap: 16px; }
  .mark {
    width: 56px; height: 56px; border-radius: 12px;
    border: 1px solid #1e2136; background: #161a2b;
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
  }
  .mark svg { width: 56px; height: 56px; }
  .brand-text .name { font-size: 22px; font-weight: 650; letter-spacing: -0.02em; }
  .brand-text .sub {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px; letter-spacing: 1.6px; text-transform: uppercase; color: #8a8fa8; margin-top: 4px;
  }
  .pill {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 13px; color: #7ec8ff;
    border: 1px solid rgba(62,166,255,0.45);
    background: rgba(62,166,255,0.12);
    border-radius: 999px; padding: 8px 14px;
  }
  .mid { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 16px; max-width: 920px; }
  .kicker { color: #3ea6ff; font-size: 14px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; }
  .title { font-size: 64px; font-weight: 650; letter-spacing: -0.035em; line-height: 1.05; }
  .blurb { font-size: 24px; line-height: 1.35; color: #8a8fa8; max-width: 860px; }
  .foot {
    display: flex; justify-content: space-between; align-items: flex-end;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 13px; color: #8a8fa8;
  }
  .foot strong { color: #eef0f8; font-weight: 600; }
</style>
</head>
<body>
  <div class="frame">
    <div class="top">
      <div class="brand">
        <div class="mark">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
            <rect width="512" height="512" fill="#07111F"/>
            <g transform="translate(138 138)">
              <g fill="#DCEEFF">
                <path d="M0 0h112v22H22v90H0V0z"/>
                <path d="M236 236H124v-22h90V124h22v112z"/>
              </g>
              <g fill="#3EA6FF">
                <rect x="66" y="67" width="104" height="18"/>
                <rect x="66" y="109" width="104" height="18"/>
                <rect x="66" y="151" width="104" height="18"/>
              </g>
            </g>
          </svg>
        </div>
        <div class="brand-text">
          <div class="name">XRPL 365</div>
          <div class="sub">AlphaNet Barrage</div>
        </div>
      </div>
      <div class="pill">Network ID 24100</div>
    </div>
    <div class="mid">
      <div class="kicker">${p.kicker}</div>
      <div class="title">${p.title}</div>
      <div class="blurb">${p.blurb}</div>
    </div>
    <div class="foot">
      <div><strong>XRPL 365</strong> · ${LIVE_HOST}</div>
      <div>browser only · AlphaNet 24100</div>
    </div>
  </div>
</body>
</html>`;
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });

for (const p of PAGES) {
  await page.setContent(cardHtml(p), { waitUntil: "load" });
  const out = path.join(outDir, `${p.id}.png`);
  await page.screenshot({ path: out, type: "png" });
  console.log("wrote", out);
}

await browser.close();
console.log("done", PAGES.length, "cards");
