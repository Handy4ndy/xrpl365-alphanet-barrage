/**
 * After vite build: emit dist/<page>/index.html with page-specific meta for crawlers.
 * Also write dist/404.html SPA fallback for GitHub Pages.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, "../dist");
const indexPath = path.join(dist, "index.html");

if (!fs.existsSync(indexPath)) {
  console.error("dist/index.html missing. Run vite build first.");
  process.exit(1);
}

const SITE = (process.env.VITE_SITE_ORIGIN || "").replace(/\/$/, "");
/** Keep in sync with OG_CARD_VERSION in src/seo/pages.ts */
const OG_V = 3;

const PAGES = [
  {
    dir: "",
    path: "/",
    title: "XRPL 365 · AlphaNet Barrage",
    description:
      "Browser-only live lab for the AlphaNet transaction matrix. Fire key-lane recipes, watch the Reel and stats. An XRPL 365 product. Not affiliated with the XRPL Foundation.",
    image: "/og/home.png",
    imageAlt: "XRPL 365 AlphaNet Barrage share card",
  },
  {
    dir: "wallets",
    path: "/wallets",
    title: "Wallets · AlphaNet Barrage · XRPL 365",
    description:
      "Create and fund lab wallets: Bank and Clawback, plus Alice, Bob, Carol and Issuer across classic and post-quantum key types on AlphaNet.",
    image: "/og/wallets.png",
    imageAlt: "XRPL 365 Barrage Wallets share card",
  },
  {
    dir: "barrage",
    path: "/barrage",
    title: "Barrage · AlphaNet Barrage · XRPL 365",
    description:
      "Start a live AlphaNet Barrage session. Watch ledgers close while every Ready key lane fires the amendment matrix.",
    image: "/og/barrage.png",
    imageAlt: "XRPL 365 Barrage live session share card",
  },
  {
    dir: "reel",
    path: "/reel",
    title: "Reel · AlphaNet Barrage · XRPL 365",
    description:
      "Step-by-step Reel of every Barrage submit: pass, expected fail, skip and unexpected across key lanes.",
    image: "/og/reel.png",
    imageAlt: "XRPL 365 Barrage Reel share card",
  },
  {
    dir: "stats",
    path: "/stats",
    title: "Stats · AlphaNet Barrage · XRPL 365",
    description:
      "Compare the last Barrage runs by key type: sign time, ledger time, blob size, pass rates, plus CSV and JSON export.",
    image: "/og/stats.png",
    imageAlt: "XRPL 365 Barrage Stats share card",
  },
];

function abs(pathOrUrl) {
  if (!SITE) return pathOrUrl;
  if (pathOrUrl.startsWith("http")) return pathOrUrl;
  return `${SITE}${pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`}`;
}

function inject(html, page) {
  const pageUrl = abs(page.path === "/" ? "/" : page.path);
  const imageUrl = `${abs(page.image)}?v=${OG_V}`;
  const block = `
    <title>${page.title}</title>
    <meta name="description" content="${page.description}" />
    <meta name="application-name" content="XRPL 365 AlphaNet Barrage" />
    <meta name="author" content="XRPL365 LTD" />
    <meta name="theme-color" content="#07080f" />
    <meta name="robots" content="index,follow" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="XRPL 365" />
    <meta property="og:locale" content="en_GB" />
    <meta property="og:title" content="${page.title}" />
    <meta property="og:description" content="${page.description}" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:alt" content="${page.imageAlt}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${page.title}" />
    <meta name="twitter:description" content="${page.description}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <meta name="twitter:image:alt" content="${page.imageAlt}" />
`;

  let out = html
    .replace(/<title>[^<]*<\/title>/i, "")
    .replace(/<meta\s+name="description"[^>]*>/i, "");
  // Drop any prior OG/twitter stubs we may have put in the shell.
  out = out.replace(/<meta\s+(property|name)="(og:[^"]+|twitter:[^"]+)"[^>]*>/gi, "");
  out = out.replace(/<link\s+rel="canonical"[^>]*>/i, "");
  out = out.replace(/<\/head>/i, `${block}</head>`);
  return out;
}

const shell = fs.readFileSync(indexPath, "utf8");

for (const page of PAGES) {
  const html = inject(shell, page);
  if (!page.dir) {
    fs.writeFileSync(indexPath, html);
    console.log("meta → dist/index.html");
  } else {
    const dir = path.join(dist, page.dir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), html);
    console.log(`meta → dist/${page.dir}/index.html`);
  }
}

// GitHub Pages SPA fallback: unknown paths serve the app shell (client router resolves).
fs.writeFileSync(path.join(dist, "404.html"), shell);
console.log("wrote dist/404.html");
