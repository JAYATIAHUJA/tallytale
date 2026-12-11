import { useEffect, useState } from "react";
import { LockIcon, ShieldAlertIcon, ShieldIcon } from "./Icons";

const PEOPLE = Array.from({ length: 12 }, (_, idx) => ({
  id: idx,
  marie: idx === 11,
  col: idx % 6,
  row: Math.floor(idx / 6),
}));

export function SurveyLeakDiagram({ minGroup = 5, onTryAttack }: { minGroup?: number; onTryAttack?: () => void }) {
  const [beat, setBeat] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (paused || reduce) return;
    const t = window.setInterval(() => setBeat((n) => (n + 1) % 3), 3200);
    return () => window.clearInterval(t);
  }, [paused]);

  const pick = (n: number) => { setPaused(true); setBeat(n); };

  const stages = [
    {
      label: "1. View 1 shown",
      badge: "ALLOWED · 12 ≥ " + minGroup,
      badgeTone: "ok",
      title: "Paris (12 people) passes the rule",
      text: `A plain "at least ${minGroup}" threshold allows the average for all 12 people in Paris.`,
    },
    {
      label: "2. Subtraction leaks Marie",
      badge: "EXACT LEAK · 12 − 11 = 1",
      badgeTone: "bad",
      title: "View 2 (11 people) peels away everyone else",
      text: `"Paris, 1+ year" also passes ≥ ${minGroup}. Subtracting the two allowed totals isolates Marie's private answer.`,
    },
    {
      label: "3. Relate guard blocks it",
      badge: "BLOCKED · 0 EXPOSED",
      badgeTone: "guard",
      title: "Tallytale remembers View 1 in Relate",
      text: "The graph already holds who was in View 1. View 2 is refused before any number leaves your API.",
    },
  ];

  const s = stages[beat];

  return (
    <section className="visual-hero" aria-label="How differencing exposes one person">
      <div className="vh-left">
        <div className="vh-tabs" role="tablist" aria-label="Attack walkthrough">
          {stages.map((st, idx) => (
            <button key={st.label} type="button" role="tab" aria-selected={beat === idx} className={`vh-tab ${beat === idx ? "on" : ""}`} onClick={() => pick(idx)}>
              {st.label}
            </button>
          ))}
        </div>
        <span className={`vh-badge vh-badge-${s.badgeTone}`}>
          {s.badgeTone === "bad" ? <ShieldAlertIcon size={14} /> : s.badgeTone === "guard" ? <ShieldIcon size={14} /> : <LockIcon size={14} />}
          {s.badge}
        </span>
        <h2 className="vh-title">{s.title}</h2>
        <p className="vh-text">{s.text}</p>
        {onTryAttack && (
          <div className="vh-cta">
            <button type="button" className="btn primary pink" onClick={onTryAttack}>
              Run this attack live below
            </button>
          </div>
        )}
      </div>

      <div className="vh-canvas" aria-hidden="true">
        <svg viewBox="0 0 420 220" className="vh-svg">
          {/* Background group container: Paris (12) */}
          <rect x="12" y="14" width="396" height="192" rx="18" className="vh-box" />
          <text x="28" y="38" className="vh-label">PARIS OFFICE · 12 EMPLOYEES</text>
          <text x="392" y="38" textAnchor="end" className="vh-sub">
            {beat === 0 ? "View 1: 12 people" : beat === 1 ? "View 1 (12) − View 2 (11)" : "Relate Graph Ledger"}
          </text>

          {/* Subtraction bracket for 11 people on beat 1 & 2 */}
          <rect
            x="24"
            y="52"
            width="284"
            height="108"
            rx="14"
            className={`vh-slice ${beat === 1 ? "slice-peel" : beat === 2 ? "slice-blocked" : ""}`}
          />
          <text x="36" y="176" className="vh-caption">
            {beat === 0 ? "All 12 included in View 1" : beat === 1 ? "View 2: 1+ year (11) subtracted" : "View 2 blocked by Relate"}
          </text>

          {/* Highlight box around Marie */}
          <rect
            x="318"
            y="52"
            width="76"
            height="108"
            rx="14"
            className={`vh-marie-box ${beat === 1 ? "exposed" : beat === 2 ? "protected" : ""}`}
          />

          {/* 12 People Dots */}
          {PEOPLE.map((p) => {
            const lx = p.marie ? 356 : 48 + p.col * 47;
            const ly = p.marie ? 98 : 82 + p.row * 50;
            const dimmed = !p.marie && beat === 1;
            const shielded = p.marie && beat === 2;
            const exposed = p.marie && beat === 1;
            return (
              <g key={p.id} className={`vh-person ${dimmed ? "is-dim" : ""} ${exposed ? "is-exposed" : ""} ${shielded ? "is-shielded" : ""}`} transform={`translate(${lx}, ${ly})`}>
                {exposed && <circle r="22" className="vh-pulse" />}
                <circle r={p.marie ? 14 : 11} className={`vh-dot ${p.marie ? "dot-marie" : "dot-other"}`} />
                {/* Simple person silhouette inside circle */}
                <circle cy="-3" r="3" fill="#fff" opacity={dimmed ? 0.45 : 0.95} />
                <path d="M-5 6 C-5 2, 5 2, 5 6" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" opacity={dimmed ? 0.45 : 0.95} />
              </g>
            );
          })}

          {/* Marie label */}
          <text x="356" y="136" textAnchor="middle" className={`vh-marie-name ${beat === 1 ? "bad" : beat === 2 ? "ok" : ""}`}>
            Marie
          </text>
          <text x="356" y="150" textAnchor="middle" className="vh-marie-tag">
            {beat === 0 ? "< 1 yr" : beat === 1 ? "EXPOSED" : "PROTECTED"}
          </text>

          {/* Bottom equation strip inside SVG */}
          <text x="392" y="192" textAnchor="end" className={`vh-eq ${beat === 1 ? "bad" : beat === 2 ? "ok" : ""}`}>
            {beat === 0 ? "12 ≥ 5 → Allowed" : beat === 1 ? "12 − 11 = 1 (Marie's exact score)" : "Blocked · (:Answer)-[:INCLUDES]->(:Member)"}
          </text>
        </svg>
      </div>
    </section>
  );
}

