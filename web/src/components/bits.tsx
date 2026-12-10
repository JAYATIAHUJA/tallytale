import { useEffect, useRef, type ReactNode } from "react";

export function Wordmark({ size = 28 }: { size?: number }) {
  return (
    <span className="wordmark" aria-label="Tallytale">
      <svg className="wordmark-logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#FF9FCB" />
        <g fill="none" stroke="#14121A" strokeWidth="2.6" strokeLinecap="round">
          <path d="M9 8v16M14 8v16M19 8v16M24 8v16" />
          <path d="M6 21 27 11" />
        </g>
      </svg>
      <span className="wordmark-text">tallytale</span>
    </span>
  );
}
const LABEL_CLASS: Record<string, string> = {
  "Official observation": "lbl-official",
  "Calculated from official observations": "lbl-calc",
  "Simulated review": "lbl-sim",
  "Possible population": "lbl-witness",
  "Synthetic test": "lbl-synth",
  "Private import": "lbl-private",
  "Sandbox": "lbl-sandbox",
};

export function TruthLabel({ text }: { text: string }) {
  const parts = text.split(/;\s*/).flatMap((p) => {
    const m = p.match(/^(.*?)\s*\((.*)\)$/);
    return m ? [m[1], m[2]] : [p];
  });
  return (
    <span className="labels">
      {parts.filter(Boolean).map((p) => {
        const key = Object.keys(LABEL_CLASS).find((k) => p.startsWith(k) || p.includes(k));
        return <span key={p} className={`lbl ${key ? LABEL_CLASS[key] : "lbl-other"}`}>{p}</span>;
      })}
    </span>
  );
}

export function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h2>{title}</h2>
          <button className="btn ghost" onClick={onClose} aria-label="Close drawer (Escape)">Close</button>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </div>
  );
}

export function Announcer({ message }: { message: string }) {
  return <div className="sr-only" role="status" aria-live="polite">{message}</div>;
}

export function ErrorBox({ title, message, errors, action }: { title: string; message: string; errors?: { path: string; message: string }[]; action?: ReactNode }) {
  return (
    <div className="errorbox" role="alert">
      <strong>{title}</strong>
      <p>{message}</p>
      {errors && errors.length > 0 && (
        <ul className="errlist">{errors.map((e, i) => <li key={i}><code>{e.path || "/"}</code> {e.message}</li>)}</ul>
      )}
      {action}
    </div>
  );
}
