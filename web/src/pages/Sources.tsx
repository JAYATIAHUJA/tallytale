import { useEffect, useState } from "react";
import { api, type SourcesInfo } from "../api";
import { ErrorBox, TruthLabel } from "../components/bits";
import { n, pretty } from "../format";

export function Sources() {
  const [s, setS] = useState<SourcesInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.sources().then(setS).catch((e) => setErr(String(e.message || e))); }, []);
  return (
    <div className="page sources">
      <header className="page-head">
        <p className="eyebrow">Sources &amp; rules</p>
        <h1>Where every number comes from</h1>
        <p className="lede">The database is Relate (one embedded graph file per case). The tables below are pinned offline public datasets with verified checksums used to test the engine — nothing is fetched at runtime.</p>
      </header>
      {err && <ErrorBox title="Snapshot could not be verified" message={err} />}
      <div className="sources-grid">
        <section className="card">
          <h2>Truth labels</h2>
          <ul className="legend">
            <li><TruthLabel text="Official observation" /> a value printed directly in the source.</li>
            <li><TruthLabel text="Calculated from official observations" /> an aggregate this app computed from official rows.</li>
            <li><TruthLabel text="Simulated review" /> the approval order, demo policy, held-out target and comparisons.</li>
            <li><TruthLabel text="Possible population" /> a constructed mathematical witness, never an official observation.</li>
            <li><TruthLabel text="Synthetic test" /> an invented acceptance fixture.</li>
          </ul>
        </section>
        {s && (
          <section className="card">
            <h2>Pinned offline snapshot</h2>
            <p className="small">Snapshot <code>{s.manifest.snapshot_version}</code>, parser <code>{s.manifest.parser_version}</code>. Local checksums: {Object.entries(s.hash_ok).map(([f, ok]) => <span key={f} className={ok ? "ok-text" : "hold-text"}> {f} {ok ? "verified" : "FAILED"};</span>)}</p>
            <p className="small">Cross-check against the project extract: Census rows {s.cross_check.census_rows_match ? "match" : "DIFFER"}, NASA counts {s.cross_check.nasa_match ? "match" : "DIFFER"}, sum of 51 areas equals published total: {s.cross_check.sum_check_50_dc ? "yes" : "no"}.</p>
            <p className="small muted">Normal launches never contact the internet. Fresh verification is opt-in: <code>python tasks.py refresh</code>.</p>
            {s.manifest.sources.map((m, i) => (
              <details key={i} className="manifest">
                <summary>{String(m.publisher)}: {String(m.dataset)}</summary>
                <dl className="kv">
                  {Object.entries(m).filter(([k]) => typeof m[k] !== "object").map(([k, v]) => (
                    <div key={k} className="kvrow"><dt>{k.replace(/_/g, " ")}</dt><dd>{String(v).startsWith("http") ? <a href={String(v)} target="_blank" rel="noreferrer">{String(v)}</a> : String(v)}</dd></div>
                  ))}
                </dl>
              </details>
            ))}
          </section>
        )}
      </div>

      {s && (
        <div className="sources-grid mt">
          <section className="card">
            <div className="section-head">
              <h2>U.S. Census Bureau, 2020 Table 2</h2>
              <TruthLabel text="Official observation" />
            </div>
            <p className="small muted">Resident population, April 1, 2020. Key rows: B56 (50 states + DC) = {n(331449281)}; B57 (Puerto Rico) = {n(3285874)}; B58 (including Puerto Rico) = {n(334735155)}.</p>
            <details className="manifest srcdata">
              <summary>Full table: 50 states, DC, Puerto Rico and totals (54 rows)</summary>
              <div className="table-scroll tall">
                <table className="srctable"><thead><tr><th scope="col">Cell</th><th scope="col">Row label</th><th scope="col" className="num">Resident population</th></tr></thead>
                  <tbody>{s.census.map((r) => <tr key={r.cell} className={r.kind !== "area" ? "total" : ""}><td><code>{r.cell}</code></td><td>{r.row_label}</td><td className="num">{n(r.population)}</td></tr>)}</tbody></table>
              </div>
            </details>
          </section>
          <section className="card">
            <div className="section-head">
              <h2>NASA Solar Eclipse Catalog</h2>
              <TruthLabel text="Official observation" />
            </div>
            <p className="small muted"><strong>{s.nasa_acknowledgment}</strong></p>
            <div className="table-scroll">
              <table className="srctable"><thead><tr><th scope="col">Century</th><th scope="col" className="num">All eclipses</th><th scope="col">Page</th></tr></thead>
                <tbody>{s.nasa.map((r) => <tr key={r.period}><td>{r.period}</td><td className="num">{r.all_eclipses}</td><td><a href={r.url} target="_blank" rel="noreferrer">{r.url.replace("https://", "")}</a></td></tr>)}</tbody></table>
            </div>
          </section>
        </div>
      )}

      <div className="sources-grid mt">
        <section className="card">
          <h2>Decision rules (in priority order)</h2>
          <ol className="small"><li>Already exposed: the baseline already fixed the value.</li><li>Exact: this batch newly fixes a single value.</li><li>Baseline narrow: fewer values than the floor before the batch.</li><li>Narrow: fewer values than the floor after the batch.</li><li>Unbounded: no upper limit; held conservatively in this demo.</li><li>Eligible under this demo rule: every target clears every check.</li></ol>
          <details className="manifest srcdata">
            <summary>The maths behind the checks (model, rounding, worked example)</summary>
            <div className="small" style={{ padding: "10px 14px" }}>
              <h3>The model in one paragraph</h3>
              <p>Bins are consecutive and ordered. P[i] is the count before bin i, so a report over bins [i, j) says L ≤ P[j] − P[i] ≤ U. Each report becomes two directed graph relationships: i → j with weight U and j → i with weight −L. Every bin also gets k+1 → k with weight 0, because counts cannot be negative. The tightest bounds on a target [a, b) are the shortest signed path weights: upper = dist(a, b) and lower = −dist(b, a), computed with Bellman–Ford from rows returned by Relate.</p>
              <h3>Rounding rules</h3>
              <p>Nearest five or ten rounds half upward with integer arithmetic: display = s · ⌊(2x + s) / (2s)⌋. A reader infers x ∈ [max(0, display − ⌊s/2⌋), display + ⌊(s−1)/2⌋]. "Fewer than t" gives [0, t − 1].</p>
              <h3>How to check this by hand</h3>
              <p>Pacific States: A = {n(51480760)}, B = {n(11942537)}, C = {n(43775479)}. B − A + C = <strong>{n(4237256)}</strong>, Oregon's official count. At nearest five, Oregon lies in {n(4237255)}–{n(4237259)} (5 values). At nearest ten, Oregon lies in {n(4237252)}–{n(4237261)} (10 values).</p>
            </div>
          </details>
        </section>
        <section className="card">
          <h2>Limits of the claim</h2>
          <ul className="small">
            <li>Model-based review aid over known aggregates. A determined count does not by itself identify a person.</li>
            <li>A wider interval cannot certify safety, anonymity, legal compliance or differential privacy. The floor of six is a teaching rule.</li>
            <li>Choosing a precision, refusing, or visibly editing a release can itself reveal information.</li>
            <li>"Complete history" means complete within the declared observation set, not everything a real reader knows.</li>
            <li>The Census Bureau and NASA publish these values and do not endorse this app.</li>
          </ul>
          <p className="small muted">Bins named in examples: {["California", "Oregon", "Washington"].map(pretty).join(", ")}.</p>
        </section>
      </div>
    </div>
  );
}
