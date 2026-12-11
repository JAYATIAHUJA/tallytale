import { useEffect, useState } from "react";
import { api, type CaseSummary } from "../api";
import { ErrorBox, TruthLabel } from "../components/bits";
import { go } from "../router";

const TEMPLATE_INFO: Record<string, { title: string; source: string }> = {
  "census-pr": { title: "Official Census challenge", source: "U.S. Census Bureau 2020 Table 2" },
  pacific: { title: "Pacific live review", source: "Census 2020 Table 2 (CA, OR, WA)" },
  nasa: { title: "NASA cross-check", source: "NASA GSFC Five Millennium Catalog. Eclipse Predictions by Fred Espenak (NASA's GSFC)" },
  survey: { title: "Synthetic teaching case", source: "Invented fixture" },
  "five-bin": { title: "Five-bin synthetic fixture", source: "Invented fixture" },
};

export function Library() {
  const [lib, setLib] = useState<{ templates: { name: string; live_case: string | null }[]; cases: CaseSummary[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const load = () => api.library().then(setLib).catch((e) => setErr(String(e.message || e)));
  useEffect(() => { load(); }, []);
  if (err) return <div className="page"><ErrorBox title="Service unavailable" message={err} action={<button className="btn" onClick={load}>Retry</button>} /></div>;
  if (!lib) return <div className="page"><p className="muted">Loading cases…</p></div>;
  const byId = new Map(lib.cases.map((c) => [c.id, c]));
  async function fresh(name: string) {
    setBusy(name);
    try { const c = await api.fresh(name); go(`/case/${c.id}`); } catch (e) { setErr(String((e as Error).message)); setBusy(""); }
  }
  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Saved checks</p>
        <h1>Each case is one Relate file.</h1>
        <p className="lede">Open a case for the full review workspace: draft, severity decision, and step-by-step proof. Fresh copy keeps your earlier work.</p>
      </header>
      <div className="table-scroll"><table className="library">
        <thead><tr><th scope="col">Case</th><th scope="col">Data</th><th scope="col">Purpose</th><th scope="col" className="num">Revision</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {lib.templates.map((t) => {
            const c = t.live_case ? byId.get(t.live_case) : undefined;
            return (
              <tr key={t.name}>
                <th scope="row">{TEMPLATE_INFO[t.name]?.title || t.name}<div className="small muted">{TEMPLATE_INFO[t.name]?.source}</div></th>
                <td>{c && <TruthLabel text={c.data_label} />}</td>
                <td className="small">{c?.purpose}</td>
                <td className="num">{c?.revision ?? "—"}<div className="small muted">{c?.created?.slice(0, 10)}</div></td>
                <td className="actions">
                  {c && <button className="btn small" onClick={() => go(`/case/${c.id}`)}>Open</button>}
                  <button className="btn ghost small" onClick={() => fresh(t.name)} disabled={!!busy}>{busy === t.name ? "Creating…" : "Fresh copy"}</button>
                </td>
              </tr>
            );
          })}
          <tr>
            <th scope="row">Local import<div className="small muted">Your own aggregate JSON</div></th>
            <td><TruthLabel text="Private import" /></td><td className="small">Drag and drop, file picker or form editor. Nothing leaves this computer.</td><td />
            <td className="actions"><button className="btn small" onClick={() => go("/import")}>Import</button></td>
          </tr>
        </tbody>
      </table></div>
      <h2 className="mt">Saved work</h2>
      {lib.cases.length === 0 ? <p className="muted">No saved cases yet.</p> : (
        <div className="table-scroll"><table className="library compact">
          <thead><tr><th scope="col">Case file</th><th scope="col">Title</th><th scope="col">Data</th><th scope="col">Created</th><th scope="col" className="num">Revision</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>
            {[...lib.cases].reverse().map((c) => (
              <tr key={c.id}>
                <td><code>{c.id}.rl</code></td><td>{c.title || c.error}</td><td>{c.data_label && <TruthLabel text={c.data_label} />}</td>
                <td className="small">{c.created?.replace("T", " ").slice(0, 16)}</td><td className="num">{c.revision}</td>
                <td><button className="btn ghost small" onClick={() => go(`/case/${c.id}`)} disabled={!!c.error}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </div>
  );
}
