import { useState } from "react";
import { ApiError } from "../api";
import { ErrorBox } from "./bits";
import { PossibleDots } from "./Plain";
import { n } from "../format";

interface XCell { r: number; c: number; lower: number; upper: number; count: number; status: "EXACT" | "NARROW" | "ELIGIBLE"; loop: number[][]; how: { line: "row" | "col"; name: string; total: number; shown: number; value: number } | null }
interface XResult { cells: XCell[]; eligible: boolean; decision: string }
interface XCheck {
  id: string; file: string; title: string; rows: string[]; cols: string[]; floor: number; hidden: boolean[][]; result: XResult;
  graph: { lines: number; hidden_edges_read: number; read_ms: number; solve_ms: number; query: string };
  suggestion?: { added: number[][]; complete: boolean; result: XResult; hidden: boolean[][] };
}

const STATUS_TEXT = { EXACT: "Revealed exactly", NARROW: "Narrowed too far", ELIGIBLE: "Eligible under this demo rule" };

async function postCheck(body: unknown): Promise<XCheck> {
  let res: Response;
  try { res = await fetch("/v1/tables/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new ApiError(0, { error: "NETWORK", message: "The local Tallytale service is not reachable." }); }
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data);
  return data as XCheck;
}

export function TwoWayCheck() {
  const [title, setTitle] = useState("Clinic visits by area and age");
  const [rows, setRows] = useState(["North", "South"]);
  const [cols, setCols] = useState(["Age 0-17", "Age 18-64", "Age 65+"]);
  const [cells, setCells] = useState<string[][]>([["12", "3", "20"], ["15", "40", "9"]]);
  const [hidden, setHidden] = useState<boolean[][]>([[false, true, false], [false, false, false]]);
  const [under, setUnder] = useState(10);
  const [floor, setFloor] = useState(6);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; errors?: { path: string; message: string }[] } | null>(null);
  const [res, setRes] = useState<XCheck | null>(null);
  const [sel, setSel] = useState<string | null>(null);

  const num = (s: string) => Number(s) || 0;
  const rowTotal = (i: number) => cells[i].reduce((a, v) => a + num(v), 0);
  const colTotal = (j: number) => cells.reduce((a, r) => a + num(r[j]), 0);
  const edit = () => setRes(null);

  async function check(h = hidden) {
    setErr(null);
    if (cells.some((r) => r.some((v) => v.trim() === "" || !Number.isInteger(Number(v)) || Number(v) < 0))) return setErr({ message: "Every count must be a whole number of zero or more." });
    if (!h.some((r) => r.some(Boolean))) return setErr({ message: "Tick at least one count to hide." });
    setBusy(true);
    try {
      const out = await postCheck({ title, rows, cols, cells: cells.map((r) => r.map(Number)), hidden: h, floor, suggest: true });
      setRes(out);
      const first = out.result.cells.find((x) => x.status !== "ELIGIBLE") || out.result.cells[0];
      setSel(first ? `${first.r}-${first.c}` : null);
    } catch (e) { setErr(e instanceof ApiError ? { message: e.body.message, errors: e.body.errors } : { message: String(e) }); }
    finally { setBusy(false); }
  }

  const byKey = new Map((res?.result.cells || []).map((x) => [`${x.r}-${x.c}`, x]));
  const cur = sel ? byKey.get(sel) : undefined;
  const onLoop = new Set((cur?.loop || []).map(([r, c]) => `${r}-${c}`));
  const suggested = new Set((res?.suggestion?.added || []).map(([r, c]) => `${r}-${c}`));

  return (
    <div className="tablecheck twoway">
      <label className="tc-title">Table name<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <p className="small muted">Every row total and column total is published. Tick the cells you would hide.</p>
      <div className="table-scroll">
        <table className="dtable tw-table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Row</span></th>
              {cols.map((c, j) => (
                <th key={j} scope="col"><input aria-label={`Column ${j + 1} name`} value={c} onChange={(e) => { setCols(cols.map((x, k) => (k === j ? e.target.value : x))); edit(); }} /></th>
              ))}
              <th scope="col">Row total</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((rname, i) => (
              <tr key={i}>
                <th scope="row"><input aria-label={`Row ${i + 1} name`} value={rname} onChange={(e) => { setRows(rows.map((x, k) => (k === i ? e.target.value : x))); edit(); }} /></th>
                {cols.map((_, j) => (
                  <td key={j} className={hidden[i][j] ? "is-hidden" : ""}>
                    <input aria-label={`Count ${rname} ${cols[j]}`} type="number" min={0} className="num-input" value={cells[i][j]}
                           onChange={(e) => { setCells(cells.map((r, a) => (a === i ? r.map((v, b) => (b === j ? e.target.value : v)) : r))); edit(); }} />
                    <label className="check tiny-check"><input type="checkbox" aria-label={`Hide ${rname} ${cols[j]}`} checked={hidden[i][j]}
                           onChange={(e) => { setHidden(hidden.map((r, a) => (a === i ? r.map((v, b) => (b === j ? e.target.checked : v)) : r))); edit(); }} /> hide</label>
                  </td>
                ))}
                <td className="num tw-total">{n(rowTotal(i))}</td>
              </tr>
            ))}
            <tr className="tc-total">
              <th scope="row">Column total</th>
              {cols.map((_, j) => <td key={j} className="num tw-total">{n(colTotal(j))}</td>)}
              <td className="num tw-total"><strong>{n(cells.reduce((a, r) => a + r.reduce((b, v) => b + num(v), 0), 0))}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="row gap wrap tc-tools">
        <button className="btn ghost small" disabled={rows.length >= 12} onClick={() => { setRows([...rows, `Row ${rows.length + 1}`]); setCells([...cells, cols.map(() => "0")]); setHidden([...hidden, cols.map(() => false)]); edit(); }}>Add a row</button>
        <button className="btn ghost small" disabled={cols.length >= 12} onClick={() => { setCols([...cols, `Column ${cols.length + 1}`]); setCells(cells.map((r) => [...r, "0"])); setHidden(hidden.map((r) => [...r, false])); edit(); }}>Add a column</button>
        <button className="btn ghost small" disabled={rows.length <= 1} onClick={() => { setRows(rows.slice(0, -1)); setCells(cells.slice(0, -1)); setHidden(hidden.slice(0, -1)); edit(); }}>Remove last row</button>
        <button className="btn ghost small" disabled={cols.length <= 2} onClick={() => { setCols(cols.slice(0, -1)); setCells(cells.map((r) => r.slice(0, -1))); setHidden(hidden.map((r) => r.slice(0, -1))); edit(); }}>Remove last column</button>
        <span className="small">Hide every count under <input aria-label="Hide two-way counts under" type="number" min={1} className="num-input tiny" value={under} onChange={(e) => setUnder(Number(e.target.value))} /></span>
        <button className="btn ghost small" onClick={() => { setHidden(cells.map((r) => r.map((v) => num(v) < under))); edit(); }}>Apply</button>
      </div>
      <details className="small tc-rule">
        <summary>Rule used: a hidden count must keep at least {floor} possible values</summary>
        <label>Minimum possible values <input type="number" min={2} max={100} className="num-input tiny" value={floor} onChange={(e) => { setFloor(Number(e.target.value)); edit(); }} /></label>
        <p className="muted">A demo rule, not a privacy guarantee. It assumes this table is the only thing published from this data.</p>
      </details>
      <button className="btn primary" onClick={() => check()} disabled={busy}>{busy ? "Checking…" : "Check this table"}</button>
      {err && <ErrorBox title="Can't check yet" message={err.message} errors={err.errors} />}

      {res && (
        <section className="tw-result" aria-live="polite">
          <p className={`big-decision ${res.result.eligible ? "ok-text" : "hold-text"}`}>
            {res.result.eligible ? "Eligible under this demo rule" : `Hold: ${res.result.cells.filter((x) => x.status !== "ELIGIBLE").length} of ${res.result.cells.length} hidden counts can be worked out or narrowed too far`}
          </p>
          <div className="table-scroll">
            <table className="dtable tw-table tw-view" aria-label="What a reader can work out">
              <thead><tr><th scope="col"><span className="sr-only">Row</span></th>{res.cols.map((c, j) => <th key={j} scope="col">{c}</th>)}</tr></thead>
              <tbody>
                {res.rows.map((rname, i) => (
                  <tr key={i}>
                    <th scope="row">{rname}</th>
                    {res.cols.map((_, j) => {
                      const k = `${i}-${j}`, x = byKey.get(k);
                      if (!x) return <td key={j} className={`num ${onLoop.has(k) ? "on-loop" : ""} ${suggested.has(k) ? "suggested" : ""}`}>{cells[i][j]}{suggested.has(k) && <span className="sr-only"> (suggested to hide)</span>}</td>;
                      return (
                        <td key={j} className={`num tw-hidden st-${x.status} ${sel === k ? "sel" : ""} ${onLoop.has(k) ? "on-loop" : ""}`}>
                          <button className="linkish" onClick={() => setSel(k)} aria-pressed={sel === k}
                                  aria-label={`${rname}, ${res.cols[j]}: ${STATUS_TEXT[x.status]}, ${x.count === 1 ? `exactly ${x.lower}` : `${x.lower} to ${x.upper}`}`}>
                            {x.count === 1 ? n(x.lower) : `${n(x.lower)}–${n(x.upper)}`}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">Hidden cells show what a reader can work out: red = revealed, amber = narrowed too far, blue = eligible. Click one for details.</p>
          {cur && (
            <div className="tw-detail">
              <strong>{res.rows[cur.r]} · {res.cols[cur.c]}: {STATUS_TEXT[cur.status]}</strong>
              <PossibleDots range={{ lower: cur.lower, upper: cur.upper, count: cur.count, state: cur.count === 1 ? "exact" : "range", text: "" }} floor={res.floor} unit="people" />
              {cur.how && (
                <p className="equation"><span className="eq-label">How a reader works it out:</span> {cur.how.line === "row" ? "row" : "column"} {cur.how.name} total <strong>{n(cur.how.total)}</strong> − shown cells <strong>{n(cur.how.shown)}</strong> = <strong className="hold-text">{n(cur.how.value)}</strong></p>
              )}
              {!cur.how && cur.count === 1 && <p className="small">A reader works it out by combining row and column totals around it.</p>}
              {cur.loop.length > 0 ? (
                <p className="small">This cell sits on a loop of {cur.loop.length} hidden cells (outlined). A reader cannot tell how counts are shared around the loop, which is what keeps the range open.</p>
              ) : (
                <p className="small">No loop of hidden cells passes through this cell, so the row and column totals always pin it down. Hiding cells in its row and column that connect back to each other fixes this.</p>
              )}
            </div>
          )}
          {res.suggestion && (
            <div className="tw-suggest">
              <strong>{res.suggestion.complete ? `Suggestion: also hide ${res.suggestion.added.length} more ${res.suggestion.added.length === 1 ? "cell" : "cells"}` : "No complete fix found within the limits"}</strong>
              <ul>{res.suggestion.added.map(([r, c]) => <li key={`${r}-${c}`}>{res.rows[r]} · {res.cols[c]} ({cells[r][c]})</li>)}</ul>
              {res.suggestion.complete && <p className="small">After that, every hidden count is eligible under this demo rule. Picked step by step: cells in the same rows and columns, smallest values first (marked with a dashed border above). A small set, not guaranteed to be the smallest possible.</p>}
              <button className="btn" onClick={() => { setHidden(res.suggestion!.hidden); check(res.suggestion!.hidden); }}>Apply suggestion and recheck</button>
            </div>
          )}
          <p className="small muted">Stored in <code>{res.file}</code>: {res.graph.lines} row and column nodes, {res.graph.hidden_edges_read} hidden-cell relationships read back with Cypher in {res.graph.read_ms} ms; bounds by max-flow in {res.graph.solve_ms} ms.</p>
        </section>
      )}
    </div>
  );
}
