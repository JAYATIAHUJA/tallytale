import { useState } from "react";
import { api, ApiError } from "../api";
import { ErrorBox } from "./bits";
import { go } from "../router";

interface Cell { name: string; count: string; hide: boolean }

const EXAMPLE: Cell[] = [
  { name: "Grade 3", count: "41", hide: false },
  { name: "Grade 4", count: "3", hide: true },
  { name: "Grade 5", count: "38", hide: false },
];

function safeId(raw: string, used: Set<string>, fallback: string): string {
  let id = raw.trim().replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  if (!/^[A-Za-z]/.test(id)) id = `${fallback}_${id}`.replace(/_+$/, "");
  id = id.slice(0, 40);
  let out = id, k = 2;
  while (used.has(out.toLowerCase())) out = `${id}_${k++}`;
  used.add(out.toLowerCase());
  return out;
}

// Builds a case from a plain table: the visible cells (and optionally the total) are the draft
// to publish, and every hidden cell becomes a protected target that is checked automatically.
export function buildTableCase(title: string, cells: Cell[], withTotal: boolean, floor: number) {
  const used = new Set<string>(["total"]);
  const bins = cells.map((c, i) => safeId(c.name || `Group ${i + 1}`, used, "G"));
  const scope = "my-table";
  const counts = cells.map((c) => Number(c.count));
  const draft = cells.flatMap((c, i) => c.hide ? [] : [{ id: bins[i], scope, left: i, right: i + 1, mode: "exact", exact_value: counts[i] }]);
  if (withTotal) draft.push({ id: "TOTAL", scope, left: 0, right: cells.length, mode: "exact", exact_value: counts.reduce((a, b) => a + b, 0) });
  return {
    version: 1, title: title.trim() || "My table",
    scope: { id: scope, snapshot: "S01", universe: "all", measure: "count", unit: "people", bins },
    revision: 1, history_complete: true,
    policy: { id: "my-rule", min_values: floor, allowed_modes: ["exact", "nearest5", "nearest10"] },
    targets: cells.flatMap((_, i) => cells[i].hide ? [{ id: bins[i], left: i, right: i + 1 }] : []),
    history: [],
    draft,
  };
}

