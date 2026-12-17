import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { BarrageRecord } from "../fire/engine";
import { laneProgressLabel, parseWaitEndsAtMs } from "../fire/progressLabel";
import { recordToReelFields } from "../fire/runCore";
import { CONTINUOUS_MAX_LAPS, runAllMatrixLanes } from "../fire/runMatrix";
import { resumeDoneForLane } from "../fire/resume";
import type { ReelRow } from "../fire/types";
import { fetchNodeStatus, subscribeLedgers, type NodeStatus } from "../net/alphanet";
import { networkTps, pushSample, type LedgerSample } from "../net/meter";
import { aggregateKeyStats, mergeKeyStats, type KeyTypeStats } from "../persist/keyStats";
import { fromLeanCells, leanCellsForPersist } from "../persist/leanReel";
import {
  clearRuns,
  deleteRun,
  getLatestRun,
  listRuns,
  putRun,
  willOverwriteOldest,
  type PersistedRun,
} from "../persist/runsDb";
import { listCastWallets } from "../wallets/store";
import { ALPHA_KEY_TYPES, type BarrageKeyType } from "../wallets/types";

export type BarrageRunPhase = "idle" | "running" | "stopped";

export type LaneProgress = {
  keyType: BarrageKeyType;
  /** Submitted txs counted for this lane in the current session. */
  done: number;
  status: "ready" | "running" | "waiting" | "done" | "failed" | "setup";
  text?: string;
  /** Absolute ms when a ledger time gate opens. Lane card counts down until then. */
  waitEndsAtMs?: number | null;
  /** 1-based step within the current feature area / rail. */
  pathIndex?: number | null;
  pathTotal?: number | null;
};

function emptyLanes(): LaneProgress[] {
  return ALPHA_KEY_TYPES.map((keyType) => ({ keyType, done: 0, status: "ready" as const }));
}

type StartOpts = {
  continuous?: boolean;
};

type BarrageSessionValue = {
  node: NodeStatus | null;
  samples: LedgerSample[];
  streamErr: string;
  netTps: number | null;
  phase: BarrageRunPhase;
  startedAt: number | null;
  stoppedAt: number | null;
  lanes: LaneProgress[];
  continuous: boolean;
  setContinuous: (v: boolean) => void;
  lap: number;
  reelRows: ReelRow[];
  appendReel: (row: Omit<ReelRow, "id" | "atMs" | "lap"> & { id?: string; atMs?: number; lap?: number }) => void;
  clearReel: () => void;
  /** Barrage Fire session stays alive across section changes while the tab is open. */
  startBarrage: (opts?: StartOpts) => void;
  /** Resume unfinished lanes (or next Continuous lap) on the same run id. */
  continueBarrage: () => void;
  /** Drop the interrupted run from IDB and return to idle (other runs kept). */
  resetInterruptedRun: () => Promise<void>;
  stopBarrage: () => void;
  setLaneProgress: (keyType: BarrageKeyType, patch: Partial<LaneProgress>) => void;
  /** Abort signal for in-flight Fire (Phase B+). */
  abortSignal: AbortSignal | null;
  /** Latest run was restored from IndexedDB (interrupted or finished). */
  restoredNote: string | null;
  clearRestoredNote: () => void;
  /** Interrupted/stopped mid-run still available for Continue/Reset after Dismiss. */
  resumeOffer: boolean;
  /** True when Continue can fire (unfinished lanes or next Continuous lap). */
  canContinue: boolean;
  /** Start modal: new run would drop the oldest of 3 saved runs. */
  willOverwrite: boolean;
  refreshWillOverwrite: () => Promise<void>;
  clearSavedRuns: () => Promise<void>;
  activeRunId: string | null;
  /** Live per-key rollup while a run is in memory. */
  liveKeyStats: KeyTypeStats[];
  /** Saved runs (newest first) for Stats compare. */
  savedRuns: PersistedRun[];
  refreshSavedRuns: () => Promise<void>;
};

const Ctx = createContext<BarrageSessionValue | null>(null);