export function TableLeakDiagram() {
  const [safeMode, setSafeMode] = useState(false);

  return (
    <div className="table-vis">
      <div className="tv-head">
        <span className="tv-kicker">Interactive preview</span>
        <div className="tv-toggle" role="group" aria-label="Suppression mode">
          <button type="button" className={!safeMode ? "on bad" : ""} onClick={() => setSafeMode(false)}>Hide Grade 4 only</button>
          <button type="button" className={safeMode ? "on ok" : ""} onClick={() => setSafeMode(true)}>Also hide Grade 5</button>
        </div>
      </div>

      <svg viewBox="0 0 380 185" className="tv-svg" aria-label="Visual showing how a total of 82 minus Grade 3 (41) and Grade 5 (38) reveals hidden Grade 4 (3)">
        {/* Stacked proportional bar for Total = 82 */}
        <text x="10" y="18" className="tv-lbl">PUBLISHED TOTAL = 82</text>
        <text x="370" y="18" textAnchor="end" className={`tv-status ${safeMode ? "ok" : "bad"}`}>
          {safeMode ? "SAFE · 42 POSSIBLE VALUES" : "EXPOSED · EXACT VALUE = 3"}
        </text>

        {/* Bar track */}
        <rect x="10" y="28" width="360" height="34" rx="10" className="tv-track" />
        {/* Grade 3 = 41/82 = 50% -> 180px */}
        <rect x="10" y="28" width="180" height="34" rx="10" className="tv-seg tv-seg-g3" />
        <text x="100" y="50" textAnchor="middle" className="tv-seg-txt">Grade 3 · 41</text>

        {/* Grade 5 = 38/82 = 46.3% -> 166px */}
        <rect x="192" y="28" width="164" height="34" rx="8" className={`tv-seg ${safeMode ? "tv-seg-hidden-safe" : "tv-seg-g5"}`} />
        <text x="274" y="50" textAnchor="middle" className={`tv-seg-txt ${safeMode ? "dark" : ""}`}>
          {safeMode ? "Grade 5 · Hidden" : "Grade 5 · 38"}
        </text>

        {/* Grade 4 = 3/82 -> 14px */}
        <rect x="358" y="28" width="12" height="34" rx="4" className={`tv-seg ${safeMode ? "tv-seg-hidden-safe" : "tv-seg-leak"}`} />

        {/* Subtraction arrows & mini table cards */}
        <g transform="translate(10, 82)">
          <rect width="80" height="58" rx="12" className="tv-card" />
          <text x="40" y="24" textAnchor="middle" className="tv-num">82</text>
          <text x="40" y="44" textAnchor="middle" className="tv-sub">Total</text>

          <text x="93" y="34" textAnchor="middle" className="tv-op">−</text>

          <rect x="106" width="76" height="58" rx="12" className="tv-card" />
          <text x="144" y="24" textAnchor="middle" className="tv-num">41</text>
          <text x="144" y="44" textAnchor="middle" className="tv-sub">Grade 3</text>

          <text x="195" y="34" textAnchor="middle" className="tv-op">−</text>

          <rect x="208" width="76" height="58" rx="12" className={`tv-card ${safeMode ? "tv-card-safe" : ""}`} />
          <text x="246" y="24" textAnchor="middle" className={`tv-num ${safeMode ? "ok" : ""}`}>{safeMode ? "?" : "38"}</text>
          <text x="246" y="44" textAnchor="middle" className="tv-sub">{safeMode ? "Hidden" : "Grade 5"}</text>

          <text x="295" y="34" textAnchor="middle" className="tv-op">=</text>

          <rect x="306" width="54" height="58" rx="12" className={`tv-card ${safeMode ? "tv-card-safe" : "tv-card-bad"}`} />
          <text x="333" y="24" textAnchor="middle" className={`tv-num ${safeMode ? "ok" : "bad"}`}>{safeMode ? "0–41" : "3"}</text>
          <text x="333" y="44" textAnchor="middle" className="tv-sub">Grade 4</text>
        </g>

        <text x="10" y="168" className="tv-foot">
          {safeMode
            ? "Grade 4 could be anything from 0 to 41. Safe."
            : "Hidden, yet 82 − 41 − 38 still reveals it."}
        </text>
      </svg>
    </div>
  );
}
