import type { AppView } from "../shell/AppShell";

export type PageMeta = {
  view: AppView;
  /** URL path without basename (home = "/"). */
  path: string;
  title: string;
  description: string;
  ogImage: string;
  ogImageAlt: string;
};

/** Bump when OG card art changes so share caches refresh. */
export const OG_CARD_VERSION = 2;

/** ISO date of the last landing-copy update (shown on the landing page). */
export const LANDING_UPDATED = "2026-12-17";

export const PAGE_META: Record<AppView, PageMeta> = {
  home: {
    view: "home",
    path: "/",
    title: "XRPL 365 · AlphaNet Barrage",
    description:
      "Browser-only live lab for the AlphaNet transaction matrix. Fire key-lane recipes, watch the Reel and stats. An XRPL 365 product. Not affiliated with the XRPL Foundation.",
    ogImage: "/og/home.png",
    ogImageAlt: "XRPL 365 AlphaNet Barrage share card",
  },
  wallets: {
    view: "wallets",
    path: "/wallets",
    title: "Wallets · AlphaNet Barrage · XRPL 365",
    description:
      "Create and fund lab wallets: Bank and Clawback, plus Alice, Bob, Carol and Issuer across classic and post-quantum key types on AlphaNet.",
    ogImage: "/og/wallets.png",
    ogImageAlt: "XRPL 365 Barrage Wallets share card",
  },
  barrage: {
    view: "barrage",
    path: "/barrage",
    title: "Barrage · AlphaNet Barrage · XRPL 365",
    description:
      "Start a live AlphaNet Barrage session. Watch ledgers close while every Ready key lane fires the amendment matrix.",
    ogImage: "/og/barrage.png",
    ogImageAlt: "XRPL 365 Barrage live session share card",
  },
  reel: {
    view: "reel",
    path: "/reel",
    title: "Reel · AlphaNet Barrage · XRPL 365",
    description:
      "Step-by-step Reel of every Barrage submit: pass, expected fail, skip and unexpected across key lanes.",
    ogImage: "/og/reel.png",
    ogImageAlt: "XRPL 365 Barrage Reel share card",
  },
  stats: {
    view: "stats",
    path: "/stats",
    title: "Stats · AlphaNet Barrage · XRPL 365",
    description:
      "Compare the last Barrage runs by key type: sign time, ledger time, blob size, pass rates, plus CSV and JSON export.",
    ogImage: "/og/stats.png",
    ogImageAlt: "XRPL 365 Barrage Stats share card",
  },
};

export function metaForView(view: AppView): PageMeta {
  return PAGE_META[view];
}

export function viewFromPath(pathname: string, base = "/"): AppView | null {
  const baseNorm = base.endsWith("/") ? base.slice(0, -1) : base;
  let path = pathname;
  if (baseNorm && baseNorm !== "." && path.startsWith(baseNorm)) {
    path = path.slice(baseNorm.length) || "/";
  }
  if (!path.startsWith("/")) path = `/${path}`;
  path = path.replace(/\/+$/, "") || "/";
  for (const m of Object.values(PAGE_META)) {
    const p = m.path.replace(/\/+$/, "") || "/";
    if (p === path) return m.view;
  }
  return null;
}