export function useBarrageSession(): BarrageSessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useBarrageSession outside provider");
  return v;
}

function snapLanes(lanes: LaneProgress[]) {
  return lanes.map((l) => ({ keyType: l.keyType, done: l.done, status: l.status }));
}

/**
 * App-scoped live AlphaNet pulse + Barrage run shell.
 * Ledger subscribe + server_info refresh on each validated ledger stay mounted for the SPA session
 * so navigating to Reel (etc.) does not tear down the stream or an active Barrage.
 * Reel / lane snapshots checkpoint to IndexedDB (lean cells, last 3 runs).
 */
export function BarrageSessionProvider({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<NodeStatus | null>(null);
  const [samples, setSamples] = useState<LedgerSample[]>([]);
  const [streamErr, setStreamErr] = useState("");
  const [phase, setPhase] = useState<BarrageRunPhase>("idle");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);
  const [lanes, setLanes] = useState<LaneProgress[]>(() => emptyLanes());
  const [continuous, setContinuous] = useState(false);
  const [lap, setLap] = useState(0);
  const [reelRows, setReelRows] = useState<ReelRow[]>([]);
  const [abortSignal, setAbortSignal] = useState<AbortSignal | null>(null);
  const [restoredNote, setRestoredNote] = useState<string | null>(null);
  const [resumeOffer, setResumeOffer] = useState(false);
  const [willOverwrite, setWillOverwrite] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [liveKeyStats, setLiveKeyStats] = useState<KeyTypeStats[]>([]);
  const [savedRuns, setSavedRuns] = useState<PersistedRun[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const refreshing = useRef(false);
  const reelSeq = useRef(0);
  const runIdRef = useRef<string | null>(null);
  const reelRowsRef = useRef<ReelRow[]>([]);
  const lanesRef = useRef<LaneProgress[]>(emptyLanes());
  const lapRef = useRef(0);
  const continuousRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);
  const checkpointTimer = useRef<number | null>(null);
  const cellsSinceCheckpoint = useRef(0);
  const hydrated = useRef(false);
  const metricsRef = useRef<BarrageRecord[]>([]);
  const priorKeyStatsRef = useRef<KeyTypeStats[]>([]);

  useEffect(() => {
    reelRowsRef.current = reelRows;
  }, [reelRows]);
  useEffect(() => {
    lanesRef.current = lanes;
  }, [lanes]);
  useEffect(() => {
    lapRef.current = lap;
  }, [lap]);
  useEffect(() => {
    continuousRef.current = continuous;
  }, [continuous]);
  useEffect(() => {
    startedAtRef.current = startedAt;
  }, [startedAt]);

  const refreshWillOverwrite = useCallback(async () => {
    try {
      setWillOverwrite(await willOverwriteOldest());
    } catch {
      setWillOverwrite(false);
    }
  }, []);

  const refreshSavedRuns = useCallback(async () => {
    try {
      setSavedRuns(await listRuns());
    } catch {
      setSavedRuns([]);
    }
  }, []);

  const persistNow = useCallback(async (status: PersistedRun["status"], stopped?: number) => {
    const id = runIdRef.current;
    if (!id) return;
    const lapNow = Math.max(1, lapRef.current || 1);
    const cells = leanCellsForPersist(reelRowsRef.current, lapNow);
    const fresh = aggregateKeyStats(metricsRef.current);
    const keyStats = mergeKeyStats(priorKeyStatsRef.current, fresh);
    priorKeyStatsRef.current = keyStats;
    setLiveKeyStats(keyStats);
    const run: PersistedRun = {
      id,
      savedAt: Date.now(),
      startedAt: startedAtRef.current || Date.now(),
      ...(stopped ? { stoppedAt: stopped } : {}),
      status,
      continuous: continuousRef.current,
      lap: lapNow,
      lapsCompleted: lapNow,
      lanes: snapLanes(lanesRef.current),
      cells,
      keyStats,
      byteEstimate: 0,
    };
    try {
      await putRun(run);
      cellsSinceCheckpoint.current = 0;
      await refreshWillOverwrite();
      await refreshSavedRuns();
    } catch {
      /* storage full / private mode */
    }
  }, [refreshSavedRuns, refreshWillOverwrite]);

  const scheduleCheckpoint = useCallback(() => {
    cellsSinceCheckpoint.current += 1;
    const due = cellsSinceCheckpoint.current >= 25;
    if (checkpointTimer.current != null) {
      if (!due) return;
      window.clearTimeout(checkpointTimer.current);
      checkpointTimer.current = null;
      cellsSinceCheckpoint.current = 0;
      void persistNow("running");
      return;
    }
    checkpointTimer.current = window.setTimeout(() => {
      checkpointTimer.current = null;
      cellsSinceCheckpoint.current = 0;
      void persistNow("running");
    }, due ? 0 : 10_000);
  }, [persistNow]);

  const refreshNode = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const s = await fetchNodeStatus();
      setNode(s);
      if (s.error && !s.buildVersion) setStreamErr(s.error);
    } catch (e) {
      setStreamErr((e as Error).message || "server_info failed");
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let alive = true;
    void (async () => {
      await refreshNode();
      try {
        unsub = await subscribeLedgers(
          (t) => {
            if (!alive) return;
            setStreamErr("");
            setSamples((prev) => pushSample(prev, { index: t.index, txnCount: t.txnCount, closeMs: t.atMs }));
            void refreshNode();
          },
          (s) => {
            if (!alive) return;
            if (s.connected) setStreamErr("");
            else if (s.error) setStreamErr(s.error);
          },
        );
      } catch (e) {
        if (alive) setStreamErr((e as Error).message || "Ledger stream failed. Reconnecting…");
      }
    })();
    const fallback = window.setInterval(() => void refreshNode(), 15_000);
    return () => {
      alive = false;
      window.clearInterval(fallback);
      unsub?.();
      abortRef.current?.abort();
      if (checkpointTimer.current != null) window.clearTimeout(checkpointTimer.current);
    };
  }, [refreshNode]);

  // Hydrate latest lean run once.
  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    void (async () => {
      try {
        await refreshWillOverwrite();
        await refreshSavedRuns();
        const latest = await getLatestRun();
        if (!latest || !latest.cells?.length) return;
        if (latest.keyStats?.length) {
          priorKeyStatsRef.current = latest.keyStats;
          setLiveKeyStats(latest.keyStats);
        }
        const rows = fromLeanCells(latest.cells);
        reelSeq.current = rows.length;
        setReelRows(rows);
        setLap(latest.lap || 1);
        setContinuous(Boolean(latest.continuous));
        setStartedAt(latest.startedAt || null);
        setStoppedAt(latest.stoppedAt || (latest.status === "running" ? Date.now() : null));
        setActiveRunId(latest.id);
        runIdRef.current = latest.id;
        const hydratedLanes = (latest.lanes || []).map((snap) => {
          const status: LaneProgress["status"] =
            snap.status === "running" || snap.status === "waiting"
              ? "ready"
              : (snap.status as LaneProgress["status"]);
          return { keyType: snap.keyType, done: snap.done, status };
        });
        const doneLanes = hydratedLanes.filter((l) => l.status === "done").length;
        const unfinished = hydratedLanes.filter((l) => l.status !== "done" && l.status !== "setup").length;
        if (latest.lanes?.length) {
          setLanes((prev) =>
            prev.map((l) => {
              const snap = hydratedLanes.find((s) => s.keyType === l.keyType);
              if (!snap) return l;
              return { ...l, done: snap.done, status: snap.status };
            }),
          );
        }
        // Never auto-resume Fire after reload.
        setPhase("stopped");
        const when = new Date(latest.savedAt || latest.startedAt).toLocaleString();
        const interrupted =
          latest.status === "running" ||
          (latest.status === "stopped" && unfinished > 0);
        const nextLap =
          Boolean(latest.continuous) &&
          unfinished === 0 &&
          (latest.lap || 1) < CONTINUOUS_MAX_LAPS &&
          latest.status !== "done";
        if (interrupted || nextLap) {
          setResumeOffer(true);
          const lapN = latest.lap || 1;
          const laneBit = latest.lanes?.length
            ? ` Lap ${lapN} · ${doneLanes}/${latest.lanes.length} lanes finished.`
            : ` Lap ${lapN}.`;
          setRestoredNote(
            interrupted
              ? `Restored last run from ${when} (was interrupted).${laneBit}`
              : `Restored last run from ${when}. Ready for Continuous lap ${lapN + 1}.${laneBit}`,
          );
        } else {
          setResumeOffer(false);
          setRestoredNote(`Restored saved run from ${when}.`);
        }
      } catch {
        /* ignore */
      }
    })();
  }, [refreshSavedRuns, refreshWillOverwrite]);

  const appendReel = useCallback(
    (row: Omit<ReelRow, "id" | "atMs" | "lap"> & { id?: string; atMs?: number; lap?: number }) => {
      reelSeq.current += 1;
      const full: ReelRow = {
        ...row,
        id: row.id || `r${reelSeq.current}`,
        atMs: row.atMs ?? Date.now(),
        lap: row.lap ?? lapRef.current,
      };
      setReelRows((prev) => {
        const next = [...prev, full];
        reelRowsRef.current = next;
        return next;
      });
      scheduleCheckpoint();
    },
    [scheduleCheckpoint],
  );

  const clearReel = useCallback(() => {
    reelSeq.current = 0;
    setReelRows([]);
    reelRowsRef.current = [];
  }, []);

  const setLaneProgress = useCallback((keyType: BarrageKeyType, patch: Partial<LaneProgress>) => {
    setLanes((prev) => {
      const next = prev.map((l) => (l.keyType === keyType ? { ...l, ...patch, keyType } : l));
      lanesRef.current = next;
      return next;
    });
  }, []);

  const attachFireHandlers = useCallback(
    (ac: AbortController) => ({
      onLap: (n: number) => {
        setLap(n);
        lapRef.current = n;
        void persistNow("running");
      },
      onRecord: (r: BarrageRecord) => {
        metricsRef.current = [...metricsRef.current, r];
        if (metricsRef.current.length % 10 === 0) {
          setLiveKeyStats(mergeKeyStats(priorKeyStatsRef.current, aggregateKeyStats(metricsRef.current)));
        }
        if (r.kind === "tx" && !r.skipped) {
          setLanes((prev) => {
            const next = prev.map((l) => (l.keyType === r.keyType ? { ...l, done: l.done + 1 } : l));
            lanesRef.current = next;
            return next;
          });
        }
        const fields = recordToReelFields(r);
        appendReel({
          ...fields,
          lap: r.lap,
          atMs: r.doneAt || r.at || Date.now(),
          id: r.id,
        });
      },
      onProgress: (p: {
        keyType: BarrageKeyType;
        state: string;
        text?: string;
        waitEndsAtMs?: number;
        pathIndex?: number;
        pathTotal?: number;
        pathLabel?: string;
        stepId?: string;
      }) => {
        const status =
          p.state === "done"
            ? "done"
            : p.state === "failed" || p.state === "starved"
              ? "failed"
              : p.state === "aborted"
                ? "ready"
                : p.state === "waiting"
                  ? "waiting"
                  : "running";
        const waitEndsAtMs =
          "waitEndsAtMs" in p && typeof p.waitEndsAtMs === "number"
            ? p.waitEndsAtMs
            : p.state === "waiting"
              ? parseWaitEndsAtMs(p.text)
              : null;
        const pathIndex = "pathIndex" in p && typeof p.pathIndex === "number" ? p.pathIndex : null;
        const pathTotal = "pathTotal" in p && typeof p.pathTotal === "number" ? p.pathTotal : null;
        const pathLabel = "pathLabel" in p && typeof p.pathLabel === "string" ? p.pathLabel : undefined;
        setLaneProgress(p.keyType, {
          status,
          waitEndsAtMs,
          pathIndex,
          pathTotal,
          text:
            p.state === "waiting"
              ? undefined
              : laneProgressLabel({
                  stepId: "stepId" in p ? p.stepId : undefined,
                  text: p.text,
                  pathIndex: pathIndex ?? undefined,
                  pathTotal: pathTotal ?? undefined,
                  pathLabel,
                }),
        });
      },
      finishOk: async () => {
        if (!ac.signal.aborted) {
          setPhase("stopped");
          setResumeOffer(false);
          const stopped = Date.now();
          setStoppedAt(stopped);
          await persistNow("done", stopped);
        }
      },
      finishErr: async (e: unknown) => {
        if (!ac.signal.aborted) {
          setPhase("stopped");
          setResumeOffer(true);
          const stopped = Date.now();
          setStoppedAt(stopped);
          setLanes((prev) => {
            const next = prev.map((l) =>
              l.status === "running"
                ? { ...l, status: "failed" as const, text: (e as Error)?.message || "Fire failed" }
                : l,
            );
            lanesRef.current = next;
            return next;
          });
          await persistNow("stopped", stopped);
        }
      },
    }),
    [appendReel, persistNow, setLaneProgress],
  );

  const startBarrage = useCallback(
    (opts?: StartOpts) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      setAbortSignal(ac.signal);
      const cont = typeof opts?.continuous === "boolean" ? opts.continuous : continuousRef.current;
      if (typeof opts?.continuous === "boolean") setContinuous(opts.continuous);
      const id = `run-${Date.now().toString(36)}`;
      runIdRef.current = id;
      setActiveRunId(id);
      setRestoredNote(null);
      setResumeOffer(false);
      setPhase("running");
      const started = Date.now();
      setStartedAt(started);
      startedAtRef.current = started;
      setStoppedAt(null);
      setLap(1);
      lapRef.current = 1;
      cellsSinceCheckpoint.current = 0;
      metricsRef.current = [];
      priorKeyStatsRef.current = [];
      setLiveKeyStats([]);
      setLanes((prev) => {
        const next = prev.map((l) => ({
          ...l,
          status: "running" as const,
          done: 0,
          text: undefined,
          waitEndsAtMs: null,
        }));
        lanesRef.current = next;
        return next;
      });
      void persistNow("running");
      const h = attachFireHandlers(ac);

      void (async () => {
        try {
          const wallets = await listCastWallets();
          const readyKeys = ALPHA_KEY_TYPES.filter(
            (k) =>
              wallets.some((w) => w.laneId === `${k}-1` && w.name === "Alice") &&
              wallets.some((w) => w.laneId === `${k}-1` && w.name === "Bob") &&
              wallets.some((w) => w.laneId === `${k}-1` && w.name === "Carol") &&
              wallets.some((w) => w.laneId === `${k}-1` && w.name === "Issuer"),
          );
          setLanes((prev) => {
            const next = prev.map((l) =>
              readyKeys.includes(l.keyType)
                ? { ...l, status: "running" as const, done: 0, text: undefined, waitEndsAtMs: null }
                : { ...l, status: "setup" as const, done: 0, text: "needs wallets", waitEndsAtMs: null },
            );
            lanesRef.current = next;
            return next;
          });
          if (!readyKeys.length) {
            setPhase("stopped");
            const stopped = Date.now();
            setStoppedAt(stopped);
            await persistNow("stopped", stopped);
            return;
          }
          await runAllMatrixLanes({
            wallets,
            keyTypes: readyKeys,
            runId: id,
            signal: ac.signal,
            continuous: cont,
            lap: 1,
            onLap: h.onLap,
            onRecord: h.onRecord,
            onProgress: h.onProgress,
          });
          await h.finishOk();
        } catch (e) {
          await h.finishErr(e);
        }
      })();
    },
    [attachFireHandlers, persistNow],
  );

  const continueBarrage = useCallback(() => {
    if (phase === "running") return;
    const id = runIdRef.current;
    if (!id) return;

    const lapNow = Math.max(1, lapRef.current || 1);
    const unfinished = lanesRef.current
      .filter((l) => l.status !== "done" && l.status !== "setup")
      .map((l) => l.keyType);
    const allDone = unfinished.length === 0;
    const cont = continuousRef.current;
    let startLap = lapNow;
    let resumeKeyTypes: BarrageKeyType[] | undefined = unfinished;
    let keyTypesForLater: BarrageKeyType[] | undefined;

    if (allDone) {
      if (!cont || lapNow >= CONTINUOUS_MAX_LAPS) return;
      startLap = lapNow + 1;
      resumeKeyTypes = undefined;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setAbortSignal(ac.signal);
    setRestoredNote(null);
    setResumeOffer(false);
    setPhase("running");
    setStoppedAt(null);
    cellsSinceCheckpoint.current = 0;
    // Fold in-flight metrics into prior rollups so Continue does not wipe Stats.
    priorKeyStatsRef.current = mergeKeyStats(
      priorKeyStatsRef.current,
      aggregateKeyStats(metricsRef.current),
    );
    metricsRef.current = [];
    setLiveKeyStats(priorKeyStatsRef.current);
    setLap(startLap);
    lapRef.current = startLap;

    // Mid-lane resume: keep Reel rows and done counts. Only mark unfinished lanes running.
    // (Old behaviour wiped those rows and restarted each unfinished lane from step 1.)
    const resumeDoneByLane: Partial<Record<BarrageKeyType, ReturnType<typeof resumeDoneForLane>>> = {};
    if (!allDone) {
      for (const k of unfinished) {
        resumeDoneByLane[k] = resumeDoneForLane(reelRowsRef.current, k, lapNow);
      }
      setLanes((prev) => {
        const next = prev.map((l) =>
          unfinished.includes(l.keyType)
            ? { ...l, status: "running" as const, text: undefined, waitEndsAtMs: null }
            : l,
        );
        lanesRef.current = next;
        return next;
      });
    } else {
      setLanes((prev) => {
        const next = prev.map((l) =>
          l.status === "setup"
            ? l
            : { ...l, status: "running" as const, done: 0, text: undefined, waitEndsAtMs: null },
        );
        lanesRef.current = next;
        return next;
      });
    }

    void persistNow("running");
    const h = attachFireHandlers(ac);

    void (async () => {
      try {
        const wallets = await listCastWallets();
        const readyKeys = ALPHA_KEY_TYPES.filter(
          (k) =>
            wallets.some((w) => w.laneId === `${k}-1` && w.name === "Alice") &&
            wallets.some((w) => w.laneId === `${k}-1` && w.name === "Bob") &&
            wallets.some((w) => w.laneId === `${k}-1` && w.name === "Carol") &&
            wallets.some((w) => w.laneId === `${k}-1` && w.name === "Issuer"),
        );
        keyTypesForLater = readyKeys;
        const resume =
          resumeKeyTypes?.filter((k) => readyKeys.includes(k)) ||
          (allDone ? readyKeys : []);
        if (!resume.length && !readyKeys.length) {
          setPhase("stopped");
          setResumeOffer(true);
          const stopped = Date.now();
          setStoppedAt(stopped);
          await persistNow("stopped", stopped);
          return;
        }
        setLanes((prev) => {
          const next = prev.map((l) => {
            if (!readyKeys.includes(l.keyType)) {
              return { ...l, status: "setup" as const, text: "needs wallets", waitEndsAtMs: null };
            }
            if (allDone || (resumeKeyTypes && resumeKeyTypes.includes(l.keyType))) {
              return { ...l, status: "running" as const, waitEndsAtMs: null };
            }
            return l;
          });
          lanesRef.current = next;
          return next;
        });
        await runAllMatrixLanes({
          wallets,
          keyTypes: keyTypesForLater,
          resumeKeyTypes: allDone ? undefined : resume,
          resumeDoneByLane: allDone ? undefined : resumeDoneByLane,
          runId: id,
          signal: ac.signal,
          continuous: cont,
          lap: startLap,
          onLap: h.onLap,
          onRecord: h.onRecord,
          onProgress: h.onProgress,
        });
        await h.finishOk();
      } catch (e) {
        await h.finishErr(e);
      }
    })();
  }, [attachFireHandlers, persistNow, phase]);

  const resetInterruptedRun = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAbortSignal(null);
    const id = runIdRef.current;
    if (id) {
      try {
        await deleteRun(id);
      } catch {
        /* ignore */
      }
    }
    runIdRef.current = null;
    setActiveRunId(null);
    metricsRef.current = [];
    priorKeyStatsRef.current = [];
    setLiveKeyStats([]);
    clearReel();
    setLap(0);
    setPhase("idle");
    setStartedAt(null);
    setStoppedAt(null);
    setLanes(emptyLanes());
    setRestoredNote(null);
    setResumeOffer(false);
    await refreshWillOverwrite();
    await refreshSavedRuns();
  }, [clearReel, refreshSavedRuns, refreshWillOverwrite]);

  const stopBarrage = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAbortSignal(null);
    setPhase((p) => (p === "running" ? "stopped" : p));
    setResumeOffer(true);
    const stopped = Date.now();
    setStoppedAt(stopped);
    setLanes((prev) => {
      const next = prev.map((l) =>
        l.status === "running" || l.status === "waiting"
          ? { ...l, status: "ready" as const, text: l.done ? undefined : "Stopped" }
          : l,
      );
      lanesRef.current = next;
      return next;
    });
    void persistNow("stopped", stopped);
  }, [persistNow]);

  const clearRestoredNote = useCallback(() => setRestoredNote(null), []);

  const canContinue = useMemo(() => {
    if (phase === "running" || !resumeOffer || !activeRunId) return false;
    const unfinished = lanes.some((l) => l.status !== "done" && l.status !== "setup");
    if (unfinished) return true;
    return continuous && lap > 0 && lap < CONTINUOUS_MAX_LAPS;
  }, [phase, resumeOffer, activeRunId, lanes, continuous, lap]);

  const clearSavedRuns = useCallback(async () => {
    await clearRuns();
    runIdRef.current = null;
    setActiveRunId(null);
    metricsRef.current = [];
    priorKeyStatsRef.current = [];
    setLiveKeyStats([]);
    clearReel();
    setLap(0);
    setPhase("idle");
    setStartedAt(null);
    setStoppedAt(null);
    setLanes(emptyLanes());
    setRestoredNote(null);
    setResumeOffer(false);
    await refreshWillOverwrite();
    await refreshSavedRuns();
  }, [clearReel, refreshSavedRuns, refreshWillOverwrite]);

  const value = useMemo<BarrageSessionValue>(
    () => ({
      node,
      samples,
      streamErr,
      netTps: networkTps(samples),
      phase,
      startedAt,
      stoppedAt,
      lanes,
      continuous,
      setContinuous,
      lap,
      reelRows,
      appendReel,
      clearReel,
      startBarrage,
      continueBarrage,
      resetInterruptedRun,
      stopBarrage,
      setLaneProgress,
      abortSignal,
      restoredNote,
      clearRestoredNote,
      resumeOffer,
      canContinue,
      willOverwrite,
      refreshWillOverwrite,
      clearSavedRuns,
      activeRunId,
      liveKeyStats,
      savedRuns,
      refreshSavedRuns,
    }),
    [
      node,
      samples,
      streamErr,
      phase,
      startedAt,
      stoppedAt,
      lanes,
      continuous,
      lap,
      reelRows,
      appendReel,
      clearReel,
      startBarrage,
      continueBarrage,
      resetInterruptedRun,
      stopBarrage,
      setLaneProgress,
      abortSignal,
      restoredNote,
      clearRestoredNote,
      resumeOffer,
      canContinue,
      willOverwrite,
      refreshWillOverwrite,
      clearSavedRuns,
      activeRunId,
      liveKeyStats,
      savedRuns,
      refreshSavedRuns,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
