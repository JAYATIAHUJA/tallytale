import { useEffect, useState } from "react";
import { api, type GraphSnapshot, type Term } from "../api";
import { n } from "../format";

export function GraphInspector({ caseId, revision, path }: { caseId: string; revision: number; path: Term[] }) {
  const [g, setG] = useState<GraphSnapshot | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showNN, setShowNN] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { setErr(null); api.graph(caseId).then(setG).catch((e) => setErr(String(e.message || e))); }, [caseId, revision]);
  if (err) return <div className="errorbox" role="alert"><strong>Live graph query failed</strong><p>{err}</p><p>Approval is blocked while the graph cannot be read.</p></div>;
  if (!g) return <p className="muted">Querying the case's Relate file…</p>;
  const onPath = new Set(path.map((t) => t.edge_id));
  const edges = g.edges.filter((e) => showNN || e.kind !== "nonneg" || onPath.has(e.id));
  const used = new Set<number>(); edges.forEach((e) => { used.add(e.u); used.add(e.v); });
  path.forEach((t) => { used.add(t.from); used.add(t.to); });
  const nodes = [...used].sort((a, b) => a - b);
  const W = 640, pad = 40;
  const xs = new Map(nodes.map((b, i) => [b, nodes.length === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (nodes.length - 1)]));
  const H = 220, mid = 110;
  const pathEdges = path.filter((t) => !g.edges.some((e) => e.id === t.edge_id));
  return (
    <section className="graph" aria-label="Live graph inspector">
      <div className="row gap wrap small">
        <span><strong>{g.file}</strong> at revision {g.revision}</span>
        {g.node_counts.map((c) => <span key={c.label} className="badge">{c.label} {c.n}</span>)}
        {g.relationship_counts.map((c) => <span key={c.type} className="badge rel">{c.type} {c.n}</span>)}
        <span className="muted">query {g.elapsed_ms} ms</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="svg-fluid graph-svg" role="img" aria-label="Boundary nodes with signed LIMIT relationships; details in the table below">
        {edges.map((e) => {
          const x1 = xs.get(e.u)!, x2 = xs.get(e.v)!;
          const fwd = e.u < e.v;
          const h = Math.min(90, 18 + Math.abs(x2 - x1) / 4);
          const d = `M ${x1} ${mid} Q ${(x1 + x2) / 2} ${fwd ? mid - h : mid + h} ${x2} ${mid}`;
          const hot = onPath.has(e.id);
          return (
            <g key={e.id} onClick={() => setSel(e.id)} style={{ cursor: "pointer" }}>
              <path d={d} className={`gedge ${fwd ? "fwd" : "back"} ${e.kind === "nonneg" ? "nn" : ""} ${hot ? "hot" : ""} ${sel === e.id ? "sel" : ""}`} markerEnd="url(#arrow)" />
              <title>{`${e.id}: ${e.u} → ${e.v}, weight ${e.w}`}</title>
            </g>
          );
        })}
        {pathEdges.length > 0 && <text x={8} y={H - 8} className="svg-note">Draft edges on the path are staged only during checks and are not stored.</text>}
        {nodes.map((b) => (
          <g key={b}>
            <circle cx={xs.get(b)} cy={mid} r={13} className="gnode" />
            <text x={xs.get(b)} y={mid + 4} textAnchor="middle" className="gnode-label">{b}</text>
          </g>
        ))}
        <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" /></marker></defs>
      </svg>
      <label className="small"><input type="checkbox" checked={showNN} onChange={(e) => setShowNN(e.target.checked)} /> Show all nonnegativity relationships</label>
      <details>
        <summary>Cypher used for every decision</summary>
        <pre className="code">{g.queries.edges}</pre>
        <pre className="code">{g.queries.rows}</pre>
      </details>
      <div className="table-scroll">
        <table className="gtable">
          <caption>LIMIT relationships (each says P[to] ≤ P[from] + weight)</caption>
          <thead><tr><th scope="col">Edge</th><th scope="col">From → to</th><th scope="col" className="num">Weight</th><th scope="col">Source row</th><th scope="col">Revision</th></tr></thead>
          <tbody>
            {edges.map((e) => (
              <tr key={e.id} className={`${onPath.has(e.id) ? "hot" : ""} ${sel === e.id ? "sel" : ""}`} onClick={() => setSel(e.id)}>
                <td><code>{e.id}</code></td><td>{e.u} → {e.v}</td><td className="num">{n(e.w)}</td><td>{e.src}</td><td>{e.rev}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
