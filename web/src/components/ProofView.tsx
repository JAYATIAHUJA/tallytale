import { useEffect, useMemo, useState } from "react";
import type { Term } from "../api";
import { binSpan, n } from "../format";
import { segIndex, segments, stepCoverage } from "./segments";

interface Props {
  bins: string[]; terms: Term[]; which: "upper" | "lower"; target: { target: string; left: number; right: number }; bound: number;
  selected: string | null; onSelect: (t: Term | null) => void; animate: boolean;
}

export function displayValue(t: Term, which: "upper" | "lower") { return which === "lower" ? -t.weight : t.weight; }

function stepLabel(t: Term, which: "upper" | "lower") {
  const v = displayValue(t, which);
  if (t.kind === "nonneg") return `bin ≥ 0`;
  return `${v < 0 ? "−" : "+"} ${t.src}`;
}

export function ProofView({ bins, terms, which, target, bound, selected, onSelect, animate }: Props) {
  const nb = bins.length;
  const cuts = [target.left, target.right, ...terms.flatMap((t) => [t.from, t.to])];
  const segs = useMemo(() => segments(bins, cuts, false), [bins, cuts.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [shown, setShown] = useState(animate && !reduce ? 0 : terms.length + 1);
  const [run, setRun] = useState(0);
  const key = terms.map((t) => t.edge_id).join("|") + which + run;
  useEffect(() => {
    if (!animate || reduce) { setShown(terms.length + 1); return; }
    setShown(0);
    let i = 0;
    const id = setInterval(() => { i += 1; setShown(i); if (i > terms.length) clearInterval(id); }, 520);
    return () => clearInterval(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const covs = terms.map((t) => stepCoverage(t.from, t.to, nb, which === "lower"));
  const net = new Array(nb).fill(0);
  covs.slice(0, Math.min(shown, terms.length)).forEach((c) => c.forEach((v, i) => (net[i] += v)));
  const segNet = segs.map((s) => net[s.l]);
  const done = shown > terms.length;
  const W = 560, L = 120, R = 170, RH = 32, top = 48;
  const colW = W / segs.length;
  const x = (b: number) => L + segIndex(segs, b) * colW;
  const H = top + (terms.length + 1) * RH + 18;
  let running = 0;
  const totals = terms.map((t) => (running += displayValue(t, which)));
  return (
    <div className="proof">
      <div className="proof-toolbar">
        <span className="muted">{which === "upper" ? "Upper limit path" : "Lower limit path"} · {terms.length} step{terms.length === 1 ? "" : "s"}</span>
        <span className="spacer" />
        {!done && <button className="btn ghost small" onClick={() => setShown(terms.length + 1)}>Skip animation</button>}
        {done && animate && !reduce && <button className="btn ghost small" onClick={() => setRun((r) => r + 1)}>Replay</button>}
      </div>
      <div className="proof-scroll"><svg viewBox={`0 0 ${L + W + R} ${H}`} className="svg-fluid proof-svg" role="img" aria-label={`Arithmetic proof for ${target.target}; see the table below for a text version`}>
        {segs.map((s, i) => (
          <g key={i}>
            <rect x={L + i * colW} y={top - 8} width={colW} height={H - top} className={`col ${segNet[i] !== 0 && done ? "col-remain" : ""} ${done && segNet[i] === 0 ? "col-cancel" : ""}`} />
            <text x={L + i * colW + colW / 2} y={16} textAnchor="middle" className="seg-label"><title>{s.full}</title>
              {s.label.length > colW / 6.4 ? s.label.slice(0, Math.max(3, Math.floor(colW / 6.4) - 1)) + "…" : s.label}</text>
          </g>
        ))}
        {terms.map((t, k) => {
          const y = top + k * RH;
          const v = displayValue(t, which);
          const [l, r] = t.from < t.to ? [t.from, t.to] : [t.to, t.from];
          const neg = (t.from < t.to ? 1 : -1) * (which === "lower" ? -1 : 1) < 0;
          const vis = k < shown;
          return (
            <g key={t.edge_id} className={`step ${vis ? "in" : ""} ${selected === t.edge_id ? "sel" : ""}`} onClick={() => onSelect(selected === t.edge_id ? null : t)}
               role="button" tabIndex={vis ? 0 : -1} aria-label={`${stepLabel(t, which)} ${n(Math.abs(v))}`}
               onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(t); } }}>
              <text x={L - 10} y={y + 20} textAnchor="end" className={`step-label ${t.kind === "nonneg" ? "nn" : neg ? "neg" : "pos"}`}>{stepLabel(t, which)}</text>
              <rect x={x(l) + 2} y={y + 6} width={Math.max(6, x(r) - x(l) - 4)} height={RH - 12} rx={3}
                    className={`pbar ${t.kind === "nonneg" ? "pbar-nn" : neg ? "pbar-neg" : "pbar-pos"} ${t.staged ? "pbar-staged" : ""}`} />
              <text x={L + W + 10} y={y + 15} className="step-val">{t.kind === "nonneg" ? "0" : `${v < 0 ? "−" : "+"}${n(Math.abs(v))}`}</text>
              <text x={L + W + 10} y={y + 27} className="step-run">= {n(totals[k])}</text>
            </g>
          );
        })}
        <g className={`net ${done ? "in" : ""}`}>
          <text x={L - 10} y={top + terms.length * RH + 22} textAnchor="end" className="step-label">net</text>
          {segs.map((s, i) => (
            <text key={i} x={L + i * colW + colW / 2} y={top + terms.length * RH + 22} textAnchor="middle" className={segNet[i] ? "net-remain" : "net-cancel"}>
              {segNet[i] === 0 ? "cancels" : segNet[i] > 0 ? `+${s.label.length > 18 ? "target" : s.label}` : "−"}
            </text>
          ))}
          <text x={L + W + 10} y={top + terms.length * RH + 22} className="step-total">{which === "upper" ? "≤ " : "≥ "}{n(bound)}</text>
        </g>
      </svg></div>
      <div className="table-scroll"><table className="proof-table">
        <caption className="sr-only">Text version of the proof steps</caption>
        <thead><tr><th scope="col">Step</th><th scope="col">Source</th><th scope="col">Direction</th><th scope="col">Covers</th><th scope="col" className="num">Value</th><th scope="col" className="num">Running total</th></tr></thead>
        <tbody>
          {terms.map((t, k) => {
            const v = displayValue(t, which);
            const back = t.from > t.to;
            return (
              <tr key={t.edge_id} className={selected === t.edge_id ? "sel" : ""} onClick={() => onSelect(t)}>
                <td>{k + 1}</td>
                <td>{t.kind === "nonneg" ? "nonnegativity" : <button className="linkish" onClick={(e) => { e.stopPropagation(); onSelect(t); }}>{t.src}</button>}</td>
                <td>{t.kind === "nonneg" ? "drop a bin (≥ 0)" : back ? "backward (subtract)" : "forward (add)"}</td>
                <td>{binSpan(bins, Math.min(t.from, t.to), Math.max(t.from, t.to))}</td>
                <td className="num">{t.kind === "nonneg" ? "0" : `${v < 0 ? "−" : "+"}${n(Math.abs(v))}`}</td>
                <td className="num">{n(totals[k])}</td>
              </tr>
            );
          })}
          <tr className="total"><td colSpan={4}>{which === "upper" ? "Upper limit" : "Lower limit"} for {target.target}</td><td className="num" colSpan={2}>{n(bound)}</td></tr>
        </tbody>
      </table></div>
    </div>
  );
}

export function TermExplain({ t, which, bins }: { t: Term; which: "upper" | "lower"; bins: string[] }) {
  const v = displayValue(t, which);
  return (
    <div className="term-explain" aria-live="polite">
      {t.kind === "nonneg" ? (
        <p><strong>Nonnegativity.</strong> Counts cannot be negative, so the reader may drop bin {bins[t.to]?.replace(/_/g, " ")} at no cost. This step is why a range can stop at zero.</p>
      ) : (
        <>
          <p><strong>{t.src}</strong> reports {binSpan(bins, t.row_left ?? 0, t.row_right ?? 0)} as {t.fact_text}.
            {" "}It enters as <strong>{v < 0 ? "−" : "+"}{n(Math.abs(v))}</strong>{" "}
            ({which === "upper" ? (t.kind === "upper" ? "its upper limit" : "minus its lower limit") : (t.kind === "upper" ? "minus its upper limit" : "its lower limit")}).</p>
          {v < 0 ? (
            <p className="muted">Why backward: the path walks this report from its right edge to its left edge. A reader who knows a big block and a smaller block inside it can subtract the smaller one, so the term carries a minus sign.</p>
          ) : <p className="muted">Forward: the path walks this report left to right, adding what it covers.</p>}
          <dl className="kv">
            <dt>Source label</dt><dd>{t.label || "—"}</dd>
            <dt>Where it comes from</dt><dd>{t.locator || "—"}</dd>
            <dt>Graph edge</dt><dd><code>{t.edge_id}</code> boundary {t.from} → {t.to}, weight {n(t.weight)}</dd>
            <dt>Recorded</dt><dd>{t.staged ? "No: proposed in this draft" : `Yes, revision ${t.revision}`}</dd>
          </dl>
        </>
      )}
    </div>
  );
}
