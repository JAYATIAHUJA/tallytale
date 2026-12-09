import { useEffect, useRef, useState } from "react";
import { api, type DraftRow, type PublicRow, type Target, type TargetResult } from "../api";
import { n, pretty } from "../format";
import { TruthLabel } from "./bits";

interface Props {
  caseId: string; baseRevision: number; draft: DraftRow[]; bins: string[]; t: TargetResult; remove?: string[]; addFacts?: PublicRow[]; unit: string; targets?: Target[];
}

export function Witnesses({ caseId, baseRevision, draft, bins, t, remove, addFacts, unit, targets }: Props) {
  const ws = t.witnesses;
  const lo = t.proposed.lower;
  const hi = t.proposed.upper ?? lo + Math.max(1000, lo);
  const [value, setValue] = useState<number>(lo);
  const [chosen, setChosen] = useState<{ population: number[] | null; verified?: boolean; feasible: boolean; detail?: string; checks?: { ok: boolean }[]; value: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => { setValue(lo); setChosen(null); }, [lo, hi, t.target]);
  async function recompute(v: number) {
    const my = ++seq.current;
    setBusy(true); setErr(null);
    try {
      const r = await api.witness(caseId, { base_revision: baseRevision, draft, target: t.target, value: v, remove, add_facts: addFacts, targets });
      if (my === seq.current) setChosen(r);
    } catch (e) { if (my === seq.current) setErr((e as Error).message); }
    finally { if (my === seq.current) setBusy(false); }
  }
  const timer = useRef<number | undefined>();
  function change(v: number) {
    if (!Number.isFinite(v)) return;
    const c = Math.max(0, Math.round(v));
    setValue(c);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => recompute(c), 250);
  }
  const cols: { title: string; pop: number[] | null; note: string }[] = ws.map((w, i) => ({
    title: ws.length === 1 ? `${t.target} = ${n(w.value)}` : i === 0 ? `Lowest: ${t.target} = ${n(w.value)}` : `${ws.length === 2 && t.proposed.upper === null ? "Next" : "Highest"}: ${t.target} = ${n(w.value)}`,
    pop: w.population, note: w.verified ? `verified: ${w.checks_run} checks` : `NOT verified: ${w.failed_checks.map((c) => c.check).join(", ")}`,
  }));
  if (chosen?.population) cols.push({ title: `Your value: ${n(chosen.value)}`, pop: chosen.population, note: chosen.verified ? `verified: ${chosen.checks?.length} checks` : "NOT verified" });
  const changed = (i: number) => cols.length > 1 && cols.some((c) => c.pop && cols[0].pop && c.pop[i] !== cols[0].pop[i]);
  const showAll = bins.length <= 16;
  const rows = showAll ? bins.map((_, i) => i) : bins.map((_, i) => i).filter((i) => changed(i) || (i >= t.left && i < t.right));
  return (
    <section className="witnesses" aria-label="Possible populations">
      <div className="section-head">
        <h3>Possible populations</h3>
        <TruthLabel text="Possible population" />
      </div>
      <p className="muted small">Each column is a full set of {unit} counts constructed by the solver and then rechecked by independent code against every public fact. None is an official observation.</p>
      <div className="table-scroll">
        <table className="wtable">
          <thead><tr><th scope="col">Bin</th>{cols.map((c, i) => <th key={i} scope="col" className="num">{c.title}<div className="small muted">{c.note}</div></th>)}</tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i} className={`${changed(i) ? "changed" : ""} ${i >= t.left && i < t.right ? "is-target" : ""}`}>
                <th scope="row">{pretty(bins[i])}{i >= t.left && i < t.right ? " (protected)" : ""}</th>
                {cols.map((c, k) => <td key={k} className="num">{c.pop ? n(c.pop[i]) : "—"}</td>)}
              </tr>
            ))}
            {!showAll && <tr><td colSpan={cols.length + 1} className="muted small">{bins.length - rows.length} unchanged bins hidden.</td></tr>}
            <tr className="total"><th scope="row">Total</th>{cols.map((c, k) => <td key={k} className="num">{c.pop ? n(c.pop.reduce((a, b) => a + b, 0)) : "—"}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <div className="witness-control">
        <label htmlFor={`wv-${t.target}`}>Pick a value for {t.target} and rebuild a population</label>
        <div className="row gap">
          <button className="btn ghost small" aria-label="Decrease by one" onClick={() => change(value - 1)}>−1</button>
          <input id={`wv-${t.target}`} type="number" inputMode="numeric" value={value} min={0} onChange={(e) => change(Number(e.target.value))} className="num-input" />
          <button className="btn ghost small" aria-label="Increase by one" onClick={() => change(value + 1)}>+1</button>
          {t.proposed.upper !== null && t.proposed.count !== null && t.proposed.count <= 100000 && (
            <input type="range" aria-label={`${t.target} value slider`} min={lo} max={hi} value={Math.min(Math.max(value, lo), hi)} onChange={(e) => change(Number(e.target.value))} className="slider" />
          )}
          {busy && <span className="muted small">checking…</span>}
        </div>
        {chosen && !chosen.feasible && <p className="hold-text">{chosen.detail}</p>}
        {err && <p className="hold-text">{err}</p>}
        <p className="muted small">Values outside {n(lo)}–{t.proposed.upper === null ? "∞" : n(t.proposed.upper)} are rejected by the solver, not by this control.</p>
      </div>
    </section>
  );
}
