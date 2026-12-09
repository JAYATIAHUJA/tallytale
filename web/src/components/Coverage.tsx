import type { DraftRow, LedgerRow, ProposedRow, Target, Term } from "../api";
import { binSpan, modeText, n } from "../format";
import { segIndex, segments } from "./segments";

interface Props {
  bins: string[]; ledger: LedgerRow[]; draft: DraftRow[]; proposed: ProposedRow[] | null; targets: Target[]; selectedTarget: string;
  highlight: Term[]; removed: string[]; expand: boolean; onSelectRow: (id: string) => void; selectedRow: string | null;
}

export function Coverage({ bins, ledger, draft, proposed, targets, selectedTarget, highlight, removed, expand, onSelectRow, selectedRow }: Props) {
  const cuts = [...ledger.flatMap((r) => [r.left, r.right]), ...draft.flatMap((r) => [r.left, r.right]), ...targets.flatMap((t) => [t.left, t.right])];
  const segs = segments(bins, cuts, expand);
  const W = 560, L = 150, R = 150, RH = 30, top = 58;
  const colW = W / segs.length;
  const x = (b: number) => L + segIndex(segs, b) * colW;
  const signs = new Map<string, string>();
  highlight.forEach((t) => { if (t.kind !== "nonneg") signs.set(t.src, (signs.get(t.src) || "") + (t.sign === "+" ? "+" : "−")); });
  type Item = { id: string; left: number; right: number; kind: "ledger" | "draft" | "target"; value: string; sub: string; removed?: boolean };
  const items: Item[] = [
    ...ledger.map((r) => ({ id: r.id, left: r.left, right: r.right, kind: "ledger" as const, value: (r.mode === "below" ? "< " : "") + n(r.display), sub: `${modeText(r.mode)} · r${r.rev}`, removed: removed.includes(r.id) })),
    ...draft.map((d) => {
      const p = proposed?.find((x) => x.id === d.id);
      return { id: d.id, left: d.left, right: d.right, kind: "draft" as const, value: p ? n(p.display) : "…", sub: `draft · ${modeText(d.mode)}` };
    }),
    ...targets.map((t) => ({ id: t.id, left: t.left, right: t.right, kind: "target" as const, value: "?", sub: "protected" })),
  ];
  const H = top + items.length * RH + 12;
  return (
    <figure className="coverage">
      <svg viewBox={`0 0 ${L + W + R} ${H}`} role="img" aria-labelledby="cov-title cov-desc" className="svg-fluid">
        <title id="cov-title">Coverage of reporting intervals</title>
        <desc id="cov-desc">Each bar spans the bins a report covers. Teal bars are recorded, amber dashed bars are this draft, rust outlines are protected targets.</desc>
        {segs.map((s, i) => (
          <g key={i}>
            <rect x={L + i * colW} y={top - 6} width={colW} height={H - top} className={i % 2 ? "col-alt" : "col"} />
            <text x={L + i * colW + colW / 2} y={18} className="seg-label" textAnchor="middle">
              <title>{s.full}</title>
              {s.label.length > colW / 6.4 ? s.label.slice(0, Math.max(3, Math.floor(colW / 6.4) - 1)) + "…" : s.label}
            </text>
            <text x={L + i * colW + 3} y={40} className="boundary-label">{s.l}</text>
          </g>
        ))}
        <text x={L + W - 3} y={40} className="boundary-label" textAnchor="end">{bins.length}</text>
        {items.map((it, k) => {
          const y = top + k * RH;
          const sel = selectedRow === it.id;
          const sign = signs.get(it.id);
          const isSelT = it.kind === "target" && it.id === selectedTarget;
          return (
            <g key={it.kind + it.id} className={`cov-row ${it.kind} ${sel ? "sel" : ""} ${it.removed ? "removed" : ""}`}
               onClick={() => it.kind !== "target" && onSelectRow(it.id)} style={{ cursor: it.kind !== "target" ? "pointer" : "default" }}>
              <text x={L - 10} y={y + 19} textAnchor="end" className="row-id">{it.id}</text>
              <rect x={x(it.left) + 2} y={y + 5} width={Math.max(6, x(it.right) - x(it.left) - 4)} height={RH - 10} rx={3}
                    className={`bar bar-${it.kind} ${isSelT ? "bar-target-sel" : ""} ${sign ? "bar-used" : ""}`} />
              {sign && <text x={x(it.left) + 10} y={y + 19} className="bar-sign">{sign}</text>}
              <text x={L + W + 10} y={y + 15} className="row-val">{it.value}</text>
              <text x={L + W + 10} y={y + 27} className="row-sub">{it.sub}{it.removed ? " · removed in sandbox" : ""}</text>
              <title>{`${it.id}: ${binSpan(bins, it.left, it.right)} [${it.left}, ${it.right})`}</title>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
