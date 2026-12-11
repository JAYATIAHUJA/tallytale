import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type ApiErrorBody, type CaseState, type DraftRow, type PublicRow, type Receipt, type Target, type Term } from "../api";
import { Coverage } from "../components/Coverage";
import { CompareStudio } from "../components/CompareStudio";
import { DraftEditor } from "../components/DraftEditor";
import { GraphInspector } from "../components/GraphInspector";
import { HistoryView } from "../components/HistoryView";
import { ProofView, TermExplain } from "../components/ProofView";
import { Witnesses } from "../components/Witnesses";
import { Equation, PossibleDots } from "../components/Plain";
import { Announcer, Drawer, ErrorBox, TruthLabel } from "../components/bits";
import { DECISION_LABEL, binSpan, countText, download, isHold, modeText, n, newRequestId, pretty, rangeText } from "../format";
import { go, type Route } from "../router";

type Tab = "proof" | "compare" | "worlds" | "sandbox" | "history" | "graph";
const TABS: { id: Tab; label: string }[] = [
  { id: "proof", label: "Proof" }, { id: "compare", label: "Compare rules" }, { id: "worlds", label: "Possible populations" },
  { id: "sandbox", label: "Sandbox" }, { id: "history", label: "History" }, { id: "graph", label: "Graph" },
];

const GUIDES: Record<string, { title: string; steps: string[]; next?: string }> = {
  "2": { title: "Scene 2 · Two reviewers, one ledger", steps: [
    "This tab holds reviewer 1's private draft C. Check it: Oregon stays wide.",
    "Open a second reviewer tab, check draft B there and record it.",
    "Come back here. Your preview has expired. Recheck: the signed proof B − A + C now isolates Oregon.",
    "In Sandbox, remove B temporarily to see the dependency. Nothing is written to recorded history."], next: "3" },
  "3": { title: "Scene 3 · Same printed answer, different information", steps: [
    "Reviewer 2's release B (Oregon + Washington) is already recorded. This tab's draft C covers California + Oregon.",
    "Open Compare rules. Nearest 5 and nearest 10 both print 43,775,480.",
    "Nearest 5 leaves 5 possible values for Oregon; nearest 10 leaves 10. The policy floor is 6.",
    "Open Possible populations and type a value for Oregon. Every population is rebuilt and independently checked."], next: "4" },
  "4": { title: "Scene 4 · Five centuries of eclipses", steps: [
    "B and C together force the 1701–1800 count through a five-edge path 2→5→0→4→1→3.",
    "In Sandbox, add the second protected target: B alone forces 1601–1700. Hold the whole batch.",
    "For the original target only, Compare rules on C: nearest 5 gives 5 values, nearest 10 gives 10."] },
};

function sameDraft(a: DraftRow[] | null, b: DraftRow[] | null) { return JSON.stringify(a) === JSON.stringify(b); }

