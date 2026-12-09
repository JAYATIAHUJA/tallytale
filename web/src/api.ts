// Typed contracts for the /v1 API. Mirrors tallytale/service.py responses.
export type Mode = "exact" | "nearest5" | "nearest10" | "below";
export interface Scope { id: string; snapshot: string; universe: string; measure: string; unit: string; bins: string[] }
export interface Policy { id: string; min_values: number; allowed_modes: Mode[] }
export interface Target { id: string; left: number; right: number }
export interface LedgerRow { id: string; left: number; right: number; mode: Mode; display: number; rev: number; label: string; locator: string; kind: string; staged?: boolean }
export interface DraftRow { id: string; scope: string; left: number; right: number; mode: Mode; exact_value: number }
export interface PublicRow { id: string; scope: string; left: number; right: number; mode: Mode; display: number }
export interface CaseState {
  id: string; title: string; kind: string; purpose: string; template: string; data_label: string; created: string;
  benchmark: string; notes: string; revision: number; scope: Scope; policy: Policy; targets: Target[];
  history_complete: boolean; ledger: LedgerRow[]; drafts: Record<string, DraftRow[]>;
  row_meta: Record<string, { label?: string; locator?: string }>; second_target: Target | null; held_out: string | null; engine: string;
}
export interface Range { lower: number; upper: number | null; state: "exact" | "range" | "unbounded"; count: number | null; text: string }
export interface Term {
  edge_id: string; src: string; from: number; to: number; weight: number; kind: "upper" | "lower" | "nonneg" | "pin";
  revision: number; staged: boolean; sign: string; bound: string; why: string;
  row_left?: number; row_right?: number; mode?: Mode; display?: number; label?: string; locator?: string; fact_text?: string;
}
export interface Check { check: string; ok: boolean; detail: string }
export interface Witness { value: number; population: number[] | null; verified: boolean; checks_run: number; failed_checks: Check[]; label: string }
export interface TargetResult {
  target: string; left: number; right: number; baseline: Range; proposed: Range; status: string; status_text: string;
  failed_conditions: string[]; upper_terms: Term[] | null; lower_terms: Term[]; uses_nonnegativity: boolean;
  changed_by: string[]; depends_on: string[]; path_checks: Record<string, { ok: boolean; detail: string }>;
  witnesses: Witness[]; verified: boolean;
}
export interface EvalResult {
  engine: string; decision: string; decision_text: string; eligible: boolean; policy: { id: string; min_values: number };
  targets: TargetResult[]; conflict: { edges: Term[]; total: number; sources: string[] } | null;
  private_conflict: { sources: string[]; edges: { src: string; kind: string; from: number; to: number }[] } | null;
  graph?: { edge_rows_read: number; fact_rows_read: number; read_ms: number; solve_ms: number; query: string };
}
export interface ProposedRow { id: string; left: number; right: number; mode: Mode; display: number; implied: [number, number]; text: string }
export interface Receipt {
  kind: string; case: string; base_revision: number; fingerprint: string; engine: string; policy_version: string; scope: string;
  proposed: ProposedRow[]; result: EvalResult; warnings: string[];
  sandbox?: boolean; removed?: string[]; added?: PublicRow[]; approvable?: boolean; note?: string;
}
export interface CompareOption { mode: Mode; display: number; implied: [number, number]; text: string; result: EvalResult; requires_confirmation: boolean }
export interface Comparison { row: string; options: CompareOption[]; finest_passing: Mode | null; explanation: string }
export interface Changes { rows: { id: string; left: number; right: number; mode: Mode; display: number; rev: number }[]; releases: { rev: number; kind: string; created: string; note: string }[] }
export interface Release { revision: number; kind: string; created: string; note: string; policy: Policy; targets: Target[]; history_complete: boolean; rows_added: (PublicRow & { label: string; locator: string })[]; decision: string | null }
export interface ApiErrorBody { error: string; message: string; errors?: { path: string; message: string }[]; changes?: Changes; result?: EvalResult; current_revision?: number }

export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody) { super(body.message || body.error); }
}

async function req<T>(method: string, url: string, body?: unknown, raw?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined || raw !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { error: "NETWORK", message: "The local Tallytale service is not reachable. Is `python tasks.py start` still running?" });
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: "BAD_RESPONSE", message: text.slice(0, 200) }; }
  if (!res.ok) throw new ApiError(res.status, data as ApiErrorBody);
  return data as T;
}

