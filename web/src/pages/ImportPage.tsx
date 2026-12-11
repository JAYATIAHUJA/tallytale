import { useState } from "react";
import { api, ApiError, type ApiErrorBody, type Mode } from "../api";
import { ErrorBox } from "../components/bits";
import { OwnTable } from "../components/OwnTable";
import { Playground } from "../components/Playground";
import { DECISION_LABEL, modeText } from "../format";
import { go } from "../router";

interface FRow { id: string; left: number; right: number; mode: Mode; display: number }

type Tab = "api" | "table" | "case";
const TABS: { id: Tab; title: string; sub: string }[] = [
  { id: "api", title: "Live API", sub: "Two calls before you serve a number" },
  { id: "table", title: "One table", sub: "Check a table before you publish it" },
  { id: "case", title: "Case with history", sub: "Earlier releases, partial totals, JSON" },
];

export function ImportPage() {
  const [err, setErr] = useState<ApiErrorBody | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [tab, setTab] = useState<Tab>("api");
  const [form, setForm] = useState({ scope: "my-table", unit: "people", bins: "North, Middle, South", floor: 6, complete: true,
    modes: ["exact", "nearest5", "nearest10"] as Mode[], target: 1 });
  const [rows, setRows] = useState<FRow[]>([{ id: "TOTAL", left: 0, right: 3, mode: "exact", display: 120 }]);
  const bins = form.bins.split(",").map((b) => b.trim().replace(/\s+/g, "_")).filter(Boolean);

  async function submit(raw: string) {
    setBusy(true); setErr(null);
    try { const c = await api.createCase(raw); go(`/case/${c.id}`); }
    catch (e) { setErr(e instanceof ApiError ? e.body : { error: "NETWORK", message: String(e) }); }
    finally { setBusy(false); }
  }
  async function file(f: File | undefined) {
    if (!f) return;
    setTab("case");
    if (f.size > 1024 * 1024) { setErr({ error: "TOO_LARGE", message: `${f.name} is ${f.size} bytes; the limit is 1 MiB.` }); return; }
    submit(await f.text());
  }
  function build() {
    return {
      version: 1, title: `Imported ${form.scope}`,
      scope: { id: form.scope, snapshot: "S01", universe: "all", measure: "count", unit: form.unit.replace(/\s+/g, "_") || "count", bins },
      revision: 1, history_complete: form.complete,
      policy: { id: "custom-v1", min_values: form.floor, allowed_modes: form.modes },
      targets: [{ id: bins[form.target] || "target", left: form.target, right: form.target + 1 }],
      history: rows.map((r) => ({ ...r, scope: form.scope })),
    };
  }
  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Integrate</p>
        <h1>Use it with your own numbers</h1>
        <p className="lede">Pick how your numbers reach people. Counts only. Nothing is uploaded.</p>
      </header>
      <div className="int-tabs" role="tablist" aria-label="Ways in">
        {TABS.map((t, i) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            <span className="int-n">{i + 1}</span>
            <span><strong>{t.title}</strong><small>{t.sub}</small></span>
          </button>
        ))}
      </div>
      <section className="int-panel guard-wire" hidden={tab !== "api"}>
        <ol className="int-steps">
          <li><strong>Create a ledger</strong><span>One per survey or dashboard, with the smallest group you allow.</span></li>
          <li><strong>Check before you serve</strong><span>Send the member ids behind the number. Scores never leave your app.</span></li>
          <li><strong>Serve only if <code>allowed</code></strong><span>Otherwise show "hidden". Relate stores the history in one file.</span></li>
        </ol>
        <h2 className="pg-title">Try the API live <span className="pg-live">real requests to this server</span></h2>
        <Playground />
        <p className="small pg-tip">Try: check "Paris", then "Paris, 1 year or more". The second one is refused because it would expose e12.</p>
      </section>
      <section className="int-panel" aria-labelledby="quick-h" hidden={tab !== "table"}>
        <h2 id="quick-h" className="sr-only">Check one table</h2>
        <OwnTable compact />
      </section>
      <div className="int-panel import-grid" hidden={tab !== "case"}>
        <section aria-labelledby="imp-file">
          <h2 id="imp-file">Import a JSON case</h2>
          <div className={`dropzone ${drag ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
               onDrop={(e) => { e.preventDefault(); setDrag(false); file(e.dataTransfer.files[0]); }}>
            <p>Drop a <code>.json</code> case file here</p>
            <label className="btn">Choose a file<input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => file(e.target.files?.[0])} /></label>
          </div>
          <p className="small">Samples: <a href="/v1/samples/survey-3" download>minimal private case</a> · <a href="/v1/samples/five-bin" download>five-bin fixture</a> · <a href="/v1/samples/pacific" download>Pacific</a>. Schema: <code>schema/case.schema.json</code> in the repository.</p>
          {err && <ErrorBox title={DECISION_LABEL[err.error] || err.error} message={err.message} errors={err.errors} action={<p className="small">Fix the listed fields and import again. Nothing was saved.</p>} />}
        </section>
        <section aria-labelledby="imp-form">
          <h2 id="imp-form">Or build one with the form</h2>
          <div className="form-grid">
            <label>Table name (no spaces)<input value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} /></label>
            <label>Unit<input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></label>
            <label className="wide">Groups, in order (comma separated)<input value={form.bins} onChange={(e) => setForm({ ...form, bins: e.target.value })} /></label>
            <label>Count to protect<select value={form.target} onChange={(e) => setForm({ ...form, target: Number(e.target.value) })}>{bins.map((b, i) => <option key={i} value={i}>{b}</option>)}</select></label>
            <label>Rule: keep at least this many possible values<input type="number" min={2} max={100} value={form.floor} onChange={(e) => setForm({ ...form, floor: Number(e.target.value) })} /></label>
            <fieldset className="wide"><legend>Allowed ways to publish</legend>
              {(["exact", "nearest5", "nearest10"] as Mode[]).map((m) => <label key={m} className="check"><input type="checkbox" checked={form.modes.includes(m)} onChange={(e) => setForm({ ...form, modes: e.target.checked ? [...form.modes, m] : form.modes.filter((x) => x !== m) })} /> {modeText(m)}</label>)}
            </fieldset>
            <label className="check wide"><input type="checkbox" checked={form.complete} onChange={(e) => setForm({ ...form, complete: e.target.checked })} /> Every earlier publication from this dataset is listed below</label>
          </div>
          <h3>Already published</h3>
          <p className="small muted">Each row is a number that is already public. "From" and "Through" say which groups it adds up.</p>
          <div className="table-scroll"><table className="dtable">
            <thead><tr><th scope="col">ID</th><th scope="col">From</th><th scope="col">Through</th><th scope="col">Rule</th><th scope="col">Printed value</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i}>
                <td><input aria-label="Published row ID" className="id-input" value={r.id} onChange={(e) => setRows(rows.map((x, k) => k === i ? { ...x, id: e.target.value } : x))} /></td>
                <td><select aria-label="First bin" value={r.left} onChange={(e) => setRows(rows.map((x, k) => k === i ? { ...x, left: Number(e.target.value), right: Math.max(x.right, Number(e.target.value) + 1) } : x))}>{bins.map((b, k) => <option key={k} value={k}>{b}</option>)}</select></td>
                <td><select aria-label="Last bin" value={r.right - 1} onChange={(e) => setRows(rows.map((x, k) => k === i ? { ...x, right: Number(e.target.value) + 1 } : x))}>{bins.map((b, k) => <option key={k} value={k} disabled={k < r.left}>{b}</option>)}</select></td>
                <td><select aria-label="Publication rule" value={r.mode} onChange={(e) => setRows(rows.map((x, k) => k === i ? { ...x, mode: e.target.value as Mode } : x))}>{(["exact", "nearest5", "nearest10", "below"] as Mode[]).map((m) => <option key={m} value={m}>{modeText(m)}</option>)}</select></td>
                <td><input aria-label="Printed value" type="number" className="num-input" value={r.display} onChange={(e) => setRows(rows.map((x, k) => k === i ? { ...x, display: Number(e.target.value) } : x))} /></td>
                <td><button className="btn ghost small" onClick={() => setRows(rows.filter((_, k) => k !== i))}>Remove</button></td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="row gap">
            <button className="btn ghost small" onClick={() => setRows([...rows, { id: `R${rows.length + 1}`, left: 0, right: 1, mode: "exact", display: 0 }])}>Add a published row</button>
            <button className="btn primary" disabled={busy} onClick={() => submit(JSON.stringify(build()))}>{busy ? "Validating…" : "Create case"}</button>
          </div>
          <details><summary>JSON that will be submitted</summary><pre className="code">{JSON.stringify(build(), null, 2)}</pre></details>
        </section>
      </div>
    </div>
  );
}
