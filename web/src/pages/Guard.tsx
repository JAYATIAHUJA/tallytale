import { useEffect, useState } from "react";
import { ApiError } from "../api";
import { ErrorBox } from "../components/bits";

interface Term { answer: number | "this"; sign: number | string; label: string }
interface Exposed { members: string[]; names?: string[]; terms: Term[] }
interface Answer {
  label: string; size: number; min_group: number; allowed: boolean; reason: "OK" | "EMPTY" | "TOO_SMALL" | "DIFFERENCING";
  average?: number; exposed: Exposed[]; recorded_as: number | null; naive_threshold_would_show: boolean;
  graph: { answers_read: number; includes_read: number; read_ms: number; solve_ms: number; query: string };
}
interface Info { min_group: number; people: number; offices: string[]; teams: string[]; tenures: string[]; question: string }

async function post<T>(url: string, body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }); }
  catch { throw new ApiError(0, { error: "NETWORK", message: "The local Tallytale service is not reachable." }); }
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

function sign(s: number | string) { return s === 1 ? "+" : s === -1 ? "−" : ` ${s} ×`; }

export function Guard() {
  const [info, setInfo] = useState<Info | null>(null);
  const [office, setOffice] = useState("Paris");
  const [team, setTeam] = useState("Any");
  const [tenure, setTenure] = useState("Any");
  const [log, setLog] = useState<Answer[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { fetch("/v1/guard/demo").then((r) => r.json()).then(setInfo).catch(() => setErr("The local Tallytale service is not reachable.")); }, []);

  async function ask(q = { office, team, tenure }) {
    setErr(null); setBusy(true);
    try { const a = await post<Answer>("/v1/guard/demo/ask", q); setLog((l) => [a, ...l]); return a; }
    catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); }
    finally { setBusy(false); }
  }
  async function reset() {
    setErr(null); setBusy(true);
    try { await post("/v1/guard/demo/reset"); setLog([]); } catch (e) { setErr(e instanceof ApiError ? e.body.message : String(e)); } finally { setBusy(false); }
  }
  async function attack() {
    await reset();
    setOffice("Paris"); setTeam("Any"); setTenure("Any");
    await ask({ office: "Paris", team: "Any", tenure: "Any" });
    setTenure("1 year or more");
    await ask({ office: "Paris", team: "Any", tenure: "1 year or more" });
  }

  const cur = log[0];
  const leakedByPlainRule = new Set(log.filter((a) => a.reason === "DIFFERENCING" && a.naive_threshold_would_show).flatMap((a) => a.exposed.flatMap((x) => x.members)));
  const k = info?.min_group ?? 5;
  return (
    <div className="page guard">
      <header className="page-head">
        <p className="eyebrow">Survey guard</p>
        <h1>Stop your dashboard from giving one person away.</h1>
        <p className="lede">The usual rule, "only show a group of at least {k} people", stops a single view from being too small. It does not stop a reader from subtracting two allowed views to recover the one person left over. This guard keeps a ledger of every group already shown and blocks the next view when it would complete that subtraction.</p>
      </header>
      <ol className="how-strip">
        <li><strong>The problem</strong>Paris has 12 people, so "Paris" may be shown. "Paris, joined this year" has 1, so it is hidden. But "Paris, 1 year or more" has 11 and passes the rule, and 12 − 11 is that one person's answer.</li>
        <li><strong>What the guard does</strong>It remembers every group already shown, stored as who-was-in-what in a Relate graph, and checks each new view against the whole history, not just the {k}-person rule.</li>
        <li><strong>Try it in 10 seconds</strong>Press "Try the Marie attack" below. Both views look harmless; the second is blocked, with the subtraction spelled out.</li>
      </ol>

      <div className="guard-grid">
        <section className="card guard-dash" aria-label="Survey dashboard">
          <h2>Engagement survey dashboard <span className="truth">synthetic data, {info?.people ?? 36} invented employees</span></h2>
          <p className="small muted">Question: {info?.question ?? "I feel safe raising concerns with my manager (1-5)"}</p>
          <div className="row gap wrap">
            <label>Office<select value={office} onChange={(e) => setOffice(e.target.value)}>{(info?.offices ?? ["Any"]).map((o) => <option key={o}>{o}</option>)}</select></label>
            <label>Team<select value={team} onChange={(e) => setTeam(e.target.value)}>{(info?.teams ?? ["Any"]).map((o) => <option key={o}>{o}</option>)}</select></label>
            <label>Tenure<select value={tenure} onChange={(e) => setTenure(e.target.value)}>{(info?.tenures ?? ["Any"]).map((o) => <option key={o}>{o}</option>)}</select></label>
          </div>
          <div className="row gap wrap tc-tools">
            <button className="btn primary" disabled={busy} onClick={() => ask()}>Show results</button>
            <button className="btn" disabled={busy} onClick={attack}>Try the Marie attack</button>
            <button className="btn ghost small" disabled={busy} onClick={reset}>Reset the ledger</button>
          </div>
          {err && <ErrorBox title="Something went wrong" message={err} />}

          {cur && (
            <div className={`guard-result ${cur.allowed ? "ok" : "blocked"}`} aria-live="polite">
              <p className="small muted">{cur.label} · {cur.size} people</p>
              {cur.allowed ? (
                <>
                  <p className="big-decision ok-text">Average {cur.average?.toFixed(2)} <span className="small">of 5</span></p>
                  <p className="small">Shown. No group under {k} people can be worked out from this and the {cur.graph.answers_read} {cur.graph.answers_read === 1 ? "answer" : "answers"} already shown.</p>
                </>
              ) : cur.reason === "TOO_SMALL" ? (
                <p className="big-decision hold-text">Hidden: fewer than {k} people</p>
              ) : (
                <>
                  <p className="big-decision hold-text">Blocked: this would reveal {cur.exposed[0].members.length === 1 ? "one person's answer" : `the answers of ${cur.exposed[0].members.length} people`}</p>
                  {cur.exposed.map((x, i) => (
                    <div key={i} className="guard-proof">
                      <p className="equation"><span className="eq-label">How a reader would work it out:</span>{" "}
                        {x.terms.map((t, j) => <span key={j}>{j === 0 && t.sign === 1 ? "" : ` ${sign(t.sign)} `}<strong>“{t.label}”</strong>{t.answer === "this" ? " (this view)" : ` (view ${t.answer})`}</span>)}
                        {" "}= <strong className="hold-text">{(x.names ?? x.members).join(", ")}</strong></p>
                    </div>
                  ))}
                  {cur.naive_threshold_would_show && <p className="small"><strong>A plain "at least {k} people" check would have shown this.</strong> The group has {cur.size} people.</p>}
                </>
              )}
              <p className="small muted">Checked against {cur.graph.answers_read} earlier {cur.graph.answers_read === 1 ? "answer" : "answers"}: {cur.graph.includes_read} <code>INCLUDES</code> relationships read from <code>workspace/guard/survey-demo.rl</code> with Cypher in {cur.graph.read_ms} ms; exact check in {cur.graph.solve_ms} ms.</p>
            </div>
          )}
        </section>

        <section className="card guard-ledger" aria-label="Answers already shown">
          <div className="guard-score" aria-label="Session score">
            <div><span className="gs-num hold-text">{leakedByPlainRule.size}</span><span className="small">{leakedByPlainRule.size === 1 ? "person" : "people"} a plain "at least {k}" rule would have exposed this session</span></div>
            <div><span className="gs-num ok-text">0</span><span className="small">exposed with the guard</span></div>
          </div>
          <p className="small"><strong>Try to break it:</strong> pick any filters you like. Views that would let you subtract your way down to fewer than {k} people are blocked, including chains of three or more.</p>
          <h2>Ledger: what has already been shown</h2>
          {log.length === 0 ? <p className="small muted">Nothing shown yet. Press "Try the Marie attack" or pick filters.</p> : (
            <ol className="guard-log" reversed>
              {log.map((a, i) => (
                <li key={log.length - i} className={a.allowed ? "ok" : "blocked"}>
                  <strong>{a.label}</strong> · {a.size} people · {a.allowed ? (a.recorded_as ? `shown, recorded as view ${a.recorded_as}` : "shown") : a.reason === "TOO_SMALL" ? "hidden (too few)" : "blocked (differencing)"}
                </li>
              ))}
            </ol>
          )}
          <p className="small">The guard never sees survey answers. It stores only who was in each group that was shown: <code>(:Answer)-[:INCLUDES]-&gt;(:Member)</code>.</p>
        </section>
      </div>

      <details className="card guard-dev">
        <summary><h2>Put it in front of your own endpoint</h2></summary>
        <p className="small">Before returning any aggregate, send the member IDs of the group (not the values). Serve the number only if <code>allowed</code> is true.</p>
        <pre className="code">{`curl -s -X POST http://127.0.0.1:8765/v1/guard/ledgers -H "Content-Type: application/json" \\
  -d '{"id": "hr-survey", "min_group": 5}'
curl -s -X POST http://127.0.0.1:8765/v1/guard/ledgers/hr-survey/check -H "Content-Type: application/json" \\
  -d '{"members": ["e01","e02","e03","e04","e05","e06"], "label": "Paris"}'
# -> {"allowed": true, "recorded_as": 1, ...}   later: {"allowed": false, "reason": "DIFFERENCING", "exposed": [...]}`}</pre>
        <p className="small muted">What this checks: whether adding and subtracting totals already shown pins down the total of any group under the minimum. It does not cover free-text comments, timing, outside knowledge, or values pinned by their limits (an average of exactly 5.0 on a 1–5 scale means everyone answered 5).</p>
      </details>
    </div>
  );
}