export function Workspace({ caseId, route }: { caseId: string; route: Route }) {
  const [cs, setCs] = useState<CaseState | null>(null);
  const [loadErr, setLoadErr] = useState<ApiErrorBody | null>(null);
  const draftKey = `tt-draft:${caseId}`;
  const [draft, setDraftState] = useState<DraftRow[] | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [checked, setChecked] = useState<{ draft: DraftRow[]; rev: number } | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<(ApiErrorBody & { status: number }) | null>(null);
  const [staleInfo, setStaleInfo] = useState<ApiErrorBody | null>(null);
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState<{ revision: number; replayed: boolean } | null>(null);
  const [recordErr, setRecordErr] = useState<(ApiErrorBody & { status: number }) | null>(null);
  const [tab, setTab] = useState<Tab>((route.query.get("tab") as Tab) || "proof");
  const [targetId, setTargetId] = useState<string>("");
  const [which, setWhich] = useState<"upper" | "lower">("upper");
  const [selTerm, setSelTerm] = useState<Term | null>(null);
  const [selRow, setSelRow] = useState<string | null>(null);
  const [expand, setExpand] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [drawer, setDrawer] = useState<string | null>(null);
  const seq = useRef(0);
  const reqId = useRef<string>("");

  const load = useCallback(async () => {
    try { const c = await api.getCase(caseId); setCs(c); setLoadErr(null); return c; }
    catch (e) { setLoadErr(e instanceof ApiError ? e.body : { error: "NETWORK", message: String(e) }); return null; }
  }, [caseId]);

  useEffect(() => {
    let alive = true;
    load().then((c) => {
      if (!alive || !c) return;
      const saved = sessionStorage.getItem(draftKey);
      const want = route.query.get("draft");
      const init = saved ? JSON.parse(saved) as DraftRow[] : (want && c.drafts[want]) || c.drafts.default ||
        [{ id: "D1", scope: c.scope.id, left: 0, right: c.scope.bins.length, mode: c.policy.allowed_modes[0], exact_value: 0 }];
      setDraftState(init);
      setTargetId(c.targets[0]?.id || "");
      if (route.query.get("check") === "1" && !saved) runPreview(init, c);
    });
    return () => { alive = false; };
  }, [caseId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll the shared ledger so another reviewer's approval shows up as a stale preview.
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 3000);
    const focus = () => load();
    window.addEventListener("focus", focus);
    return () => { clearInterval(id); window.removeEventListener("focus", focus); };
  }, [load]);

  const setDraft = (d: DraftRow[]) => { setDraftState(d); sessionStorage.setItem(draftKey, JSON.stringify(d)); setRecorded(null); setRecordErr(null); };

  const runPreview = useCallback(async (d: DraftRow[], c: CaseState) => {
    const my = ++seq.current;
    if (d.some((r) => !Number.isInteger(r.exact_value) || r.exact_value < 0)) {
      setFailure({ status: 422, error: "INVALID", message: "Every private exact value must be a whole number of zero or more.", errors: d.filter((r) => !Number.isInteger(r.exact_value) || r.exact_value < 0).map((r) => ({ path: `/draft/${d.indexOf(r)}/exact_value`, message: "enter a whole number ≥ 0" })) });
      setReceipt(null); setChecked(null); setPending(false);
      return;
    }
    setPending(true); setFailure(null);
    try {
      const r = await api.preview(caseId, c.revision, d);
      if (my !== seq.current) return; // a newer request superseded this one
      setReceipt(r); setChecked({ draft: d, rev: c.revision }); setStaleInfo(null); reqId.current = "";
      setAnnounce(`Checked at revision ${c.revision}: ${DECISION_LABEL[r.result.decision] || r.result.decision}`);
    } catch (e) {
      if (my !== seq.current) return;
      const body = e instanceof ApiError ? { ...e.body, status: e.status } : { status: 0, error: "NETWORK", message: String(e) };
      if (body.error === "STALE") { setStaleInfo(body); await load(); }
      else { setFailure(body); setReceipt(null); setChecked(null); }
      setAnnounce(`Check failed: ${body.message}`);
    } finally { if (my === seq.current) setPending(false); }
  }, [caseId, load]);

  // Debounced automatic check after an edit. A revision change alone does not recheck: the user must see the stale state.
  const edited = useRef(false);
  useEffect(() => {
    if (!draft || !cs) return;
    if (!edited.current) { edited.current = true; return; }
    const t = setTimeout(() => runPreview(draft, cs), 450);
    return () => clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const unchecked = !!draft && (!checked || !sameDraft(checked.draft, draft));
  const stale = !!receipt && !!cs && cs.revision !== receipt.base_revision && !recorded;
  const res = receipt?.result;
  const tsel = res?.targets.find((t) => t.target === targetId) || res?.targets[0];
  const terms = (which === "upper" ? tsel?.upper_terms : tsel?.lower_terms) || [];
  const changes = useMemo(() => {
    if (!cs || !receipt) return [];
    return cs.ledger.filter((r) => r.rev > receipt.base_revision);
  }, [cs, receipt]);

  async function record() {
    if (!receipt || !draft || !cs || !res?.eligible || unchecked || stale) return;
    if (!reqId.current) reqId.current = newRequestId();
    setRecording(true); setRecordErr(null);
    try {
      const r = await api.approve(caseId, { base_revision: receipt.base_revision, digest: receipt.fingerprint, engine_version: receipt.engine, request_id: reqId.current, draft });
      setRecorded({ revision: r.recorded_revision, replayed: r.replayed });
      setAnnounce(`Recorded as revision ${r.recorded_revision}`);
      await load();
    } catch (e) {
      const body = e instanceof ApiError ? { ...e.body, status: e.status } : { status: 0, error: "NETWORK", message: String(e) };
      if (body.error === "STALE") { setStaleInfo(body); await load(); }
      setRecordErr(body);
      setAnnounce(`Not recorded: ${body.message}`);
    } finally { setRecording(false); }
  }

  if (loadErr) return <div className="page"><ErrorBox title={loadErr.error === "NOT_FOUND" ? "Case not found" : "Could not load case"} message={loadErr.message}
    action={<button className="btn" onClick={() => go("/cases")}>Back to cases</button>} /></div>;
  if (!cs || !draft) return <div className="page"><p className="muted">Opening the case store…</p></div>;

  const guide = GUIDES[route.query.get("guide") || ""];
  const taken = cs.ledger.map((r) => r.id);
  let primary: { label: string; onClick: () => void; disabled?: boolean; kind: string };
  if (recorded) primary = { label: "Start the next draft", kind: "", onClick: () => { setDraft([{ id: (() => { let k = 1; while (taken.includes(`D${k}`)) k++; return `D${k}`; })(), scope: cs.scope.id, left: 0, right: cs.scope.bins.length, mode: cs.policy.allowed_modes[0], exact_value: 0 }]); setReceipt(null); setChecked(null); } };
  else if (stale || staleInfo) primary = { label: `Recheck against revision ${cs.revision}`, kind: "amber", onClick: () => runPreview(draft, cs) };
  else if (unchecked || !receipt) primary = { label: pending ? "Checking…" : "Run the proof", kind: "", onClick: () => runPreview(draft, cs), disabled: pending };
  else if (res?.eligible) primary = { label: recording ? "Recording…" : `Record as revision ${cs.revision + 1}`, kind: "teal", onClick: record, disabled: recording };
  else primary = { label: "Compare safer options", kind: "rust", onClick: () => setTab("compare") };

  return (
    <div className="ws">
      <Announcer message={announce} />
      <header className="ws-head">
        <div className="ws-title">
          <h1>{cs.title}</h1>
          <TruthLabel text={cs.data_label} />
        </div>
        <p className="ws-hint">Edit the draft, then run the proof. The right panel says how much a reader could recover: a safe range, too few values, or the exact number.</p>
        <dl className="chips">
          <div><dt>Data snapshot</dt><dd>{cs.scope.snapshot}</dd></div>
          <div><dt>Published so far</dt><dd>revision {cs.revision} · {cs.ledger.length} {cs.ledger.length === 1 ? "number" : "numbers"}</dd></div>
          <div><dt>Earlier releases</dt><dd className={cs.history_complete ? "" : "hold-text"}>{cs.history_complete ? "all listed" : "NOT all listed"}</dd></div>
          <div><dt>Your plan</dt><dd className={unchecked ? "amber-text" : ""}>{pending ? "checking" : unchecked ? "edited, not checked" : stale ? "expired" : "checked"}</dd></div>
          <div><dt>Rule</dt><dd>at least {cs.policy.min_values} possible values</dd></div>
        </dl>
        <div className="row gap wrap small">
          <button className="btn ghost small" onClick={() => window.open(`#/case/${caseId}?draft=${cs.drafts.second_reviewer ? "second_reviewer" : "default"}${guide ? "&guide=" + route.query.get("guide") : ""}`, "_blank", "noopener")}>Open a second reviewer tab</button>
          <button className="btn ghost small" onClick={() => setDrawer("about")}>About this case</button>
          <span className="muted">Each tab keeps its own private draft. The recorded ledger is shared.</span>
        </div>
      </header>
      {guide && (
        <aside className="guide" aria-label="Guided demo">
          <strong>{guide.title}</strong>
          <ol>{guide.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <div className="row gap">
            <button className="btn ghost small" onClick={() => go("/drills")}>Back to the table checks</button>
            {guide.next && <button className="btn ghost small" onClick={() => go(`/drills?scene=${guide.next}`)}>Next scene</button>}
          </div>
        </aside>
      )}
      {(stale || staleInfo) && !recorded && (
        <div className="stale-banner" role="alert">
          <strong>This preview has expired.</strong> It was checked at revision {receipt?.base_revision ?? staleInfo?.current_revision}; the shared ledger is now at revision {cs.revision}.
          {changes.length > 0 && <> Changed since: {changes.map((r) => <span key={r.id} className="chg"><code>{r.id}</code> {binSpan(cs.scope.bins, r.left, r.right)} = {n(r.display)} (r{r.rev})</span>)}</>}
          {changes.length === 0 && staleInfo?.changes?.releases?.length ? <> Changed since: {staleInfo.changes.releases.map((r) => `revision ${r.rev} (${r.kind})`).join(", ")}</> : null}
          <button className="btn amber small" onClick={() => runPreview(draft, cs)}>Recheck now</button>
        </div>
      )}
      <div className="ws-main">
        <section className="ws-left" aria-label="Reporting intervals">
          <div className="section-head">
            <h2>What a reader sees</h2>
            {cs.scope.bins.length > 12 && <button className="btn ghost small" onClick={() => setExpand(!expand)} aria-pressed={expand}>{expand ? "Collapse uninvolved bins" : `Show all ${cs.scope.bins.length} bins`}</button>}
          </div>
          <Coverage bins={cs.scope.bins} ledger={cs.ledger} draft={draft} proposed={unchecked ? null : receipt?.proposed ?? null} targets={cs.targets}
                    selectedTarget={tsel?.target || targetId} highlight={unchecked ? [] : terms} removed={[]} expand={expand}
                    onSelectRow={(id) => { setSelRow(id); setDrawer("row:" + id); }} selectedRow={selRow} />
          <h2 className="mt">What you plan to publish <span className="muted small">(private draft, this tab only)</span></h2>
          <DraftEditor scope={cs.scope} policy={cs.policy} draft={draft} onChange={setDraft} takenIds={taken} />
        </section>
        <aside className="ws-right" aria-label="Decision">
          <DecisionPanel cs={cs} receipt={receipt} unchecked={unchecked} pending={pending} stale={stale || !!staleInfo} failure={failure}
                         targetId={tsel?.target || targetId} setTargetId={setTargetId} recorded={recorded} recordErr={recordErr} />
          <button className={`btn primary ${primary.kind}`} onClick={primary.onClick} disabled={primary.disabled}>{primary.label}</button>
          {recorded && (
            <div className="row gap wrap">
              <button className="btn ghost small" onClick={async () => { try { download(`${caseId}-r${recorded.revision}-public.json`, await api.exportJson(caseId, recorded.revision)); } catch (e) { setRecordErr({ status: 500, error: "EXPORT_FAILED", message: (e as Error).message + " The approval is unaffected; retry." }); } }}>Download public file</button>
              <button className="btn ghost small" onClick={() => setTab("history")}>See history</button>
            </div>
          )}
          {recordErr?.status === 0 && <button className="btn ghost small" onClick={record}>Retry safely (same request ID)</button>}
        </aside>
      </div>
      <section className="inspector" aria-label="Inspector">
        <div className="tabs" role="tablist" aria-label="Inspector views">
          {TABS.map((t) => (
            <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} className={`tab ${tab === t.id ? "on" : ""}`}
                    onClick={() => setTab(t.id)} onKeyDown={(e) => {
                      const i = TABS.findIndex((x) => x.id === tab);
                      if (e.key === "ArrowRight") { const nx = TABS[(i + 1) % TABS.length].id; setTab(nx); document.getElementById(`tab-${nx}`)?.focus(); }
                      if (e.key === "ArrowLeft") { const nx = TABS[(i + TABS.length - 1) % TABS.length].id; setTab(nx); document.getElementById(`tab-${nx}`)?.focus(); }
                    }}>{t.label}</button>
          ))}
        </div>
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="panel">
          {tab === "proof" && (
            <ProofTab cs={cs} receipt={unchecked ? null : receipt} tsel={unchecked ? undefined : tsel} which={which} setWhich={setWhich} terms={terms}
                      selTerm={selTerm} setSelTerm={setSelTerm} openSource={(id) => setDrawer("row:" + id)} />
          )}
          {tab === "compare" && <CompareStudio caseId={caseId} baseRevision={cs.revision} draft={draft} bins={cs.scope.bins}
                                               onUse={(row, mode) => setDraft(draft.map((r) => (r.id === row ? { ...r, mode } : r)))} />}
          {tab === "worlds" && (tsel && !unchecked && receipt ? <Witnesses caseId={caseId} baseRevision={receipt.base_revision} draft={draft} bins={cs.scope.bins} t={tsel} unit={cs.scope.unit} />
            : <p className="muted">Run the proof first. Possible populations are built from the checked public facts.</p>)}
          {tab === "sandbox" && <SandboxTab cs={cs} draft={draft} onRecorded={load} />}
          {tab === "history" && <HistoryView caseId={caseId} bins={cs.scope.bins} revision={cs.revision} />}
          {tab === "graph" && <GraphInspector caseId={caseId} revision={cs.revision} path={unchecked ? [] : terms} />}
        </div>
      </section>
      <Drawer open={!!drawer} title={drawer === "about" ? "About this case" : `Source ${drawer?.slice(4)}`} onClose={() => setDrawer(null)}>
        {drawer === "about" && (
          <div>
            <p>{cs.purpose}</p>
            <p className="small">{cs.notes}</p>
            <dl className="kv"><dt>Scope</dt><dd>{cs.scope.id} · {cs.scope.universe} · {cs.scope.measure} ({cs.scope.unit})</dd>
              <dt>Bins</dt><dd>{cs.scope.bins.length}</dd><dt>Targets</dt><dd>{cs.targets.map((t) => `${t.id} [${t.left}, ${t.right})`).join(", ")}</dd>
              <dt>Created</dt><dd>{cs.created}</dd><dt>Engine</dt><dd>{cs.engine}</dd><dt>Case file</dt><dd><code>workspace/cases/{cs.id}.rl</code></dd></dl>
            <button className="btn ghost small" onClick={() => go("/sources")}>Sources and methodology</button>
          </div>
        )}
        {drawer?.startsWith("row:") && <SourceDetail cs={cs} id={drawer.slice(4)} draft={draft} />}
      </Drawer>
    </div>
  );
}

function SourceDetail({ cs, id, draft }: { cs: CaseState; id: string; draft: DraftRow[] }) {
  const row = cs.ledger.find((r) => r.id === id);
  const d = draft.find((r) => r.id === id);
  const meta = cs.row_meta[id] || {};
  if (!row && !d) return <p>No such row.</p>;
  return (
    <div>
      <TruthLabel text={row?.label || meta.label || "Private draft"} />
      <dl className="kv">
        <dt>Covers</dt><dd>{binSpan(cs.scope.bins, (row || d)!.left, (row || d)!.right)} · boundaries [{(row || d)!.left}, {(row || d)!.right})</dd>
        {row && <><dt>Published</dt><dd>{row.mode === "below" ? "fewer than " : ""}{n(row.display)} ({modeText(row.mode)})</dd><dt>Recorded</dt><dd>revision {row.rev}</dd></>}
        {d && !row && <><dt>Status</dt><dd>Private draft in this tab; publish as {modeText(d.mode)}</dd></>}
        <dt>Source locator</dt><dd>{row?.locator || meta.locator || "—"}</dd>
      </dl>
      {(row?.locator || meta.locator || "").includes("Census") && <p className="small">Original published table: <a href="https://www2.census.gov/programs-surveys/decennial/2020/data/apportionment/apportionment-2020-table02.xlsx" target="_blank" rel="noreferrer">Census 2020 Table 2 (xlsx)</a>. See Sources for the pinned snapshot and checksums.</p>}
      {(row?.locator || meta.locator || "").includes("SEcat5") && <p className="small">Original pages: NASA Five Millennium Catalog (SEcat5). Eclipse Predictions by Fred Espenak (NASA's GSFC)</p>}
    </div>
  );
}

function DecisionPanel({ cs, receipt, unchecked, pending, stale, failure, targetId, setTargetId, recorded, recordErr }: {
  cs: CaseState; receipt: Receipt | null; unchecked: boolean; pending: boolean; stale: boolean; failure: (ApiErrorBody & { status: number }) | null;
  targetId: string; setTargetId: (s: string) => void; recorded: { revision: number; replayed: boolean } | null; recordErr: (ApiErrorBody & { status: number }) | null;
}) {
  const res = receipt?.result;
  const t = res?.targets.find((x) => x.target === targetId) || res?.targets[0];
  let state = "empty";
  if (failure) state = "failed";
  else if (pending && !receipt) state = "pending";
  else if (recorded) state = "recorded";
  else if (unchecked) state = "unchecked";
  else if (stale) state = "stale";
  else if (res) state = res.eligible ? "eligible" : "held";
  return (
    <div className={`decision state-${state}`}>
      {cs.targets.length > 1 && (
        <div className="row gap wrap target-pick" role="group" aria-label="Protected target">
          {cs.targets.map((x) => {
            const tr = res?.targets.find((r) => r.target === x.id);
            return <button key={x.id} className={`chip ${x.id === (t?.target || targetId) ? "on" : ""} ${tr && tr.status !== "ELIGIBLE" ? "hold" : ""}`} aria-pressed={x.id === (t?.target || targetId)} onClick={() => setTargetId(x.id)}>{pretty(x.id)}</button>;
          })}
        </div>
      )}
      <div className="decision-kicker">{state === "recorded" ? "Recorded" : state === "unchecked" ? "Unchecked edit" : state === "stale" ? "Expired preview" : state === "pending" ? "Checking" : state === "failed" ? "Cannot check" : state === "empty" ? "Not checked yet" : "Decision"}</div>
      {failure && <ErrorBox title={DECISION_LABEL[failure.error] || failure.error} message={failure.message} errors={failure.errors} action={<p className="small">Fix the highlighted field and the check reruns automatically.</p>} />}
      {state === "recorded" && recorded && <p className="big-decision ok-text">Recorded as revision {recorded.revision}{recorded.replayed ? " (already recorded; replayed)" : ""}</p>}
      {res && !failure && state !== "recorded" && (
        <>
          <p className={`big-decision ${state === "unchecked" || state === "stale" ? "dim" : res.eligible ? "ok-text" : "hold-text"}`}>{DECISION_LABEL[res.decision] || res.decision}</p>
          {(state === "unchecked" || state === "stale") && <p className="small amber-text">{state === "unchecked" ? "The draft changed since this result. It is shown faded until rechecked." : "Another release changed the ledger. This result no longer applies."}</p>}
          {t && (
            <div className={`result ${state === "unchecked" || state === "stale" ? "dim" : ""}`}>
              <div className="result-label">{pretty(t.target)}{binSpan(cs.scope.bins, t.left, t.right) !== pretty(t.target) && <> · {binSpan(cs.scope.bins, t.left, t.right)}</>}</div>
              <div className="result-big">{t.proposed.state === "unbounded" ? <>≥ {n(t.proposed.lower)}</> : t.proposed.state === "exact" ? n(t.proposed.lower) : <>{n(t.proposed.lower)}<span className="dash">–</span>{n(t.proposed.upper)}</>}</div>
              {t.proposed.state === "unbounded" && <div className="hold-text">No upper limit from these reports</div>}
              <div className="result-sub">{countText(t.proposed)} a reader cannot rule out</div>
              <PossibleDots range={t.proposed} floor={cs.policy.min_values} unit={cs.scope.unit} />
              {t.upper_terms && t.proposed.upper !== null && t.proposed.state === "exact" && <Equation terms={t.upper_terms} bound={t.proposed.upper} exact />}
              <div className="before-after"><span>Before this batch: <strong>{rangeText(t.baseline)}</strong></span><span>After: <strong>{rangeText(t.proposed)}</strong></span></div>
              <p className="why">{why(t, cs)}</p>
            </div>
          )}
          {res.decision === "INCONSISTENT_DRAFT" && <p className="hold-text">The private exact values contradict recorded history through {res.private_conflict?.sources.join(", ")}. Check the exact value you typed; no rounding can fix an impossible submission.</p>}
          {res.decision === "INCONSISTENT_HISTORY" && <p className="hold-text">Recorded rows {res.conflict?.sources.join(" and ")} cannot all be true (cycle total {n(res.conflict?.total)}). Nothing can be recorded until the history is corrected.</p>}
          {res.decision === "INCOMPLETE" && <p className="hold-text">The case does not declare a complete history. Unknown context cannot pass.</p>}
        </>
      )}
      {state === "empty" && <p className="muted">Run the proof to see what a reader could infer about {pretty(cs.targets[0]?.id || "the target")} if this draft were published.</p>}
      {recordErr && recordErr.error !== "STALE" && <ErrorBox title={recordErr.error === "HELD" ? "Not recorded: held" : recordErr.status === 0 ? "Connection lost while recording" : "Not recorded"} message={recordErr.message} />}
    </div>
  );
}

function why(t: Receipt["result"]["targets"][number], cs: CaseState): string {
  const rows = (ids: string[]) => ids.map((i) => i).join(", ");
  if (t.status === "ALREADY_EXPOSED") return `Recorded rows ${rows(t.depends_on)} already determine this count. Removing a past publication in a sandbox cannot undo real-world disclosure.`;
  if (t.status === "EXACT") return `Draft ${t.changed_by.length > 1 ? "rows " + rows(t.changed_by) + " combine" : rows(t.changed_by) + " combines"} with recorded ${rows(t.depends_on)} to pin a single value. See the Proof tab for the signed steps.`;
  if (t.status === "NARROW") return `Only ${n(t.proposed.count)} values remain; the declared floor is ${cs.policy.min_values}. A coarser rule may help: try Compare rules.`;
  if (t.status === "BASELINE_NARROW") return `Even before this batch only ${n(t.baseline.count)} values remained, below the floor of ${cs.policy.min_values}.`;
  if (t.status === "UNBOUNDED") return "No combination of these reports caps this count from above. The demo policy holds unbounded results conservatively.";
  if (t.changed_by.length) return `The draft narrows the range via ${rows(t.changed_by)} but at least ${cs.policy.min_values} values remain.`;
  return `The draft does not tighten this target. At least ${cs.policy.min_values} values remain.`;
}

function ProofTab({ cs, receipt, tsel, which, setWhich, terms, selTerm, setSelTerm, openSource }: {
  cs: CaseState; receipt: Receipt | null; tsel: Receipt["result"]["targets"][number] | undefined; which: "upper" | "lower"; setWhich: (w: "upper" | "lower") => void;
  terms: Term[]; selTerm: Term | null; setSelTerm: (t: Term | null) => void; openSource: (id: string) => void;
}) {
  if (!receipt) return <p className="muted">Run the proof to see the arithmetic receipt. Edits fade the previous proof until rechecked.</p>;
  const res = receipt.result;
  if (res.decision === "INCONSISTENT_HISTORY" && res.conflict) {
    return (
      <div><h3>Contradiction cycle</h3><p>These recorded steps form a loop whose total is {n(res.conflict.total)}, below zero, so they cannot all be true.</p>
        <ul>{res.conflict.edges.map((e) => <li key={e.edge_id}><code>{e.src}</code> {e.kind === "nonneg" ? "nonnegativity" : `${e.sign}${n(Math.abs(e.weight))}`} ({e.from} → {e.to})</li>)}</ul></div>
    );
  }
  if (!tsel) return <p className="muted">No target result for this check ({res.decision}).</p>;
  const bound = which === "upper" ? tsel.proposed.upper : tsel.proposed.lower;
  return (
    <div className="proof-tab">
      <div className="row gap wrap">
        <div role="group" aria-label="Which limit" className="seg-control">
          <button aria-pressed={which === "upper"} className={which === "upper" ? "on" : ""} onClick={() => { setWhich("upper"); setSelTerm(null); }}>Upper limit</button>
          <button aria-pressed={which === "lower"} className={which === "lower" ? "on" : ""} onClick={() => { setWhich("lower"); setSelTerm(null); }}>Lower limit</button>
        </div>
        <span className="small muted">{tsel.proposed.state === "exact" ? "Both limits meet: the value is determined." : "The two limits follow different paths through the reports."}
          {tsel.uses_nonnegativity ? " Nonnegativity contributes." : ""} Paths verified: {Object.values(tsel.path_checks).every((c) => c.ok) ? "yes" : "NO"}.</span>
      </div>
      {which === "upper" && tsel.proposed.upper === null ? (
        <p className="hold-text">No upper limit from these reports: no chain of reports leads from the target's left edge to its right edge.</p>
      ) : (
        <ProofView bins={cs.scope.bins} terms={terms} which={which} target={tsel} bound={bound as number} selected={selTerm?.edge_id || null} onSelect={setSelTerm} animate />
      )}
      {selTerm && <TermExplain t={selTerm} which={which} bins={cs.scope.bins} />}
      {selTerm && selTerm.kind !== "nonneg" && <button className="btn ghost small" onClick={() => openSource(selTerm.src)}>Open source row {selTerm.src}</button>}
      <p className="small muted">Graph read: {res.graph?.edge_rows_read} LIMIT relationships and {res.graph?.fact_rows_read} rows returned by Relate in {res.graph?.read_ms} ms; solved in {res.graph?.solve_ms} ms.</p>
      <details className="small"><summary>Warnings and limits</summary><ul>{receipt.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>
    </div>
  );
}

function SandboxTab({ cs, draft, onRecorded }: { cs: CaseState; draft: DraftRow[]; onRecorded: () => void }) {
  const [remove, setRemove] = useState<string[]>([]);
  const [facts, setFacts] = useState<PublicRow[]>([]);
  const [extraTarget, setExtraTarget] = useState(false);
  const [useDraft, setUseDraft] = useState(true);
  const [r, setR] = useState<Receipt | null>(null);
  const [err, setErr] = useState<ApiErrorBody | null>(null);
  const [form, setForm] = useState({ left: 0, right: Math.min(1, cs.scope.bins.length), mode: "below" as PublicRow["mode"], display: 5 });
  const [tid, setTid] = useState("");
  const [msg, setMsg] = useState("");
  const targets: Target[] | undefined = extraTarget && cs.second_target && !cs.targets.some((t) => t.id === cs.second_target!.id) ? [...cs.targets, cs.second_target] : undefined;
  async function run() {
    setErr(null);
    try { setR(await api.sandbox(cs.id, { base_revision: cs.revision, draft: useDraft ? draft : [], remove, add_facts: facts, targets })); }
    catch (e) { setErr(e instanceof ApiError ? e.body : { error: "NETWORK", message: String(e) }); setR(null); }
  }
  useEffect(() => { setR(null); }, [remove, facts, extraTarget, useDraft]);
  const t = r?.result.targets.find((x) => x.target === tid) || r?.result.targets[0];
  async function makePermanent() {
    if (!cs.second_target) return;
    try {
      await fetch(`/v1/cases/${cs.id}/settings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ base_revision: cs.revision, request_id: newRequestId(), targets: [...cs.targets, cs.second_target], note: `Protect ${cs.second_target.id}` }) }).then(async (x) => { if (!x.ok) throw new Error((await x.json()).message); });
      setMsg(`Recorded a settings revision protecting ${cs.second_target.id}. Earlier previews are now stale.`); onRecorded();
    } catch (e) { setMsg(String((e as Error).message)); }
  }
  return (
    <section className="sandbox" aria-label="Sandbox">
      <p className="sandbox-note">Sandbox: every change here is staged in a transaction and rolled back. Nothing is written to recorded history. Removing a past publication here cannot undo real-world disclosure.</p>
      <div className="sandbox-grid">
        <fieldset>
          <legend>Temporarily remove recorded rows</legend>
          {cs.ledger.length === 0 && <p className="muted small">No recorded rows.</p>}
          {cs.ledger.map((row) => (
            <label key={row.id} className="check"><input type="checkbox" checked={remove.includes(row.id)} onChange={(e) => setRemove(e.target.checked ? [...remove, row.id] : remove.filter((x) => x !== row.id))} />
              <code>{row.id}</code> {binSpan(cs.scope.bins, row.left, row.right)} = {n(row.display)}</label>
          ))}
        </fieldset>
        <fieldset>
          <legend>What if another total were public?</legend>
          <div className="row gap wrap">
            <label>From <select value={form.left} onChange={(e) => setForm({ ...form, left: Number(e.target.value), right: Math.max(form.right, Number(e.target.value) + 1) })}>{cs.scope.bins.map((b, i) => <option key={i} value={i}>{pretty(b)}</option>)}</select></label>
            <label>through <select value={form.right - 1} onChange={(e) => setForm({ ...form, right: Number(e.target.value) + 1 })}>{cs.scope.bins.map((b, i) => <option key={i} value={i} disabled={i < form.left}>{pretty(b)}</option>)}</select></label>
            <label>is <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as PublicRow["mode"] })}><option value="below">fewer than</option><option value="exact">exactly</option><option value="nearest5">≈ (nearest 5)</option><option value="nearest10">≈ (nearest 10)</option></select></label>
            <input aria-label="Clue value" type="number" min={0} className="num-input" value={form.display} onChange={(e) => setForm({ ...form, display: Number(e.target.value) })} />
            <button className="btn ghost small" onClick={() => { let k = facts.length + 1; while ([...cs.ledger.map((x) => x.id), ...draft.map((d) => d.id), ...facts.map((f) => f.id)].includes(`Clue${k}`)) k++; setFacts([...facts, { id: `Clue${k}`, scope: cs.scope.id, ...form }]); }}>Add clue</button>
          </div>
          {facts.map((f) => <div key={f.id} className="small"><code>{f.id}</code> {binSpan(cs.scope.bins, f.left, f.right)} {modeText(f.mode)} {n(f.display)} <button className="linkish" onClick={() => setFacts(facts.filter((x) => x.id !== f.id))}>remove</button></div>)}
        </fieldset>
        <fieldset>
          <legend>Options</legend>
          <label className="check"><input type="checkbox" checked={useDraft} onChange={(e) => setUseDraft(e.target.checked)} /> Include this tab's draft</label>
          {cs.second_target && !cs.targets.some((t2) => t2.id === cs.second_target!.id) && (
            <>
              <label className="check"><input type="checkbox" checked={extraTarget} onChange={(e) => setExtraTarget(e.target.checked)} /> Also protect {pretty(cs.second_target.id)}</label>
              <button className="btn ghost small" onClick={makePermanent}>Record {pretty(cs.second_target.id)} as protected (new revision)</button>
            </>
          )}
          {msg && <p className="small">{msg}</p>}
        </fieldset>
      </div>
      <div className="row gap">
        <button className="btn" onClick={run}>Run sandbox check</button>
        <button className="btn ghost" onClick={() => { setRemove([]); setFacts([]); setExtraTarget(false); setUseDraft(true); setR(null); }}>Reset sandbox</button>
      </div>
      {err && <ErrorBox title={err.error} message={err.message} errors={err.errors} />}
      {r && (
        <div className="sandbox-result">
          <p><span className="lbl lbl-sandbox">Sandbox result</span> <strong className={r.result.eligible ? "ok-text" : "hold-text"}>{DECISION_LABEL[r.result.decision] || r.result.decision}</strong></p>
          <ul className="target-list">
            {r.result.targets.map((x) => (
              <li key={x.target}><button className={`chip ${x.target === t?.target ? "on" : ""} ${x.status !== "ELIGIBLE" ? "hold" : ""}`} onClick={() => setTid(x.target)}>{pretty(x.target)}</button> {rangeText(x.proposed)} · {countText(x.proposed)} · <span className={x.status === "ELIGIBLE" ? "ok-text" : "hold-text"}>{x.status_text}</span></li>
            ))}
          </ul>
          {t && t.upper_terms && <ProofView bins={cs.scope.bins} terms={t.upper_terms} which="upper" target={t} bound={t.proposed.upper as number} selected={null} onSelect={() => {}} animate={false} />}
          {t && <Witnesses caseId={cs.id} baseRevision={cs.revision} draft={useDraft ? draft : []} bins={cs.scope.bins} t={t} remove={remove} addFacts={facts} unit={cs.scope.unit} targets={targets} />}
          {isHold(r.result.decision) && <p className="small muted">Sandbox results are never approvable.</p>}
        </div>
      )}
    </section>
  );
}
