import type { DraftRow, Mode, Policy, Scope } from "../api";
import { modeText, pretty } from "../format";

interface Props { scope: Scope; policy: Policy; draft: DraftRow[]; onChange: (d: DraftRow[]) => void; takenIds: string[] }

export function DraftEditor({ scope, policy, draft, onChange, takenIds }: Props) {
  const nb = scope.bins.length;
  const set = (i: number, patch: Partial<DraftRow>) => onChange(draft.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const add = () => {
    let k = 1, id = "D1";
    while ([...takenIds, ...draft.map((d) => d.id)].includes(id)) id = `D${++k}`;
    onChange([...draft, { id, scope: scope.id, left: 0, right: nb, mode: policy.allowed_modes[0], exact_value: 0 }]);
  };
  return (
    <div className="draft-editor">
      <div className="table-scroll"><table className="dtable">
        <caption className="sr-only">Private draft rows</caption>
        <thead><tr><th scope="col">Row</th><th scope="col">From bin</th><th scope="col">Through bin</th><th scope="col">Private exact value</th><th scope="col">Publish as</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>
          {draft.map((r, i) => (
            <tr key={i}>
              <td><input aria-label={`Row ${i + 1} ID`} className="id-input" value={r.id} onChange={(e) => set(i, { id: e.target.value })} /></td>
              <td>
                <select aria-label={`Row ${r.id} first bin`} value={r.left} onChange={(e) => { const l = Number(e.target.value); set(i, { left: l, right: Math.max(r.right, l + 1) }); }}>
                  {scope.bins.map((b, k) => <option key={k} value={k}>{pretty(b)}</option>)}
                </select>
              </td>
              <td>
                <select aria-label={`Row ${r.id} last bin`} value={r.right - 1} onChange={(e) => set(i, { right: Number(e.target.value) + 1 })}>
                  {scope.bins.map((b, k) => <option key={k} value={k} disabled={k < r.left}>{pretty(b)}</option>)}
                </select>
              </td>
              <td><input aria-label={`Row ${r.id} private exact value`} type="number" inputMode="numeric" min={0} className="num-input" value={Number.isFinite(r.exact_value) ? r.exact_value : ""}
                         onChange={(e) => set(i, { exact_value: e.target.value === "" ? NaN : Number(e.target.value) })} /></td>
              <td>
                <select aria-label={`Row ${r.id} publication mode`} value={r.mode} onChange={(e) => set(i, { mode: e.target.value as Mode })}>
                  {policy.allowed_modes.map((m) => <option key={m} value={m}>{modeText(m)}</option>)}
                </select>
              </td>
              <td><button className="btn ghost small" onClick={() => onChange(draft.filter((_, k) => k !== i))} aria-label={`Remove row ${r.id}`} disabled={draft.length <= 1}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <button className="btn ghost small" onClick={add} disabled={draft.length >= 16}>Add a row</button>
      <span className="muted small"> Exact values stay private. Only the published display is ever exported.</span>
    </div>
  );
}