export const api = {
  library: () => req<{ templates: { name: string; live_case: string | null }[]; cases: CaseSummary[] }>("GET", "/v1/library"),
  fresh: (name: string) => req<CaseState>("POST", `/v1/library/${name}/fresh`),
  createCase: (raw: string) => req<CaseState>("POST", "/v1/cases", undefined, raw),
  getCase: (id: string) => req<CaseState>("GET", `/v1/cases/${id}`),
  preview: (id: string, base_revision: number, draft: DraftRow[]) => req<Receipt>("POST", `/v1/cases/${id}/preview`, { base_revision, draft }),
  compare: (id: string, base_revision: number, draft: DraftRow[], row?: string) => req<{ comparisons: Comparison[] }>("POST", `/v1/cases/${id}/compare`, row ? { base_revision, draft, row } : { base_revision, draft }),
  sandbox: (id: string, body: { base_revision: number; draft?: DraftRow[]; remove?: string[]; add_facts?: PublicRow[]; targets?: Target[] }) => req<Receipt>("POST", `/v1/cases/${id}/sandbox`, body),
  witness: (id: string, body: { base_revision: number; draft: DraftRow[]; target: string; value: number; remove?: string[]; add_facts?: PublicRow[]; targets?: Target[] }) =>
    req<{ feasible: boolean; population: number[] | null; verified?: boolean; checks?: Check[]; detail?: string; value: number }>("POST", `/v1/cases/${id}/witness`, body),
  approve: (id: string, body: { base_revision: number; digest: string; engine_version: string; request_id: string; draft: DraftRow[] }) =>
    req<{ recorded_revision: number; replayed: boolean; receipt: Receipt; export_url: string }>("POST", `/v1/cases/${id}/approve`, body),
  history: (id: string) => req<{ releases: Release[] }>("GET", `/v1/cases/${id}/history`),
  proof: (id: string, rev: number) => req<{ stored: { receipt?: Receipt } | null; recomputed: EvalResult; reproduced: boolean | null }>("GET", `/v1/cases/${id}/proof/${rev}`),
  exportUrl: (id: string, rev: number) => `/v1/cases/${id}/export/${rev}`,
  exportJson: (id: string, rev: number) => req<{ scope: string; rows: { left: number; right: number; mode: Mode; display: number }[] }>("GET", `/v1/cases/${id}/export/${rev}`),
  reproduce: (id: string, revision: number, exp: unknown) => req<{ reproduced: boolean; public_bounds: { target: string; lower: number; upper: number | null }[]; recorded_bounds: { target: string; lower: number; upper: number | null }[] }>("POST", `/v1/cases/${id}/reproduce`, { revision, export: exp }),
  graph: (id: string) => req<GraphSnapshot>("GET", `/v1/cases/${id}/graph`),
  sources: () => req<SourcesInfo>("GET", "/v1/sources"),
  benchmarks: () => req<{ windows_cached: WindowsRun | null }>("GET", "/v1/benchmarks"),
  runBench: <T,>(name: string) => req<T>("POST", `/v1/benchmarks/${name}/run`),
};

export interface CaseSummary { id: string; title: string; kind: string; purpose: string; template: string; data_label: string; created: string; revision: number; scope_id: string; bins: number; targets: number; rows: number; error?: string }
export interface GraphSnapshot { revision: number; file: string; edges: { id: string; u: number; v: number; w: number; src: string; kind: string; rev: number }[]; rows: LedgerRow[]; boundaries: { i: number; before: string; after: string }[]; node_counts: { label: string; n: number }[]; relationship_counts: { type: string; n: number }[]; queries: Record<string, string>; elapsed_ms: number }
export interface SourcesInfo { manifest: { snapshot_version: string; parser_version: string; sources: Record<string, unknown>[] }; hash_ok: Record<string, boolean>; cross_check: Record<string, boolean | number>; census: { area: string; population: number; kind: string; cell: string; row_label: string }[]; nasa: { period: string; all_eclipses: number; url: string; locator: string }[]; nasa_acknowledgment: string }
export interface WindowResult { index: number; states: string[]; aggregates: Record<string, number>; decision: string; derived: number | null; lower: number | null; upper: number | null; official: number; official_cell: string; pass: boolean; ms: number; error: string | null }
export interface WindowsRun { engine: string; input_digest: string; run_at: string; count: number; passed: number; failed: number; total_ms: number; label: string; results: WindowResult[] }
