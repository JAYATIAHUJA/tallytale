import { useEffect, useState } from "react";
import { api, ApiError, type CaseState, type Receipt } from "../api";
import { ProofView } from "../components/ProofView";
import { Announcer, ErrorBox, TruthLabel } from "../components/bits";
import { Equation } from "../components/Plain";
import { OwnTable } from "../components/OwnTable";
import { n, newRequestId } from "../format";
import { go, type Route } from "../router";

interface PrBench {
  solver: { decision: string; lower: number; upper: number | null };
  official: { value: number; cell: string; row_label: string; sheet: string };
  match: boolean;
  controls: Record<string, { decision: string; proposed?: { text: string }; baseline?: { text: string } }>;
}

const SCENES = [
  { k: "1", title: "Two official totals", text: "Infer Puerto Rico from two published totals, then compare with its own row, which the solver is not given." },
  { k: "2", title: "Two reviewers", text: "A preview that was correct goes stale when another reviewer records a release.", template: "pacific", guide: "2" },
  { k: "3", title: "Same printed answer, different information", text: "With reviewer 2's release B recorded, nearest 5 and nearest 10 print the same figure for C but leave 5 versus 10 possibilities.", template: "pacific", guide: "3", tab: "compare" },
  { k: "4", title: "Another domain", text: "The same solver on five centuries of NASA eclipse counts, with a second protected target.", template: "nasa", guide: "4" },
];

