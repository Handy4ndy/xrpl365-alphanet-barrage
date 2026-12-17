import { useCallback, useState } from "react";
import type { AppView } from "../shell/AppShell";
import { metaForView, OG_CARD_VERSION } from "../seo/pages";
import { absoluteUrl } from "../seo/site";

type Props = {
  view: AppView;
  /** Compact header style vs landing primary. */
  variant?: "header" | "page";
};

function buildXIntent(url: string, text: string): string {
  const u = new URL("https://x.com/intent/post");
  u.searchParams.set("url", url);
  u.searchParams.set("text", text);
  return u.toString();
}

export function ShareButton({ view, variant = "page" }: Props) {
  const [copied, setCopied] = useState(false);
  const meta = metaForView(view);

  const onShare = useCallback(async () => {
    const base = absoluteUrl(meta.path);
    const url = `${base}${base.includes("?") ? "&" : "?"}card=${OG_CARD_VERSION}`;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({ title: meta.title, text: meta.description, url });
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* fall through to X */
    }
    window.open(buildXIntent(url, meta.title), "_blank", "noopener,noreferrer");
  }, [meta]);

  const label = copied ? "Link copied" : "Share";
  const className = variant === "header" ? "mb-btn mb-share-btn mb-share-btn-header" : "mb-btn mb-share-btn";

  return (
    <button
      type="button"
      className={className}
      data-testid="xb-share"
      onClick={() => void onShare()}
      title="Share this page"
      aria-label={copied ? "Link copied to clipboard" : "Share this page"}
      style={
        variant === "header"
          ? { padding: "0.25rem 0.55rem", fontSize: 11, flexShrink: 0 }
          : { padding: "0.55rem 1.1rem", fontSize: 13 }
      }
    >
      {label}
    </button>
  );
}
