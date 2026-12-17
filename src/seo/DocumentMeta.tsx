import { useEffect } from "react";
import type { AppView } from "../shell/AppShell";
import { LANDING_UPDATED, metaForView, OG_CARD_VERSION } from "./pages";
import { absoluteUrl, assetUrl, siteOrigin } from "./site";

function upsertMeta(attr: "name" | "property", key: string, content: string) {
  const sel = `meta[${attr}="${key}"]`;
  let el = document.head.querySelector(sel) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel: string, href: string, extra?: Record<string, string>) {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement("link");
    el.rel = rel;
    document.head.appendChild(el);
  }
  el.href = href;
  if (extra) {
    for (const [k, v] of Object.entries(extra)) el.setAttribute(k, v);
  }
}

/** Keep document title + social meta in sync with the active view. */
export function DocumentMeta({ view }: { view: AppView }) {
  useEffect(() => {
    const meta = metaForView(view);
    const pageUrl = absoluteUrl(meta.path);
    const imageUrl = `${assetUrl(meta.ogImage)}${meta.ogImage.includes("?") ? "&" : "?"}v=${OG_CARD_VERSION}`;
    const origin = siteOrigin();

    document.title = meta.title;
    upsertMeta("name", "description", meta.description);
    upsertMeta("name", "application-name", "XRPL 365 AlphaNet Barrage");
    upsertMeta("name", "author", "XRPL365 LTD");
    upsertMeta("name", "theme-color", "#07080f");
    upsertMeta("name", "color-scheme", "dark");
    upsertMeta("name", "robots", "index,follow");
    upsertMeta("name", "updated", LANDING_UPDATED);

    upsertMeta("property", "og:type", "website");
    upsertMeta("property", "og:site_name", "XRPL 365");
    upsertMeta("property", "og:locale", "en_GB");
    upsertMeta("property", "og:title", meta.title);
    upsertMeta("property", "og:description", meta.description);
    upsertMeta("property", "og:url", pageUrl);
    upsertMeta("property", "og:image", imageUrl);
    upsertMeta("property", "og:image:alt", meta.ogImageAlt);
    upsertMeta("property", "og:image:width", "1200");
    upsertMeta("property", "og:image:height", "630");

    upsertMeta("name", "twitter:card", "summary_large_image");
    upsertMeta("name", "twitter:title", meta.title);
    upsertMeta("name", "twitter:description", meta.description);
    upsertMeta("name", "twitter:image", imageUrl);
    upsertMeta("name", "twitter:image:alt", meta.ogImageAlt);

    upsertLink("canonical", pageUrl);

    let jsonLd = document.getElementById("xb-jsonld") as HTMLScriptElement | null;
    if (!jsonLd) {
      jsonLd = document.createElement("script");
      jsonLd.type = "application/ld+json";
      jsonLd.id = "xb-jsonld";
      document.head.appendChild(jsonLd);
    }
    jsonLd.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "XRPL 365 AlphaNet Barrage",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web",
      url: absoluteUrl("/"),
      description: metaForView("home").description,
      creator: {
        "@type": "Organization",
        name: "XRPL365 LTD",
        url: "https://xrpl365.com/",
      },
      isAccessibleForFree: true,
      ...(origin ? { image: assetUrl("/og/home.png") } : {}),
    });
  }, [view]);

  return null;
}
