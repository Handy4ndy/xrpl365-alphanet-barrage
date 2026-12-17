import { useCallback, useEffect, useState } from "react";
import { BarragePage } from "./sections/BarragePage";
import { LandingPage } from "./sections/LandingPage";
import { ReelPage } from "./sections/ReelPage";
import { StatsPage } from "./sections/StatsPage";
import { WalletsPage } from "./sections/WalletsPage";
import { DocumentMeta } from "./seo/DocumentMeta";
import { metaForView, viewFromPath } from "./seo/pages";
import { basePrefix } from "./seo/site";
import { BarrageSessionProvider, useBarrageSession } from "./session/BarrageSession";
import { AppShell, type AppView, type SectionId } from "./shell/AppShell";
import { AUTO_CREATE_CAST_KEY } from "./wallets/types";

const SECTION_KEY = "xb365-section";
const SECTIONS: SectionId[] = ["wallets", "barrage", "reel", "stats"];

function isSection(v: string): v is SectionId {
  return (SECTIONS as string[]).includes(v);
}

function isAppView(v: string): v is AppView {
  return v === "home" || isSection(v);
}

function pathForView(view: AppView): string {
  const prefix = basePrefix();
  const path = metaForView(view).path;
  if (path === "/") return prefix ? `${prefix}/` : "/";
  return `${prefix}${path}`;
}

function normPath(p: string): string {
  const n = p.replace(/\/+$/, "");
  return n || "/";
}

/** Prefer path routes. Legacy `#wallets` hashes still resolve once. */
function readStoredView(): AppView {
  try {
    const hash = window.location.hash.replace(/^#/, "");
    if (hash === "results") return "stats";
    if (hash && isAppView(hash)) return hash;
  } catch {
    /* ignore */
  }
  try {
    const path = window.location.pathname;
    // Old /results bookmarks land on Stats (exports live there).
    if (/\/results\/?$/.test(path)) return "stats";
    const fromPath = viewFromPath(path, basePrefix() || "/");
    if (fromPath) return fromPath;
  } catch {
    /* ignore */
  }
  try {
    const saved = localStorage.getItem(SECTION_KEY);
    if (saved && isAppView(saved) && saved !== "home") return saved;
  } catch {
    /* ignore */
  }
  return "home";
}

function writeUrl(id: AppView, mode: "push" | "replace") {
  const next = pathForView(id);
  const url = `${next}${window.location.search || ""}`;
  if (normPath(window.location.pathname) === normPath(next) && !window.location.hash) return;
  if (mode === "push") window.history.pushState({ view: id }, "", url);
  else window.history.replaceState({ view: id }, "", url);
}

function AppRoutes() {
  const [view, setViewState] = useState<AppView>(() => readStoredView());
  const { node, phase } = useBarrageSession();

  const setView = useCallback((id: AppView) => {
    setViewState(id);
    try {
      if (id === "home") localStorage.removeItem(SECTION_KEY);
      else localStorage.setItem(SECTION_KEY, id);
    } catch {
      /* ignore */
    }
    writeUrl(id, "push");
  }, []);

  useEffect(() => {
    try {
      if (view === "home") localStorage.removeItem(SECTION_KEY);
      else localStorage.setItem(SECTION_KEY, view);
    } catch {
      /* ignore */
    }
    writeUrl(view, "replace");
  }, [view]);

  useEffect(() => {
    const onPop = () => {
      const path = window.location.pathname;
      if (/\/results\/?$/.test(path)) {
        setViewState("stats");
        return;
      }
      const fromPath = viewFromPath(path, basePrefix() || "/");
      setViewState(fromPath || "home");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // One-time legacy hash → path redirect.
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (hash && isAppView(hash)) {
      writeUrl(hash, "replace");
      setViewState(hash);
    }
  }, []);

  return (
    <AppShell section={view} onSection={setView} status={node} runPhase={phase}>
      <DocumentMeta view={view} />
      {view === "home" && <LandingPage onEnter={() => setView("wallets")} />}
      {view === "wallets" && <WalletsPage status={node} onGoBarrage={() => setView("barrage")} />}
      {view === "barrage" && (
        <BarragePage
          onGoReel={() => setView("reel")}
          onGoWallets={(opts) => {
            if (opts?.autoCreate) {
              try {
                sessionStorage.setItem(AUTO_CREATE_CAST_KEY, "1");
              } catch {
                /* ignore */
              }
            }
            setView("wallets");
          }}
        />
      )}
      {view === "reel" && <ReelPage />}
      {view === "stats" && <StatsPage />}
    </AppShell>
  );
}

export default function App() {
  return (
    <BarrageSessionProvider>
      <AppRoutes />
    </BarrageSessionProvider>
  );
}
