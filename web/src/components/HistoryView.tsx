import { useEffect, useState } from "react";
import { api, ApiError, type Release } from "../api";
import { binSpan, download, modeText, n } from "../format";

export function HistoryView({ caseId, bins, revision }: { caseId: string; bins: string[]; revision: number }) {
  const [rels, setRels] = useState<Release[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<number, { ok: boolean; text: string }>>({});
  useEffect(() => {
    api.history(caseId).then((h) => setRels(h.releases)).catch((e) => setErr(String(e.message || e)));
  }, [caseId, revision]);
  const note = (rev: number, ok: boolean, text: string) => setMsg((m) => ({ ...m, [rev]: { ok, text } }));
  async function exportRev(rev: number) {
    try {
      const data = await api.exportJson(caseId, rev);
      download(`${caseId}-r${rev}-public.json`, data);
      note(rev, true, `Downloaded public projection: ${data.rows.length} row(s), fields ${Object.keys(data.rows[0] || {}).join(", ")}.`);
    } catch (e) {
      note(rev, false, `Export failed: ${e instanceof ApiError ? e.body.message : String(e)}. The approval itself is unaffected; try again.`);
    }
  }
  async function receipt(rev: number) {
    try {
      const p = await api.proof(caseId, rev);
      if (p.stored?.receipt) download(`${caseId}-r${rev}-private-receipt.json`, p.stored.receipt);
      note(rev, p.reproduced !== false, p.reproduced ? "Recomputed from the stored graph: bounds and decision reproduced. Private receipt downloaded." : p.reproduced === null ? "No approval receipt at this revision." : "Recomputation did NOT match the stored receipt.");
    } catch (e) { note(rev, false, String((e as Error).message)); }
  }
  async function reproduce(rev: number) {
    try {
      const exp = await api.exportJson(caseId, rev);
      const r = await api.reproduce(caseId, rev, exp);
      note(rev, r.reproduced, r.reproduced
        ? `Re-imported the public file against revision ${rev - 1}: ${r.public_bounds.map((b) => `${b.target} ${n(b.lower)}–${b.upper === null ? "∞" : n(b.upper)}`).join("; ")}. Matches the recorded bounds.`
        : "Re-import did not reproduce the recorded public bounds.");
    } catch (e) { note(rev, false, String((e as Error).message)); }
  }
  if (err) return <p className="hold-text" role="alert">Could not load history: {err}</p>;
  if (!rels) return <p className="muted">Loading recorded history…</p>;
  return (
    <section aria-label="Recorded history" className="history">
      <p className="muted small">Recorded history is read-only. Each revision lists exactly the public rows it added.</p>
      <ol className="timeline" reversed>
        {[...rels].reverse().map((r) => (
          <li key={r.revision} className={`rel rel-${r.kind}`}>
            <div className="rel-head">
              <strong>Revision {r.revision}</strong>
              <span className="badge">{r.kind === "import" ? "imported" : r.kind === "approval" ? "approved" : "settings"}</span>
              <span className="muted small">{r.created}</span>
            </div>
            <div className="small">{r.note}</div>
            {r.rows_added.length > 0 && (
              <ul className="rows-added">
                {r.rows_added.map((x) => (
                  <li key={x.id}><code>{x.id}</code> {binSpan(bins, x.left, x.right)}: {x.mode === "below" ? "fewer than " : ""}{n(x.display)} ({modeText(x.mode)}) <span className="muted small">{x.label}</span></li>
                ))}
              </ul>
            )}
            {r.kind === "settings" && <div className="small muted">Policy {r.policy.id} (floor {r.policy.min_values}); targets {r.targets.map((t) => t.id).join(", ")}</div>}
            {r.kind === "approval" && (
              <div className="row gap wrap">
                <button className="btn ghost small" onClick={() => exportRev(r.revision)}>Download public file</button>
                <button className="btn ghost small" onClick={() => receipt(r.revision)}>Recompute proof + private receipt</button>
                <button className="btn ghost small" onClick={() => reproduce(r.revision)}>Re-import public file</button>
              </div>
            )}
            {msg[r.revision] && <p className={msg[r.revision].ok ? "ok-text small" : "hold-text small"} role="status">{msg[r.revision].text}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
