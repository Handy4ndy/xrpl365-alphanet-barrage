import { useEffect, type CSSProperties } from "react";

export type ToastKind = "progress" | "ok" | "warn" | "error";

export type ToastState = {
  text: string;
  kind: ToastKind;
} | null;

const kindClass: Record<ToastKind, string> = {
  progress: "",
  ok: "mb-toast-ok",
  warn: "mb-toast-warn",
  error: "mb-toast-error",
};

/** Auto-hide after these ms. Progress stays until replaced. */
const DISMISS_MS: Partial<Record<ToastKind, number>> = {
  ok: 4500,
  warn: 6000,
  error: 8000,
};

type Props = {
  toast: ToastState;
  busy?: boolean;
  onDismiss?: () => void;
};

/** Fixed bottom-right progress / status toast (XRPL 365 tokens). */
export function Toast({ toast, busy, onDismiss }: Props) {
  useEffect(() => {
    if (!toast || !onDismiss) return;
    const ms = DISMISS_MS[toast.kind];
    if (!ms) return;
    const id = window.setTimeout(() => onDismiss(), ms);
    return () => window.clearTimeout(id);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const canClose = toast.kind !== "progress" || !busy;

  return (
    <div className={`mb-toast ${kindClass[toast.kind]}`} role="status" aria-live="polite" data-testid="xb-toast" style={wrap}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        {busy || toast.kind === "progress" ? <span className="mb-toast-spin" aria-hidden /> : null}
        <div style={{ minWidth: 0, flex: 1 }}>
          <p className="mb-label" style={{ margin: 0, fontSize: 10 }}>
            {toast.kind === "error" ? "Error" : toast.kind === "ok" ? "Done" : toast.kind === "warn" ? "Notice" : "Progress"}
          </p>
          <p style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.45, color: "var(--mb-fg)", whiteSpace: "pre-wrap" }}>{toast.text}</p>
        </div>
        {canClose && onDismiss ? (
          <button
            type="button"
            className="mb-toast-close"
            aria-label="Dismiss"
            onClick={onDismiss}
            style={closeBtn}
          >
            ×
          </button>
        ) : null}
      </div>
    </div>
  );
}

const wrap: CSSProperties = {
  position: "fixed",
  right: 16,
  bottom: 16,
  zIndex: 80,
  width: "min(360px, calc(100vw - 32px))",
};

const closeBtn: CSSProperties = {
  flexShrink: 0,
  margin: "-4px -4px 0 0",
  border: "none",
  background: "transparent",
  color: "var(--mb-muted-fg)",
  fontSize: 18,
  lineHeight: 1,
  cursor: "pointer",
  padding: "2px 6px",
};
