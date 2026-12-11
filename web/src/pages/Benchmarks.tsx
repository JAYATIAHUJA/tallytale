import { useEffect, useState } from "react";
import { api, ApiError, type WindowResult, type WindowsRun } from "../api";
import { ErrorBox, TruthLabel } from "../components/bits";
import { n, pretty } from "../format";

interface Nasa { runs: Record<string, { decision: string; targets: { target: string; proposed: { text: string }; upper_path: number[]; witnesses: number[][] }[] }>; match_target: boolean; match_second_target: boolean; acknowledgment: string; official: Record<string, number> }
interface Pac { runs: Record<string, { decision: string; proposed: { text: string; count: number | null } }>; official_oregon: number; match: boolean }

export function Benchmarks() {
  const [win, setWin] = useState<WindowsRun | null>(null);
  const [cached, setCached] = useState(false);
  const [sel, setSel] = useState<WindowResult | null>(null);
  const [nasa, setNasa] = useState<Nasa | null>(null);
  const [pac, setPac] = useState<Pac | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.benchmarks().then((b) => { if (b.windows_cached) { setWin(b.windows_cached); setCached(true); } }).catch(() => {}); }, []);
  async function run(name: string) {
    setBusy(name); setErr(null);
    try {
      if (name === "windows") { setWin(await api.runBench<WindowsRun>("windows")); setCached(false); setSel(null); }
      if (name === "nasa") setNasa(await api.runBench<Nasa>("nasa"));
      if (name === "pacific") setPac(await api.runBench<Pac>("pacific"));
    } catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); }
    finally { setBusy(""); }
  }
  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Benchmarks &amp; limits</p>
        <h1>What the check catches</h1>
        <p className="lede">Runs on real public numbers compared against the official row. 48 of 48 is a pipeline test: the graph, solver, and checker agree. It is not 48 discovered breaches, and a pass is not a privacy guarantee.</p>
      </header>
      {err && <ErrorBox title="Check failed to run" message={err} />}
      <section className="bench-block">
        <div className="section-head"><h2>48 sliding windows across the 50 states</h2><TruthLabel text="Calculated from official observations" /></div>
        <p className="small">For each run of three alphabetical states (DC and Puerto Rico removed), the solver sees totals A = all three, B = last two, C = first two, and must derive the middle state. Algebraic regression test by construction; not a statistical accuracy study or evidence of 48 real breaches.</p>
        <div className="row gap wrap">
          <button className="btn primary" onClick={() => run("windows")} disabled={!!busy}>{busy === "windows" ? "Running 48 graph checks…" : win ? "Rerun all 48" : "Run all 48"}</button>
          {win && <span className={win.failed ? "hold-text" : "ok-text"}><strong>{win.passed}/{win.count} passed</strong>, {win.failed} failed, {n(win.total_ms)} ms total</span>}
        </div>
        {win && cached && <p className="small amber-text">Showing the cached result from {win.run_at} (engine {win.engine}, input digest {win.input_digest.slice(0, 12)}…). Press Rerun to execute it again.</p>}
        {win && !cached && <p className="small muted">Executed just now at {win.run_at} with engine {win.engine}.</p>}
        {win && (
          <div className="win-grid" role="list" aria-label="Window results">
            {win.results.map((r) => (
              <button key={r.index} role="listitem" className={`win ${r.pass ? "pass" : "fail"} ${sel?.index === r.index ? "sel" : ""}`} onClick={() => setSel(r)} aria-label={`Window ${r.index + 1}: ${r.states.map(pretty).join(", ")}; ${r.pass ? "pass" : "fail"}`}>
                <span className="win-mid">{pretty(r.states[1]).slice(0, 12)}</span><span className="win-ms">{r.ms.toFixed(1)} ms</span>
              </button>
            ))}
          </div>
        )}
        {sel && (
          <div className="win-detail" aria-live="polite">
            <h3>Window {sel.index + 1}: {sel.states.map(pretty).join(" · ")}</h3>
            <dl className="kv">
              <dt>Solver saw</dt><dd>A = {n(sel.aggregates.A)}, B = {n(sel.aggregates.B)}, C = {n(sel.aggregates.C)}</dd>
              <dt>Derived middle (B − A + C)</dt><dd>{sel.derived === null ? `${n(sel.lower)}–${n(sel.upper)}` : n(sel.derived)} · {sel.decision}</dd>
              <dt>Official {pretty(sel.states[1])}</dt><dd>{n(sel.official)} (Table 2 cell {sel.official_cell}) <TruthLabel text="Official observation" /></dd>
              <dt>Result</dt><dd className={sel.pass ? "ok-text" : "hold-text"}>{sel.pass ? "match" : `mismatch${sel.error ? ": " + sel.error : ""}`}</dd>
              <dt>Time</dt><dd>{sel.ms} ms</dd>
            </dl>
          </div>
        )}
      </section>
      <section className="bench-block">
        <div className="section-head"><h2>Pacific States</h2><TruthLabel text="Calculated from official observations; Simulated review" /></div>
        <button className="btn" onClick={() => run("pacific")} disabled={!!busy}>{busy === "pacific" ? "Running…" : "Run"}</button>
        {pac && (
          <table className="ctable mt"><thead><tr><th scope="col">Releases known</th><th scope="col">Oregon range</th><th scope="col" className="num">Possible values</th><th scope="col">Decision</th></tr></thead>
            <tbody>{Object.entries(pac.runs).map(([k, v]) => <tr key={k}><th scope="row">{k.replace(/_/g, " + ").replace("C5", "C (nearest 5)").replace("C10", "C (nearest 10)")}</th><td>{v.proposed.text}</td><td className="num">{n(v.proposed.count)}</td><td>{v.decision}</td></tr>)}
              <tr className="total"><td colSpan={4}>Official Oregon (cell B42): {n(pac.official_oregon)} · {pac.match ? "exact recovery matches" : "MISMATCH"}</td></tr></tbody></table>
        )}
      </section>
      <section className="bench-block">
        <div className="section-head"><h2>Five centuries of solar eclipses</h2><TruthLabel text="Official observation" /></div>
        <p className="small">Counts of catalogued solar eclipses, not population data. Eclipse Predictions by Fred Espenak (NASA's GSFC)</p>
        <button className="btn" onClick={() => run("nasa")} disabled={!!busy}>{busy === "nasa" ? "Running…" : "Run"}</button>
        {nasa && (
          <table className="ctable mt"><thead><tr><th scope="col">Scenario</th><th scope="col">Targets</th><th scope="col">Decision</th></tr></thead>
            <tbody>{Object.entries(nasa.runs).map(([k, v]) => <tr key={k}><th scope="row">{k.replace(/_/g, " ")}</th><td>{v.targets.map((t) => <div key={t.target}>{pretty(t.target)}: {t.proposed.text}{t.upper_path.length > 4 ? ` · path ${t.upper_path.join("→")}` : ""}</div>)}</td><td>{v.decision}</td></tr>)}
              <tr className="total"><td colSpan={3}>Official 1701–1800: {nasa.official["1701-1800"]} ({nasa.match_target ? "matches" : "MISMATCH"}); 1601–1700: {nasa.official["1601-1700"]} ({nasa.match_second_target ? "matches" : "MISMATCH"})</td></tr></tbody></table>
        )}
      </section>
    </div>
  );
}
