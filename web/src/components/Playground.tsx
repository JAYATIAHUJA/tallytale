import { useState } from "react";
import { ApiError } from "../api";
import { CheckIcon, CopyIcon, PlayIcon } from "./Icons";
import { LedgerGraph } from "./LedgerGraph";

const LEDGER = "playground";
const PEOPLE = Array.from({ length: 12 }, (_, i) => `e${String(i + 1).padStart(2, "0")}`);
const PRESETS = [
  { label: "Paris", members: PEOPLE },
  { label: "Paris, 1 year or more", members: PEOPLE.slice(0, 11) },
  { label: "Paris, managers", members: PEOPLE.slice(0, 6) },
];

interface Shown { label: string; members: string[] }
interface CheckResult { allowed: boolean; reason: string; size: number; exposed: { members: string[] }[]; graph?: { read_ms: number; solve_ms: number } }

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export function Playground() {
  const [k, setK] = useState(5);
  const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState<string[]>(PEOPLE);
  const [label, setLabel] = useState("Paris");
  const [shown, setShown] = useState<Shown[]>([]);
  const [res, setRes] = useState<CheckResult | null>(null);
  const [raw, setRaw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [gen, setGen] = useState(0);

  const body = { members: picked, label };
  const curl = `curl -X POST http://127.0.0.1:8765/v1/guard/ledgers/${LEDGER}/check \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(body)}'`;

  async function create() {
    setBusy(true); setErr("");
    try {
      const r = await post("/v1/guard/ledgers", { id: LEDGER, title: "API playground", min_group: k, replace: true });
      setRaw(JSON.stringify(r, null, 2)); setReady(true); setShown([]); setRes(null); setGen((x) => x + 1);
    } catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); }
    finally { setBusy(false); }
  }

  async function check() {
    setBusy(true); setErr("");
    try {
      const r = await post<CheckResult>(`/v1/guard/ledgers/${LEDGER}/check`, body);
      setRes(r); setRaw(JSON.stringify(r, null, 2));
      if (r.allowed) setShown((s) => [...s, { label, members: picked }]);
    } catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); }
    finally { setBusy(false); }
  }

  const exposed = new Set(res && !res.allowed ? res.exposed.flatMap((f) => f.members) : []);
  const toggle = (m: string) => setPicked((p) => (p.includes(m) ? p.filter((x) => x !== m) : [...p, m].sort()));

  return (
    <div className="pg">
      <div className="pg-left">
        <div className={`pg-step ${ready ? "done" : "on"}`}>
          <span className="pg-n">{ready ? <CheckIcon size={13} /> : 1}</span>
          <div className="pg-step-body">
            <strong>Create a ledger</strong>
            <div className="row gap wrap">
              <label className="pg-inline">Smallest group
                <select value={k} onChange={(e) => setK(Number(e.target.value))}>{[3, 5, 10].map((v) => <option key={v}>{v}</option>)}</select>
              </label>
              <button className="btn small" onClick={create} disabled={busy}>{ready ? "Start over" : "Create ledger"}</button>
            </div>
          </div>
        </div>

        <div className={`pg-step ${ready ? "on" : "off"}`}>
          <span className="pg-n">2</span>
          <div className="pg-step-body">
            <strong>Pick who is in the group you want to show</strong>
            <div className="pg-presets">
              {PRESETS.map((p) => (
                <button key={p.label} type="button" className={`chip-btn ${label === p.label ? "on" : ""}`} disabled={!ready}
                  onClick={() => { setLabel(p.label); setPicked(p.members); }}>{p.label} · {p.members.length}</button>
              ))}
            </div>
            <div className="pg-people" role="group" aria-label="Members">
              {PEOPLE.map((m) => (
                <button key={m} type="button" disabled={!ready} aria-pressed={picked.includes(m)} onClick={() => toggle(m)}
                  className={`pg-person ${picked.includes(m) ? "in" : ""} ${exposed.has(m) ? "exposed" : ""}`}>{m}</button>
              ))}
            </div>
            <div className="row gap wrap">
              <label className="pg-inline grow">Label<input value={label} onChange={(e) => setLabel(e.target.value)} disabled={!ready} /></label>
              <button className="btn primary small" onClick={check} disabled={!ready || busy}><PlayIcon size={13} /> Check {picked.length}</button>
            </div>
          </div>
        </div>

        {shown.length > 0 && (
          <div className="pg-history">
            <span className="pg-cap">Already shown · stored in Relate</span>
            {shown.map((s, i) => (
              <div key={i} className="pg-hist-row pop-in">
                <span>{s.label}</span>
                <span className="pg-bar"><span style={{ width: `${(s.members.length / 12) * 100}%` }} /></span>
                <b>{s.members.length}</b>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pg-right">
        {res && (
          <div key={raw} className={`pg-verdict pop-in ${res.allowed ? "ok" : "bad"}`}>
            <strong>{res.allowed ? "Allowed: serve the number" : res.reason === "TOO_SMALL" ? "Blocked: group too small" : "Blocked: it would expose someone"}</strong>
            {!res.allowed && exposed.size > 0 && <span>Exposed: {[...exposed].join(", ")}</span>}
            {res.graph && <span className="pg-ms">Relate read {res.graph.read_ms} ms · solve {res.graph.solve_ms} ms</span>}
          </div>
        )}
        <div className="pg-code">
          <div className="pg-code-head">
            <span>Request</span>
            <button type="button" className="pg-copy" onClick={() => { navigator.clipboard?.writeText(curl); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
              {copied ? <><CheckIcon size={12} /> Copied</> : <><CopyIcon size={12} /> curl</>}
            </button>
          </div>
          <pre>{curl}</pre>
        </div>
        <div className="pg-code">
          <div className="pg-code-head"><span>Response</span></div>
          <pre className="pg-resp">{err ? `Error: ${err}` : raw || "// Create a ledger to start"}</pre>
        </div>
      </div>
      {ready && (
        <div className="pg-graph">
          <LedgerGraph ledger={LEDGER} version={gen * 100 + shown.length} exposed={[...exposed]}
            blocked={res && !res.allowed && res.reason === "DIFFERENCING" ? label : null} />
        </div>
      )}
    </div>
  );
}
