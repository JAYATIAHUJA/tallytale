import { useEffect, useRef, useState } from "react";
import { go } from "../router";
import { ArrowRightIcon, CodeIcon, ShieldIcon, TableIcon } from "./Icons";

const KEY = "tallytale-onboarded-v1";

export function shouldOnboard() {
  try { return localStorage.getItem(KEY) !== "1"; } catch { return false; }
}

export function Onboarding({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") setStep((s) => Math.min(s + 1, 2));
      if (e.key === "ArrowLeft") setStep((s) => Math.max(s - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function finish(to?: string) {
    try { localStorage.setItem(KEY, "1"); } catch { /* private mode */ }
    onClose();
    if (to) go(to);
  }

  const steps = [
    {
      kicker: "The problem",
      title: "Two safe numbers can expose one person",
      text: "A dashboard hides groups under 5. Paris (12) passes. Paris, 1 year or more (11) passes. Subtract them and one person's answer is left.",
      art: <ArtLeak />,
    },
    {
      kicker: "What Tallytale does",
      title: "Relate remembers what you already showed",
      text: "Every shown group is stored in an embedded Relate graph. Before the next number goes out, Tallytale checks whether it completes a subtraction, and blocks it if it does.",
      art: <ArtGraph />,
    },
    {
      kicker: "Start here",
      title: "Pick what you want to protect",
      text: "",
      art: null,
    },
  ];
  const s = steps[step];

  return (
    <div className="ob-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) finish(); }}>
      <div className="ob" role="dialog" aria-modal="true" aria-labelledby="ob-title" tabIndex={-1} ref={dialog}>
        <div className="ob-progress" aria-hidden="true">
          {steps.map((_, i) => <span key={i} className={i <= step ? "on" : ""} />)}
        </div>
        <div key={step} className="ob-body">
          {s.art && <div className="ob-art">{s.art}</div>}
          <p className="ob-kicker">{s.kicker} · {step + 1} of 3</p>
          <h2 id="ob-title">{s.title}</h2>
          {s.text && <p className="ob-text">{s.text}</p>}
          {step === 2 && (
            <div className="ob-paths">
              <button type="button" onClick={() => finish("/")}>
                <span className="ob-ic"><ShieldIcon size={18} /></span>
                <span><strong>A live dashboard or survey</strong><small>Watch the guard block the Marie attack</small></span>
                <ArrowRightIcon size={16} />
              </button>
              <button type="button" onClick={() => finish("/drills")}>
                <span className="ob-ic"><TableIcon size={18} /></span>
                <span><strong>A table I am about to publish</strong><small>Tick hidden cells, see what a reader recovers</small></span>
                <ArrowRightIcon size={16} />
              </button>
              <button type="button" onClick={() => finish("/import")}>
                <span className="ob-ic"><CodeIcon size={18} /></span>
                <span><strong>My own API</strong><small>Two HTTP calls before you serve a number</small></span>
                <ArrowRightIcon size={16} />
              </button>
            </div>
          )}
        </div>
        <div className="ob-foot">
          <button type="button" className="btn ghost small" onClick={() => finish()}>Skip</button>
          <div className="row gap">
            {step > 0 && <button type="button" className="btn ghost small" onClick={() => setStep(step - 1)}>Back</button>}
            {step < 2 && <button type="button" className="btn primary small" onClick={() => setStep(step + 1)}>Next <ArrowRightIcon size={14} /></button>}
          </div>
        </div>
      </div>
    </div>
  );
}

function ArtLeak() {
  return (
    <svg viewBox="0 0 320 120" className="ob-svg" aria-hidden="true">
      <text x="0" y="14" className="ob-lbl">Paris · 12</text>
      <rect x="0" y="20" width="320" height="18" rx="9" className="ob-track" />
      <rect x="0" y="20" width="320" height="18" rx="9" className="ob-bar ob-bar-a" />
      <text x="0" y="62" className="ob-lbl">Paris, 1 year or more · 11</text>
      <rect x="0" y="68" width="320" height="18" rx="9" className="ob-track" />
      <rect x="0" y="68" width="293" height="18" rx="9" className="ob-bar ob-bar-b" />
      <rect x="297" y="68" width="23" height="18" rx="9" className="ob-leak" />
      <text x="320" y="112" textAnchor="end" className="ob-eq">12 − 11 = 1 person</text>
    </svg>
  );
}

function ArtGraph() {
  const members = [0, 1, 2, 3, 4, 5];
  return (
    <svg viewBox="0 0 320 120" className="ob-svg" aria-hidden="true">
      {members.map((m) => (
        <line key={m} x1="60" y1="60" x2={170 + (m % 3) * 50} y2={m < 3 ? 22 : 98} className="ob-edge" style={{ animationDelay: `${m * 0.08}s` }} />
      ))}
      <circle cx="60" cy="60" r="22" className="ob-node-a" />
      <text x="60" y="64" textAnchor="middle" className="ob-node-t">View 1</text>
      {members.map((m) => (
        <circle key={m} cx={170 + (m % 3) * 50} cy={m < 3 ? 22 : 98} r="9" className="ob-node-m" style={{ animationDelay: `${0.3 + m * 0.06}s` }} />
      ))}
      <g className="ob-blocked">
        <rect x="236" y="47" width="84" height="26" rx="13" />
        <text x="278" y="64" textAnchor="middle">View 2 blocked</text>
      </g>
    </svg>
  );
}
