/**
 * Canonical site origin for absolute OG / share URLs.
 * Set VITE_SITE_ORIGIN at build time for GitHub Pages
 * (e.g. https://handy4ndy.github.io/xrpl365-alphanet-barrage).
 * Share links fall back to window.location.origin when unset.
 */
export const SITE_ORIGIN_ENV = (import.meta.env.VITE_SITE_ORIGIN as string | undefined)?.replace(/\/$/, "") || "";

/** Vite base path as a prefix without trailing slash ("" for root host). */
export function basePrefix(): string {
  let b = import.meta.env.BASE_URL || "/";
  if (b === "./") b = "/";
  if (b === "/") return "";
  return b.replace(/\/$/, "");
}

export function siteOrigin(): string {
  if (SITE_ORIGIN_ENV) return SITE_ORIGIN_ENV;
  if (typeof window !== "undefined" && window.location?.origin) return window.location.origin;
  return "";
}

/** Absolute HTTPS URL for an app path ("/" or "/wallets"). */
export function absoluteUrl(path: string): string {
  const origin = siteOrigin();
  const prefix = basePrefix();
  const p = !path || path === "/" ? "/" : path.startsWith("/") ? path : `/${path}`;
  const joined = p === "/" ? `${prefix}/` : `${prefix}${p}`;
  if (!origin) return joined;
  return `${origin}${joined}`;
}

/** Absolute URL for a public asset ("/og/home.png"). */
export function assetUrl(path: string): string {
  const origin = siteOrigin();
  const prefix = basePrefix();
  const clean = path.startsWith("/") ? path : `/${path}`;
  const joined = `${prefix}${clean}`;
  if (!origin) return joined;
  return `${origin}${joined}`;
}
