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
        <p className="eyebrow">Sources</p>
        <h1>Where every number comes from</h1>
        <p className="lede">Two public datasets, pinned offline with verified checksums, and the exact rules the review engine applies. Nothing here is fetched at runtime.</p>
      </header>
      <section>
        <h2>Truth labels</h2>
        <ul className="legend">
          <li><TruthLabel text="Official observation" /> a value printed directly in the source.</li>
          <li><TruthLabel text="Calculated from official observations" /> an aggregate this app computed from official rows.</li>
          <li><TruthLabel text="Simulated review" /> the approval order, demo policy, held-out target and comparisons.</li>
          <li><TruthLabel text="Possible population" /> a constructed mathematical witness, never an official observation.</li>
          <li><TruthLabel text="Synthetic test" /> an invented acceptance fixture.</li>
        </ul>
      </section>
      {err && <ErrorBox title="Snapshot could not be verified" message={err} />}
      {s && (
        <>
          <section>
            <h2>Pinned offline snapshot</h2>
            <p>Snapshot <code>{s.manifest.snapshot_version}</code>, parser <code>{s.manifest.parser_version}</code>. Local checksum verification: {Object.entries(s.hash_ok).map(([f, ok]) => <span key={f} className={ok ? "ok-text" : "hold-text"}> {f} {ok ? "verified" : "FAILED"};</span>)}</p>
            <p>Cross-check against the extract supplied with the project brief: Census rows {s.cross_check.census_rows_match ? "match" : "DIFFER"}, NASA counts {s.cross_check.nasa_match ? "match" : "DIFFER"}, sum of 51 areas equals the published total: {s.cross_check.sum_check_50_dc ? "yes" : "no"}.</p>
            <p className="small muted">Normal launches never contact the internet. Fresh remote verification is an explicit opt-in: <code>python tasks.py refresh</code> downloads both sources into a new folder and reports drift. It never overwrites this snapshot.</p>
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
          <section>
            <h2>U.S. Census Bureau, 2020 Table 2 (resident population, April 1, 2020)</h2>
            <TruthLabel text="Official observation" />
            <details className="manifest srcdata">
              <summary>Full table: 50 states, DC, Puerto Rico and the totals (54 rows)</summary>
              <div className="table-scroll tall">
                <table className="srctable"><thead><tr><th scope="col">Cell</th><th scope="col">Row label</th><th scope="col" className="num">Resident population</th></tr></thead>
                  <tbody>{s.census.map((r) => <tr key={r.cell} className={r.kind !== "area" ? "total" : ""}><td><code>{r.cell}</code></td><td>{r.row_label}</td><td className="num">{n(r.population)}</td></tr>)}</tbody></table>
              </div>
            </details>
            <p className="small muted">Key rows: B56 total for 50 states + DC = {n(331449281)}; B57 Puerto Rico = {n(3285874)}; B58 total including Puerto Rico = {n(334735155)}.</p>
          </section>
          <section>
            <h2>NASA Five Millennium Catalog of Solar Eclipses</h2>
            <TruthLabel text="Official observation" />
            <p className="small"><strong>{s.nasa_acknowledgment}</strong></p>
            <table className="srctable"><thead><tr><th scope="col">Century</th><th scope="col" className="num">All eclipses</th><th scope="col">Page</th></tr></thead>
              <tbody>{s.nasa.map((r) => <tr key={r.period}><td>{r.period}</td><td className="num">{r.all_eclipses}</td><td><a href={r.url} target="_blank" rel="noreferrer">{r.url.replace("https://", "")}</a></td></tr>)}</tbody></table>
          </section>
        </>
      )}
      <details className="manifest srcdata">
        <summary>The maths behind the checks (model, rounding, a worked example)</summary>
        <section>
          <h2>The model in one paragraph</h2>
        <p>Bins are consecutive and ordered. P[i] is the count before bin i, so a report over bins [i, j) says L ≤ P[j] − P[i] ≤ U. Each report becomes two directed graph relationships: i → j with weight U and j → i with weight −L. Every bin also gets k+1 → k with weight 0, because counts cannot be negative. An edge u → v of weight w means P[v] ≤ P[u] + w. The tightest bounds on a target [a, b) are the shortest signed path weights: upper = dist(a, b) and lower = −dist(b, a), computed with Bellman–Ford from rows returned by Relate. If no path exists from a to b, there is no upper limit from these reports. Every integer between the two limits is attainable, and the app proves it by building and independently checking possible populations at the endpoints.</p>
        <h2>Rounding rules</h2>
        <p>Nearest five or ten rounds half upward with integer arithmetic: display = s · ⌊(2x + s) / (2s)⌋. A reader infers x ∈ [max(0, display − ⌊s/2⌋), display + ⌊(s−1)/2⌋]. "Fewer than t" gives [0, t − 1].</p>
        <h2>How to check this by hand</h2>
        <p>Pacific States: A = California + Oregon + Washington = {n(51480760)}. B = Oregon + Washington = {n(11942537)}. C = California + Oregon = {n(43775479)}. Then B − A + C = {n(11942537)} − {n(51480760)} + {n(43775479)} = <strong>{n(4237256)}</strong>, Oregon's official count. If C is printed as {n(43775480)} at nearest five, C lies in {n(43775478)}–{n(43775482)}, so Oregon lies in {n(4237255)}–{n(4237259)}: five values. At nearest ten C lies in {n(43775475)}–{n(43775484)} and Oregon in {n(4237252)}–{n(4237261)}: ten values.</p>
        </section>
      </details>
      <section>
        <h2>Decision rules (in priority order)</h2>
        <ol><li>Already exposed: the baseline already fixed the value.</li><li>Exact: this batch newly fixes a single value.</li><li>Baseline narrow: fewer values than the floor before the batch.</li><li>Narrow: fewer values than the floor after the batch.</li><li>Unbounded: no upper limit; held conservatively in this demo.</li><li>Eligible under this demo rule: every target clears every check.</li></ol>
        <h2>Limits of the claim</h2>
        <ul>
          <li>This is a model-based review aid over known aggregates. A determined count does not by itself identify a person.</li>
          <li>A wider interval cannot certify safety, anonymity, legal compliance or differential privacy. Ten possible values around four million may still be highly revealing; the floor of six is a teaching rule.</li>
          <li>Choosing a precision, refusing, or visibly editing a release can itself reveal information. In a real series, conditional format changes transmit information.</li>
          <li>"Complete history" in the official exercises means complete within an explicitly defined observation set, not everything a real reader knows.</li>
          <li>Linked-table disclosure control and query auditing are established fields. Tallytale does not claim to have invented them.</li>
          <li>The Census Bureau and NASA publish these values and do not endorse this app. No real person's suppressed information is sought.</li>
        </ul>
        <p className="small">Further reading: UK Analysis Function guidance on statistical disclosure control for administrative data; NHS England SDE output checking; Statistics Norway's SuppressLinkedTables; Kenthapadi et al., survey of query auditing techniques. Links are in the repository README.</p>
        <p className="small muted">Bins named in examples: {["California", "Oregon", "Washington"].map(pretty).join(", ")}.</p>
      </section>
    </div>
  );
}