export function Challenge({ route }: { route: Route }) {
  const [cs, setCs] = useState<CaseState | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [bench, setBench] = useState<PrBench | null>(null);
  const [includeRow, setIncludeRow] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const scene = route.query.get("scene") || "1";

  useEffect(() => {
    if (route.query.get("to") === "check") setTimeout(() => document.getElementById("check")?.scrollIntoView(), 50);
  }, [route.query]);

  useEffect(() => {
    api.library().then(async (lib) => {
      const id = lib.templates.find((t) => t.name === "census-pr")?.live_case;
      if (id) setCs(await api.getCase(id));
    }).catch((e) => setErr(String(e.message || e)));
  }, []);

  async function runProof() {
    if (!cs) return;
    setBusy("proof"); setErr(null); setBench(null); setIncludeRow(false);
    try {
      const c = await api.getCase(cs.id);
      const r = await api.preview(c.id, c.revision, c.drafts.default);
      setReceipt(r); setAnnounce(`Puerto Rico inferred: ${n(r.result.targets[0].proposed.lower)}`);
    } catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); }
    finally { setBusy(""); }
  }
  async function reveal() {
    setBusy("reveal");
    try { const b = await api.runBench<PrBench>("census-pr"); setBench(b); setAnnounce(b.match ? "Official row matches the inferred value" : "Official row does not match"); }
    catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); }
    finally { setBusy(""); }
  }
  async function openScene(s: typeof SCENES[number]) {
    if (!s.template) { go("/drills?scene=1"); return; }
    setBusy("scene" + s.k);
    try {
      let id: string;
      if (s.k === "3") id = await sceneThreeCase();
      else {
        const lib = await api.library();
        const live = lib.templates.find((t) => t.name === s.template)?.live_case || null;
        const c = live ? await api.getCase(live) : null;
        id = c && c.revision === 1 && s.k !== "2" ? c.id : (await api.fresh(s.template)).id;
      }
      go(`/case/${id}?guide=${s.guide}${s.tab ? "&tab=" + s.tab : ""}`);
    } catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); setBusy(""); }
  }
  // Scene 3 starts where scene 2 ends: reviewer 2's release B is on the ledger. Reuse such a case or record B on a fresh copy.
  async function sceneThreeCase(): Promise<string> {
    const lib = await api.library();
    for (const c of [...lib.cases].reverse()) {
      if (c.template !== "pacific" || c.revision !== 2) continue;
      const full = await api.getCase(c.id);
      if (full.ledger.some((r) => r.id === "B") && !full.ledger.some((r) => r.id === "C")) return c.id;
    }
    const c = await api.fresh("pacific");
    const r = await api.preview(c.id, c.revision, c.drafts.second_reviewer);
    await api.approve(c.id, { base_revision: r.base_revision, digest: r.fingerprint, engine_version: r.engine, request_id: newRequestId(), draft: c.drafts.second_reviewer });
    return c.id;
  }
  async function resetDemo() {
    setBusy("reset");
    try {
      for (const t of ["census-pr", "pacific", "nasa", "survey", "five-bin"]) await api.fresh(t);
      const lib = await api.library();
      const id = lib.templates.find((t) => t.name === "census-pr")?.live_case;
      if (id) setCs(await api.getCase(id));
      setReceipt(null); setBench(null); setAnnounce("Fresh demo cases created from the immutable datasets. Earlier work is kept under Cases.");
    } catch (e) { setErr(String((e as Error).message)); }
    finally { setBusy(""); }
  }

  const t = receipt?.result.targets[0];
  const t51 = cs?.ledger[0];
  const t52 = cs?.drafts.default?.[0];
  if (scene !== "1") {
    const s = SCENES.find((x) => x.k === scene)!;
    return (
      <div className="page challenge">
        <header className="hero-band">
          <p className="kicker">Guided demo · scene {s.k} of 4</p>
          <h1>{s.title}</h1>
          <p className="lede">{s.text}</p>
          <div className="row gap wrap"><button className="btn primary" onClick={() => openScene(s)} disabled={!!busy}>{busy ? "Preparing a fresh case…" : `Start scene ${s.k}`}</button>
            <button className="btn ghost" onClick={() => go("/drills")}>Back to scene 1</button></div>
        </header>
        {err && <ErrorBox title="Could not start" message={err} />}
      </div>
    );
  }
  return (
    <div className="page challenge">
      <Announcer message={announce} />
      <header className="hero-band">
        <p className="kicker">When numbers reveal more than they should</p>
        <h1>Hiding a small number doesn't hide it.</h1>
        <p className="lede">If the total is published, anyone can subtract. Tallytale checks a table before it goes out, against everything already published, and shows exactly what a reader could work out, with a proof you can check by hand.</p>
        <p className="guard-callout"><strong>Building a dashboard or survey tool?</strong> "Only show groups of 5 or more" can still expose one person through two allowed views. <a href="#/guard">See the survey guard</a></p>
        <div className="hero-example" aria-label="Example: total 82 minus Grade 3 (41) minus Grade 5 (38) equals the hidden Grade 4 count, 3">
          <span className="hx"><b>82</b><small>Total</small></span><span className="hx-op">−</span>
          <span className="hx"><b>41</b><small>Grade 3</small></span><span className="hx-op">−</span>
          <span className="hx"><b>38</b><small>Grade 5</small></span><span className="hx-op">=</span>
          <span className="hx hx-hidden"><b>3</b><small>Grade 4 (hidden)</small></span>
        </div>
        <div className="row gap wrap hero-actions">
          <a className="btn primary" href="#check" onClick={(e) => { e.preventDefault(); document.getElementById("check")?.scrollIntoView({ behavior: "smooth" }); }}>Check your own table</a>
          <a className="btn ghost" href="#census" onClick={(e) => { e.preventDefault(); document.getElementById("census")?.scrollIntoView({ behavior: "smooth" }); }}>See it on real Census data</a>
        </div>
      </header>
      <section className="check-own" id="check" aria-labelledby="check-h">
        <div>
          <h2 id="check-h">Check your own table</h2>
          <p className="small">Type the counts you plan to publish and tick the ones you would hide (for example, anything under 10). Tallytale checks every hidden count against everything that stays visible, tells you which ones a reader could still work out, and suggests what else to hide. Works for one row of groups or a two-way table (for example area × age). Only counts, never individual records. Nothing leaves this computer.</p>
        </div>
        <OwnTable />
      </section>
      <h2 className="section-title" id="census">Real data: two official totals, one known answer</h2>
      <div className="three">
        <section aria-labelledby="k1">
          <h2 id="k1">What a reader knows</h2>
          <p>The U.S. Census Bureau's 2020 Table 2 publishes a total for the 50 states and DC, and a total that also includes Puerto Rico.</p>
          <dl className="facts">
            <div><dt>50 states + DC <span className="muted small">cell B56</span></dt><dd>{t51 ? n(t51.display) : "…"}</dd></div>
            <div><dt>Including Puerto Rico <span className="muted small">cell B58</span></dt><dd>{t52 ? n(t52.exact_value) : "…"}</dd></div>
          </dl>
          <TruthLabel text="Official observation" />
        </section>
        <section aria-labelledby="k2">
          <h2 id="k2">What the solver is not given</h2>
          <p>Puerto Rico's own row (cell B57). It sits in the same public spreadsheet, so this is a drill with a known answer, not a discovery. The solver gets only B56 and B58; a separate checker opens B57 after solving.</p>
          <p className="muted small">Not a privacy incident: the Census Bureau publishes this value and does not endorse this app. To test numbers nobody prepared, use "Check your own table" above.</p>
          <TruthLabel text="Simulated review" />
        </section>
        <section aria-labelledby="k3">
          <h2 id="k3">How to test it</h2>
          <p>Run the proof. The answer comes from rows stored in a Relate graph file and a signed shortest-path calculation. Then reveal the official row and compare.</p>
          <div className="row gap wrap">
            <button className="btn primary" onClick={runProof} disabled={!cs || !!busy}>{busy === "proof" ? "Querying the graph…" : "Run the proof"}</button>
            <button className="btn ghost" onClick={() => go("/import")}>Advanced import</button>
          </div>
        </section>
      </div>
      {err && <ErrorBox title="Something went wrong" message={err} action={<button className="btn ghost small" onClick={() => location.reload()}>Reload</button>} />}
      {t && cs && (
        <section className="challenge-result" aria-live="polite">
          <div className="result-row">
            <div>
              <div className="result-label">Puerto Rico, inferred from the two totals</div>
              <div className="result-big">{t.proposed.state === "exact" ? n(t.proposed.lower) : `${n(t.proposed.lower)}–${n(t.proposed.upper)}`}</div>
              <div className="small">With the first total alone: <strong>{t.baseline.upper === null ? "no upper limit from these reports" : t.baseline.text}</strong>. With both: <strong>{t.proposed.text}</strong>.</div>
            </div>
            <div className="reveal">
              {!bench ? <button className="btn" onClick={reveal} disabled={!!busy}>{busy === "reveal" ? "Opening the source…" : "Reveal the official row"}</button> : (
                <div className={bench.match ? "match ok" : "match bad"}>
                  <div className="small">Official cell {bench.official.cell} · {bench.official.row_label}</div>
                  <div className="result-mid">{n(bench.official.value)}</div>
                  <div><strong>{bench.match ? "Equal to the inferred value" : "Does not match"}</strong></div>
                  <TruthLabel text="Official observation" />
                </div>
              )}
            </div>
          </div>
          {t.upper_terms && t.proposed.upper !== null && <Equation terms={t.upper_terms} bound={t.proposed.upper} exact={t.proposed.state === "exact"} />}
          {t.upper_terms && <ProofView bins={cs.scope.bins} terms={t.upper_terms} which="upper" target={t} bound={t.proposed.upper as number} selected={null} onSelect={() => {}} animate />}
          {bench && (
            <div className="controls">
              <label className="check"><input type="checkbox" checked={includeRow} onChange={(e) => setIncludeRow(e.target.checked)} /> Include the original row in what the reader knows</label>
              {includeRow ? (
                <p><strong className="hold-text">Already known.</strong> On a fresh baseline that already contains Puerto Rico's row, the finding is <code>{bench.controls.with_original_row.decision}</code>: the source document itself discloses it. The model's knowledge differs from the document only because we held the row out.</p>
              ) : (
                <p className="small">Controls, computed live in an isolated graph: first total alone → <code>{bench.controls.baseline_only.decision}</code> ({bench.controls.baseline_only.proposed?.text}); second total alone → {bench.controls.without_first_total.proposed?.text}. Removing either aggregate prevents exact recovery.</p>
              )}
            </div>
          )}
        </section>
      )}
      <section className="scenes" aria-labelledby="scenes-h">
        <h2 id="scenes-h">Guided demo</h2>
        <ol className="scene-list">
          {SCENES.map((s) => (
            <li key={s.k}>
              <div><strong>{s.k}. {s.title}</strong><div className="small muted">{s.text}</div></div>
              {s.template ? <button className="btn ghost small" onClick={() => openScene(s)} disabled={!!busy}>{busy === "scene" + s.k ? "Preparing…" : "Open"}</button> : <span className="small muted">You are here</span>}
            </li>
          ))}
        </ol>
        <div className="row gap wrap">
          <button className="btn ghost small" onClick={() => go("/cases")}>Free exploration: all cases</button>
          <button className="btn ghost small" onClick={resetDemo} disabled={!!busy}>{busy === "reset" ? "Creating fresh cases…" : "Reset demo (new cases, keeps your work)"}</button>
        </div>
      </section>
    </div>
  );
}
