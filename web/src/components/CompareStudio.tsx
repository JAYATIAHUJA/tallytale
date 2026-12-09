import { useState } from "react";
import { api, ApiError, type Comparison, type DraftRow, type Mode } from "../api";
import { DECISION_LABEL, countText, modeText, n, rangeText } from "../format";

interface Props { caseId: string; baseRevision: number; draft: DraftRow[]; onUse: (row: string, mode: Mode) => void; bins: string[] }

export function CompareStudio({ caseId, baseRevision, draft, onUse }: Props) {
  const [data, setData] = useState<Comparison[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function run() {
    setBusy(true); setErr(null);
    try { setData((await api.compare(caseId, baseRevision, draft)).comparisons); }
    catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <section className="compare" aria-label="Comparison studio">
      <div className="row gap wrap">
        <button className="btn" onClick={run} disabled={busy}>{busy ? "Recomputing every option…" : data ? "Recompute comparison" : "Compare permitted reporting rules"}</button>
        <span className="muted small">Each option recomputes the whole batch with one row changed. Nothing is switched or published automatically.</span>
      </div>
      {err && <p className="hold-text" role="alert">{err}</p>}
      {data?.map((c) => (
        <div key={c.row} className="cmp-block">
          <h4>Row {c.row}</h4>
          <div className="table-scroll">
            <table className="ctable">
              <thead><tr><th scope="col">Publish as</th><th scope="col" className="num">Printed answer</th><th scope="col">Reader can infer</th>
                {c.options[0]?.result.targets.map((t) => <th key={t.target} scope="col">{t.target}</th>)}
                <th scope="col">Decision</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>
                {c.options.map((o) => (
                  <tr key={o.mode} className={o.result.eligible ? "ok" : "hold"}>
                    <th scope="row">{modeText(o.mode)}{c.finest_passing === o.mode && <span className="badge ok">finest passing</span>}</th>
                    <td className="num">{n(o.display)}</td>
                    <td>{n(o.implied[0])}–{n(o.implied[1])}</td>
                    {o.result.targets.map((t) => (
                      <td key={t.target}><div>{rangeText(t.proposed)}</div><div className="small muted">{countText(t.proposed)}</div>
                        {t.status !== "ELIGIBLE" && <div className="small hold-text">{t.failed_conditions.join(", ")}</div>}</td>
                    ))}
                    <td>{o.result.targets.length ? DECISION_LABEL[o.result.decision] ?? o.result.decision : DECISION_LABEL[o.result.decision] ?? o.result.decision}</td>
                    <td><button className="btn ghost small" onClick={() => onUse(c.row, o.mode)}>Use in draft</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small">{c.explanation}</p>
        </div>
      ))}
    </section>
  );
}