export function TableCheck({ compact = false }: { compact?: boolean }) {
  const [title, setTitle] = useState("Students needing support, by grade");
  const [cells, setCells] = useState<Cell[]>(EXAMPLE);
  const [withTotal, setWithTotal] = useState(true);
  const [under, setUnder] = useState(10);
  const [floor, setFloor] = useState(6);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tip, setTip] = useState<string | null>(null);
  const set = (i: number, c: Partial<Cell>) => setCells(cells.map((x, k) => (k === i ? { ...x, ...c } : x)));
  const hidden = cells.filter((c) => c.hide).length;
  const total = cells.reduce((a, c) => a + (Number(c.count) || 0), 0);

  // With one published total, each hidden count can be anything from 0 to the sum of the hidden
  // counts, so the fix is to hide more small counts until that sum leaves enough possible values.
  function suggestMore() {
    setErr(null);
    if (!withTotal) return setTip("The total is not published, so the hidden counts have no upper limit from this table. Nothing more to hide.");
    if (cells.some((c) => !Number.isInteger(Number(c.count)) || Number(c.count) < 0)) return setErr("Every count must be a whole number of zero or more.");
    const next = cells.map((c) => ({ ...c }));
    const sum = () => next.reduce((a, c) => a + (c.hide ? Number(c.count) : 0), 0);
    const count = () => next.filter((c) => c.hide).length;
    if (!count()) return setTip("Tick at least one count to hide first.");
    const added: string[] = [];
    const order = next.map((_, i) => i).filter((i) => !next[i].hide).sort((a, b) => Number(next[a].count) - Number(next[b].count));
    for (const i of order) {
      if (count() >= 2 && sum() + 1 >= floor) break;
      next[i].hide = true;
      added.push(`${next[i].name} (${next[i].count})`);
    }
    const ok = count() >= 2 && sum() + 1 >= floor && count() < next.length;
    if (!added.length) return setTip(`Nothing more to hide: each hidden count already has ${sum() + 1} possible values (0 to ${sum()}).`);
    if (!ok) return setTip("Even hiding every count would not meet the rule while the total is published. Consider not publishing the total.");
    setCells(next);
    setTip(`Also hide ${added.join(", ")}. Then each hidden count could be anything from 0 to ${sum()}: ${sum() + 1} possible values, so a reader cannot work any of them out.`);
  }

  async function check() {
    setErr(null);
    if (cells.length < 2) return setErr("Add at least two groups.");
    if (cells.some((c) => c.count.trim() === "" || !Number.isInteger(Number(c.count)) || Number(c.count) < 0)) return setErr("Every count must be a whole number of zero or more.");
    if (!hidden) return setErr("Tick at least one count to hide. Those are the numbers Tallytale checks.");
    if (hidden > 16) return setErr("Up to 16 hidden counts per check.");
    if (hidden === cells.length && !withTotal) return setErr("Nothing would be published. Show at least one count or the total.");
    setBusy(true);
    try {
      const c = await api.createCase(JSON.stringify(buildTableCase(title, cells, withTotal, floor)));
      go(`/case/${c.id}?check=1`);
    } catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); setBusy(false); }
  }

  return (
    <div className={`tablecheck ${compact ? "compact" : ""}`}>
      <label className="tc-title">Table name<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <div className="table-scroll">
        <table className="dtable tc-table">
          <thead><tr><th scope="col">Group</th><th scope="col">Count</th><th scope="col">Hide this count?</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
          <tbody>
            {cells.map((c, i) => (
              <tr key={i} className={c.hide ? "is-hidden" : ""}>
                <td><input aria-label={`Group ${i + 1} name`} value={c.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
                <td><input aria-label={`Group ${i + 1} count`} type="number" min={0} className="num-input" value={c.count} onChange={(e) => set(i, { count: e.target.value })} /></td>
                <td><label className="check"><input type="checkbox" checked={c.hide} onChange={(e) => set(i, { hide: e.target.checked })} aria-label={`Hide group ${i + 1} count`} /> {c.hide ? <span className="hold-text">hidden</span> : "shown"}</label></td>
                <td>{cells.length > 2 && <button className="btn ghost small" onClick={() => setCells(cells.filter((_, k) => k !== i))} aria-label={`Remove group ${i + 1}`}>Remove</button>}</td>
              </tr>
            ))}
            <tr className="tc-total">
              <td><label className="check"><input type="checkbox" checked={withTotal} onChange={(e) => setWithTotal(e.target.checked)} /> <strong>Total</strong> is published</label></td>
              <td className="num">{withTotal ? total.toLocaleString("en-US") : "not shown"}</td>
              <td colSpan={2} className="small muted">Added up from the counts above</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="row gap wrap tc-tools">
        <button className="btn ghost small" onClick={() => setCells([...cells, { name: `Group ${cells.length + 1}`, count: "0", hide: false }])}>Add a group</button>
        <span className="small">Hide every count under <input aria-label="Hide counts under" type="number" min={1} className="num-input tiny" value={under} onChange={(e) => setUnder(Number(e.target.value))} /></span>
        <button className="btn ghost small" onClick={() => setCells(cells.map((c) => ({ ...c, hide: Number(c.count) < under })))}>Apply</button>
        <button className="btn ghost small" onClick={suggestMore}>Suggest what else to hide</button>
      </div>
      {tip && <p className="small tc-tip" role="status">{tip}</p>}
      <details className="small tc-rule">
        <summary>Rule used: a hidden count must keep at least {floor} possible values</summary>
        <label>Minimum possible values <input type="number" min={2} max={100} className="num-input tiny" value={floor} onChange={(e) => setFloor(Number(e.target.value))} /></label>
        <p className="muted">This is a demo rule, not a privacy guarantee. It assumes these are the only numbers ever published from this data; earlier releases can be added later in the case.</p>
      </details>
      <button className="btn primary" onClick={check} disabled={busy}>{busy ? "Checking…" : "Check what a reader could work out"}</button>
      {err && <ErrorBox title="Can't check yet" message={err} />}
    </div>
  );
}
