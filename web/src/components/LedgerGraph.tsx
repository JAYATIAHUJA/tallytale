import { useEffect, useState } from "react";

interface Graph {
  id: string; min_group: number | null; file?: string; query: string; read_ms: number;
  answers: { n: number; label: string; size: number }[];
  members: string[]; edges: [number, string][];
  classes: { members: string[]; views: number[] }[];
}

const PALETTE = ["#3F86F4", "#7C5CE0", "#14A38B", "#E0A21B", "#5BA4D6", "#B9568F", "#6C8B3C"];
const COLS = 6;

export function LedgerGraph({ ledger, version, exposed = [], blocked, names }: {
  ledger: string; version: number; exposed?: string[]; blocked?: string | null; names?: Record<string, string>;
}) {
  const [g, setG] = useState<Graph | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`/v1/guard/ledgers/${ledger}/graph`).then((r) => r.json()).then((d) => { if (live) setG(d); }).catch(() => {});
    return () => { live = false; };
  }, [ledger, version]);

  if (!g) return <div className="lg lg-empty">Reading the Relate graph…</div>;

  const k = g.min_group ?? 5;
  const W = 600, PILL_W = 190, PILL_H = 32, GX = 300, DX = 46, DY = 40, TOP = 26;
  const rows = Math.ceil(g.members.length / COLS);
  const answersH = (g.answers.length + (blocked ? 1 : 0)) * 46;
  const H = Math.max(answersH, rows * DY) + TOP + 20;
  const ay = (i: number) => TOP + i * 46 + PILL_H / 2;
  const pos: Record<string, { x: number; y: number }> = {};
  g.members.forEach((m, i) => { pos[m] = { x: GX + 20 + (i % COLS) * DX, y: TOP + 16 + Math.floor(i / COLS) * DY }; });
  const cls: Record<string, number> = {};
  g.classes.forEach((c, i) => c.members.forEach((m) => { cls[m] = i; }));
  const risky = new Set(g.classes.filter((c) => c.members.length < k).flatMap((c) => c.members));
  const ex = new Set(exposed);

  return (
    <figure className="lg">
      <svg viewBox={`0 0 ${W} ${H}`} className="lg-svg" role="img"
        aria-label={`Relate graph: ${g.answers.length} Answer nodes linked to ${g.members.length} Member nodes by ${g.edges.length} INCLUDES relationships`}>
        <text x="0" y="12" className="lg-col">(:Answer)</text>
        <text x={GX + 4} y="12" className="lg-col">(:Member)</text>
        {g.edges.map(([n, m], i) => {
          const ai = g.answers.findIndex((a) => a.n === n);
          const p = pos[m];
          const dim = hover !== null && hover !== n;
          return (
            <path key={`${n}-${m}`} d={`M ${PILL_W} ${ay(ai)} C ${PILL_W + 60} ${ay(ai)}, ${p.x - 60} ${p.y}, ${p.x - 10} ${p.y}`}
              className={`lg-edge ${dim ? "dim" : ""} ${hover === n ? "hot" : ""}`} style={{ animationDelay: `${Math.min(i * 6, 600)}ms` }} />
          );
        })}
        {g.answers.map((a, i) => (
          <g key={a.n} className="lg-answer" transform={`translate(0 ${ay(i) - PILL_H / 2})`}
            onMouseEnter={() => setHover(a.n)} onMouseLeave={() => setHover(null)}>
            <rect width={PILL_W} height={PILL_H} rx={PILL_H / 2} />
            <text x="14" y="20" className="lg-a-n">{a.n}</text>
            <text x="32" y="20" className="lg-a-t">{a.label.length > 20 ? a.label.slice(0, 19) + "…" : a.label}</text>
            <text x={PILL_W - 12} y="20" textAnchor="end" className="lg-a-s">{a.size}</text>
          </g>
        ))}
        {blocked && (
          <g className="lg-blocked" transform={`translate(0 ${ay(g.answers.length) - PILL_H / 2})`}>
            <rect width={PILL_W} height={PILL_H} rx={PILL_H / 2} />
            <text x="14" y="20">✕ {blocked.length > 16 ? blocked.slice(0, 15) + "…" : blocked}</text>
            <text x={PILL_W + 8} y="20" className="lg-blocked-note">blocked · never written</text>
          </g>
        )}
        {g.members.map((m) => {
          const p = pos[m];
          const c = cls[m] ?? 0;
          const linked = hover === null || g.edges.some(([n, x]) => n === hover && x === m);
          return (
            <g key={m} className={`lg-member ${ex.has(m) ? "exposed" : ""} ${risky.has(m) ? "risky" : ""} ${linked ? "" : "dim"}`}>
              <circle cx={p.x} cy={p.y} r="11" style={{ fill: ex.has(m) ? undefined : PALETTE[c % PALETTE.length] }} />
              <title>{names?.[m] ?? m} · in {g.classes[c]?.views.length ?? 0} view(s)</title>
              <text x={p.x} y={p.y + 24} textAnchor="middle" className="lg-m-t">{(names?.[m] ?? m).split(" ")[0].slice(0, 7)}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="lg-cap">
        <span><b>{g.answers.length}</b> Answer · <b>{g.members.length}</b> Member · <b>{g.edges.length}</b> INCLUDES</span>
        <span>Colour = members who sit in exactly the same views. A colour group under {k} that the views can isolate is a leak.</span>
        <code>{g.file} · {g.query} · {g.read_ms} ms</code>
      </figcaption>
    </figure>
  );
}
