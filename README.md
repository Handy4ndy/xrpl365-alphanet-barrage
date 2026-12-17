# XRPL 365 AlphaNet Barrage

Standalone, **browser-only** AlphaNet Barrage. Vite + React + TypeScript → static files.

- **Network:** AlphaNet only (Network ID `24100`, `wss://alphanet.ws.xrplf.org`)
- **Visuals:** XRPL 365 chrome (same tokens as MaxBalance `/prototype/amendments/365`)
- **No backend.** No xrpdev API. Keys stay in the browser.
- **Live (org):** [https://xrpl365.github.io/alphanet-barrage/](https://xrpl365.github.io/alphanet-barrage/)
- **Live (test mirror):** [https://handy4ndy.github.io/xrpl365-alphanet-barrage/](https://handy4ndy.github.io/xrpl365-alphanet-barrage/)
- **Repo:** [xrpl365/alphanet-barrage](https://github.com/xrpl365/alphanet-barrage)

## What it does

- **Wallets:** Create and fund the Barrage cast (Bank + Clawback + Alice/Bob/Carol/Issuer × classic and post-quantum key types). Bank target **10,000 XRP** via the Foundation AlphaNet faucet.
- **Barrage:** Live AlphaNet dashboard (ledger stream + `server_info` on each close). Start/Stop a session that continues across pages while the tab is open. Recipe Fire submits across Ready key lanes.
- **Reel:** Step-by-step view of every submit (pass, expected fail, skip, unexpected).
- **Stats:** Compare runs by key type (sign time, ledger time, blob size, pass rates) with CSV and JSON export. Legacy `/results` bookmarks redirect here.

An XRPL 365 product. Not affiliated with the XRPL Foundation.

## Run locally

```bash
cd xrpl365-alphanet-barrage
npm install
npm run dev
```

Open http://127.0.0.1:5173/

```bash
npm run build && npm run preview
```

Open http://127.0.0.1:4173/. App routes: `/`, `/wallets`, `/barrage`, `/reel`, `/stats`.

## Social meta / GitHub Pages

Per-page title, description, Open Graph and Twitter cards are prerendered into `dist/<page>/index.html` so crawlers get the right card without running JS. Share cards live in `public/og/*.png` (1200×630). Rebuild OG art with `npm run og:render`.

CI builds with:

```text
VITE_BASE=/alphanet-barrage/
VITE_SITE_ORIGIN=https://xrpl365.github.io/alphanet-barrage
```

`dist/404.html` is the SPA fallback for deep links on GitHub Pages. Share uses the header **Share** button (Web Share API, else clipboard + X intent).

Workflow: `.github/workflows/pages.yml` (push to `main` or manual dispatch).

## Faucet

Browser POST to `https://alphanet.faucet.xrplf.org/accounts`. CORS for `http://127.0.0.1:5173` was verified in Phase 0. The live Pages origin may need to be allowlisted by the faucet operators. If CORS fails, use **Import seed** after funding elsewhere.

## Copy tone

User-facing frontend and static copy avoid em dashes and prose semicolons (AI-indicator pass). Code comments and TypeScript syntax are fine. Empty metrics use ASCII `-`.

## Dev note

If Vite prints `ENOSPC: System limit for number of file watchers`, the server still runs; hot reload may not. Raise the limit (`fs.inotify.max_user_watches`) or use `npm run build && npm run preview` for a static check.
