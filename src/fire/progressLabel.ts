/**
 * User-facing lane progress text. Never surface Lab step ids (adv-v-1, beginner-*).
 */
import { coreAreaLabel, sanitizeAreaCopy } from "./areas";
import { stepById } from "./steps";

export type PathProgress = {
  /** 1-based index within the current area / rail. */
  pathIndex?: number;
  pathTotal?: number;
  pathLabel?: string;
};

/** Map a Fire progress event to a short label for the Barrage lane cards. */
export function laneProgressLabel(opts: {
  stepId?: string;
  text?: string;
  pathIndex?: number;
  pathTotal?: number;
  pathLabel?: string;
}): string | undefined {
  const counter =
    opts.pathIndex != null && opts.pathTotal != null && opts.pathTotal > 0
      ? `${opts.pathIndex}/${opts.pathTotal}`
      : undefined;

  // Prefer feature area + step counter. Drop tt names (EscrowFinish, Payment, …).
  const area =
    (opts.pathLabel && sanitizeAreaCopy(opts.pathLabel)) ||
    (() => {
      const id = opts.stepId?.trim();
      if (!id || !looksLikeStepId(id)) return "";
      const step = stepById(id);
      return step ? coreAreaLabel(step.block) : /^ax\d+$/i.test(id) ? "Alpha rails" : "";
    })();

  const raw = opts.text?.trim();
  if (raw && isWaitProgressText(raw)) return undefined;

  if (area) {
    return counter ? `${area} · ${counter}` : area;
  }

  if (raw) {
    const cleaned = sanitizeAreaCopy(raw);
    // Phase labels only (Tidy, Rebank, PQKeySet first) — strip trailing " · TtName".
    if (cleaned && !looksLikeStepId(cleaned)) {
      const noTt = cleaned.replace(/\s*·\s*[A-Za-z][A-Za-z0-9]*$/u, "").trim();
      // Alpha "Card: label" → keep card side only when we lack pathLabel.
      const cardOnly = noTt.includes(":") ? noTt.split(":")[0]!.trim() : noTt;
      return counter ? `${cardOnly} · ${counter}` : cardOnly;
    }
  }

  const id = opts.stepId?.trim();
  if (!id) return counter;
  const cleaned = sanitizeAreaCopy(id);
  return cleaned ? (counter ? `${cleaned} · ${counter}` : cleaned) : counter;
}

export function isWaitProgressText(s: string): boolean {
  return /time gate|waiting for the ledger|waitUntilMs:|__wait:/i.test(s);
}

/** Parse remaining seconds or `__wait:END_MS` into an absolute end time. */
export function parseWaitEndsAtMs(text?: string): number | null {
  if (!text) return null;
  const abs = text.match(/__wait:(\d+)/);
  if (abs) return Number(abs[1]);
  const sec = text.match(/(\d+)\s*s\b/i);
  if (sec) return Date.now() + Number(sec[1]) * 1000;
  return null;
}

/** Compact countdown for lane cards: `2:31` or `45s`. */
export function formatWaitCountdown(endsAtMs: number, nowMs = Date.now()): string {
  const left = Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));
  if (left < 60) return `${left}s`;
  const m = Math.floor(left / 60);
  const s = left % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function looksLikeStepId(s: string): boolean {
  return /^(adv|beginner|xp|esc|iou|nft|obs|fund)-[\w-]+$/i.test(s) || /^ax\d+$/i.test(s);
}
