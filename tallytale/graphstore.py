"""Relate-backed case store. One owner thread per .rl file holds the only
connection; every command arrives through a bounded queue."""
from __future__ import annotations

import json
import queue
import threading
import time
from concurrent.futures import Future
from datetime import datetime, timezone
from pathlib import Path

import relate

from .solver import Edge, compile_fact, nonneg_edges
from .transform import band

NONNEG_SEQ = 1_000_000_000
STAGED_SEQ = 100_000
NO_BATCH = "-"  # matches no row: committed rows carry batch "", staged rows a named batch


class Unavailable(Exception):
    pass


class GraphError(Exception):
    """A live graph query failed; this must block approval."""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Owner:
    def __init__(self, path: Path, queue_size: int = 32, read_only: bool = False):
        self.path = Path(path)
        self.read_only = read_only
        self.q: queue.Queue = queue.Queue(maxsize=queue_size)
        self._ready = threading.Event()
        self._open_error: BaseException | None = None
        self._thread = threading.Thread(target=self._run, name=f"relate-owner:{self.path.name}", daemon=True)
        self._thread.start()
        self._ready.wait(30)
        if self._open_error:
            raise GraphError(f"could not open {self.path.name}: {self._open_error}")

    def _run(self):
        try:
            conn = relate.connect(str(self.path), read_only=self.read_only)
            if not self.read_only:
                conn.autocommit = False
        except BaseException as e:  # noqa: BLE001
            self._open_error = e
            self._ready.set()
            return
        self._ready.set()
        while True:
            item = self.q.get()
            if item is None:
                break
            fn, fut = item
            if not fut.set_running_or_notify_cancel():
                continue
            try:
                fut.set_result(fn(conn))
            except BaseException as e:  # noqa: BLE001
                try:
                    conn.rollback()
                except Exception:  # noqa: BLE001
                    pass
                fut.set_exception(e)
        conn.close()

    def call(self, fn, timeout: float = 60):
        fut: Future = Future()
        try:
            self.q.put_nowait((fn, fut))
        except queue.Full:
            raise Unavailable("graph worker queue is full; retry shortly") from None
        return fut.result(timeout)

    def close(self):
        if self._thread.is_alive():
            self.q.put(None)
            self._thread.join(30)


def q(conn, cypher: str, params: dict | None = None) -> list[dict]:
    try:
        return conn.execute(cypher, params or {}).fetchall()
    except relate.Error as e:
        raise GraphError(f"graph query failed: {e}") from e


SCHEMA = [
    "CREATE CONSTRAINT case_id IF NOT EXISTS FOR (c:Case) REQUIRE c.id IS UNIQUE",
    "CREATE CONSTRAINT row_id IF NOT EXISTS FOR (r:Row) REQUIRE r.id IS UNIQUE",
    "CREATE CONSTRAINT decision_req IF NOT EXISTS FOR (d:Decision) REQUIRE d.request_id IS UNIQUE",
    "CREATE CONSTRAINT release_rev IF NOT EXISTS FOR (r:Release) REQUIRE r.rev IS UNIQUE",
    "CREATE CONSTRAINT boundary_i IF NOT EXISTS FOR (b:Boundary) REQUIRE b.i IS UNIQUE",
]

EDGE_READ = (
    "MATCH (u:Boundary)-[r:LIMIT]->(v:Boundary) "
    "WHERE ((r.staged = false AND r.rev <= $rev) OR r.batch = $batch) AND NOT r.src IN $exclude "
    "RETURN r.id AS id, u.i AS u, v.i AS v, r.w AS w, r.src AS src, r.kind AS kind, "
    "r.rev AS rev, r.staged AS staged, r.priv AS priv ORDER BY r.seq"
)
FACT_READ = (
    "MATCH (row:Row) WHERE ((row.staged = false AND row.rev <= $rev) OR row.batch = $batch) AND NOT row.id IN $exclude "
    "RETURN row.id AS id, row.left AS left, row.right AS right, row.mode AS mode, row.display AS display, "
    "row.rev AS rev, row.staged AS staged, row.label AS label, row.locator AS locator, row.kind AS kind ORDER BY row.seq"
)


def _row_params(rows, rev, seq0, *, staged=False, batch="", kind="history", default_label="Private import"):
    out = []
    for i, r in enumerate(rows):
        lo, hi = band(r["mode"], r["display"])
        out.append({"id": r["id"], "left": r["left"], "right": r["right"], "mode": r["mode"], "display": r["display"],
                    "lo": lo, "hi": hi, "rev": rev, "seq": seq0 + i, "staged": staged, "batch": batch, "kind": kind,
                    "label": r.get("label") or default_label, "locator": r.get("locator") or ""})
    return out


def _edge_params(rowp, *, priv=False):
    out = []
    for r in rowp:
        for e in compile_fact(r["id"], r["left"], r["right"], r["lo"], r["hi"], rev=r["rev"], staged=r["staged"]):
            out.append({"id": e.id + (":private" if priv else ""), "u": e.u, "v": e.v, "w": e.w, "src": e.src,
                        "kind": e.kind, "rev": e.rev, "seq": r["seq"] * 2 + (0 if e.kind == "upper" else 1),
                        "staged": r["staged"], "batch": r["batch"], "priv": priv})
    return out


CREATE_ROWS = (
    "UNWIND $rows AS x MATCH (rel:Release {rev: x.rev}), (a:Boundary {i: x.left}), (b:Boundary {i: x.right}) "
    "CREATE (row:Row {id: x.id, left: x.left, right: x.right, mode: x.mode, display: x.display, lo: x.lo, hi: x.hi, "
    "rev: x.rev, seq: x.seq, staged: x.staged, batch: x.batch, kind: x.kind, label: x.label, locator: x.locator}) "
    "CREATE (row)-[:RECORDED_IN]->(rel) CREATE (row)-[:FROM]->(a) CREATE (row)-[:TO]->(b) RETURN count(row) AS n"
)
CREATE_STAGED_ROWS = (
    "UNWIND $rows AS x MATCH (a:Boundary {i: x.left}), (b:Boundary {i: x.right}) "
    "CREATE (row:Row {id: x.id, left: x.left, right: x.right, mode: x.mode, display: x.display, lo: x.lo, hi: x.hi, "
    "rev: x.rev, seq: x.seq, staged: x.staged, batch: x.batch, kind: x.kind, label: x.label, locator: x.locator}) "
    "CREATE (row)-[:FROM]->(a) CREATE (row)-[:TO]->(b) RETURN count(row) AS n"
)
CREATE_EDGES = (
    "UNWIND $edges AS e MATCH (a:Boundary {i: e.u}), (b:Boundary {i: e.v}) "
    "CREATE (a)-[:LIMIT {id: e.id, src: e.src, kind: e.kind, w: e.w, rev: e.rev, seq: e.seq, "
    "staged: e.staged, batch: e.batch, priv: e.priv}]->(b) RETURN count(*) AS n"
)


def _check_count(rows, expected, what):
    n = rows[0]["n"] if rows else 0
    if n != expected:
        raise GraphError(f"expected to write {expected} {what}, graph reported {n}")


def init_case(conn, case: dict, meta: dict) -> None:
    for s in SCHEMA:
        q(conn, s)
    conn.commit()
    try:
        scope = case["scope"]
        n = len(scope["bins"])
        rev = case["revision"]
        q(conn, "CREATE (c:Case {id: $id, title: $title, kind: $kind, purpose: $purpose, template: $template, "
                "data_label: $data_label, created: $created, revision: $rev, n: $n, scope_id: $scope_id, "
                "benchmark: $benchmark, drafts_json: $drafts, notes: $notes})",
          {"id": meta["case_id"], "title": meta.get("title") or case.get("title") or scope["id"], "kind": meta.get("kind", "import"),
           "purpose": meta.get("purpose", ""), "template": meta.get("template", ""), "data_label": meta.get("data_label", "Private import"),
           "created": now_iso(), "rev": rev, "n": n, "scope_id": scope["id"], "benchmark": meta.get("benchmark", ""),
           "drafts": json.dumps(meta.get("drafts", {})), "notes": meta.get("notes", "")})
        q(conn, "MATCH (c:Case) CREATE (s:Scope {id: $id, snapshot: $snapshot, universe: $universe, measure: $measure, "
                "unit: $unit, bins: $bins}) CREATE (c)-[:HAS_SCOPE]->(s)", scope)
        q(conn, "UNWIND $bs AS b CREATE (:Boundary {i: b.i, before: b.before, after: b.after})",
          {"bs": [{"i": i, "before": scope["bins"][i - 1] if i > 0 else "", "after": scope["bins"][i] if i < n else ""} for i in range(n + 1)]})
        q(conn, "MATCH (c:Case) CREATE (r:Release {rev: $rev, kind: 'import', created: $created, policy_json: $policy, "
                "targets_json: $targets, history_complete: $hc, request_id: '', note: $note}) CREATE (c)-[:HAS_RELEASE]->(r)",
          {"rev": rev, "created": now_iso(), "policy": json.dumps(case["policy"]), "targets": json.dumps(case["targets"]),
           "hc": case["history_complete"], "note": meta.get("import_note", "Imported case")})
        rowp = _row_params(case["history"], rev, 0, default_label=meta.get("data_label", "Private import"))
        if rowp:
            _check_count(q(conn, CREATE_ROWS, {"rows": rowp}), len(rowp), "rows")
            ep = _edge_params(rowp)
            _check_count(q(conn, CREATE_EDGES, {"edges": ep}), len(ep), "edges")
        nn = [{"id": e.id, "u": e.u, "v": e.v, "w": 0, "src": e.src, "kind": e.kind, "rev": 0, "seq": NONNEG_SEQ + e.v,
               "staged": False, "batch": "", "priv": False} for e in nonneg_edges(n)]
        _check_count(q(conn, CREATE_EDGES, {"edges": nn}), n, "nonnegativity edges")
        conn.commit()
    except BaseException:
        conn.rollback()
        raise


def load_state(conn, rev: int | None = None) -> dict:
    c = q(conn, "MATCH (c:Case)-[:HAS_SCOPE]->(s:Scope) RETURN c.id AS id, c.title AS title, c.kind AS kind, "
                "c.purpose AS purpose, c.template AS template, c.data_label AS data_label, c.created AS created, "
                "c.revision AS revision, c.n AS n, c.benchmark AS benchmark, c.drafts_json AS drafts_json, c.notes AS notes, "
                "s.id AS scope_id, s.snapshot AS snapshot, s.universe AS universe, s.measure AS measure, s.unit AS unit, s.bins AS bins")
    if not c:
        raise GraphError("case node missing")
    c = c[0]
    cur = c["revision"]
    at = cur if rev is None else rev
    rels = q(conn, "MATCH (r:Release) WHERE r.rev <= $rev RETURN r.rev AS rev, r.kind AS kind, r.policy_json AS policy, "
                   "r.targets_json AS targets, r.history_complete AS hc ORDER BY r.rev DESC LIMIT 1", {"rev": at})
    if not rels:
        raise GraphError(f"no release at or before revision {at}")
    rl = rels[0]
    facts = q(conn, FACT_READ, {"rev": at, "batch": NO_BATCH, "exclude": []})
    return {
        "id": c["id"], "title": c["title"], "kind": c["kind"], "purpose": c["purpose"], "template": c["template"],
        "data_label": c["data_label"], "created": c["created"], "benchmark": c["benchmark"], "notes": c["notes"],
        "drafts": json.loads(c["drafts_json"] or "{}"),
        "revision": cur, "at_revision": at,
        "scope": {"id": c["scope_id"], "snapshot": c["snapshot"], "universe": c["universe"], "measure": c["measure"],
                  "unit": c["unit"], "bins": list(c["bins"])},
        "policy": json.loads(rl["policy"]), "targets": json.loads(rl["targets"]), "history_complete": rl["hc"],
        "ledger": facts,
    }


def _edges_from(rows) -> list[Edge]:
    return [Edge(r["id"], r["u"], r["v"], r["w"], r["src"], r["kind"], r["rev"], r["staged"]) for r in rows]


def staged_read(conn, *, base_rev: int, public_rows: list[dict], private_rows: list[dict] | None,
                exclude: list[str] = (), extra_facts: list[dict] = (), batch: str = "preview", keep: bool = False,
                final_label: str = "Proposed (private draft)") -> dict:
    """Stage proposed public constraints (and optionally private exact ones),
    read everything back through Cypher, then roll back unless keep=True."""
    exclude = list(exclude)
    try:
        nrev = base_rev + 1
        seq0 = STAGED_SEQ
        extra = _row_params(list(extra_facts), nrev, seq0 - 1000, staged=True, batch=batch, kind="sandbox", default_label="Sandbox fact")
        pub = _row_params(public_rows, nrev, seq0, staged=True, batch=batch, kind="draft", default_label=final_label)
        allrows = extra + pub
        if allrows:
            _check_count(q(conn, CREATE_STAGED_ROWS, {"rows": allrows}), len(allrows), "staged rows")
            ep = _edge_params(allrows)
            _check_count(q(conn, CREATE_EDGES, {"edges": ep}), len(ep), "staged edges")
        if private_rows:
            pp = _row_params([{**r, "display": r["exact_value"], "mode": "exact"} for r in private_rows], nrev, seq0 + 500,
                             staged=True, batch=batch, kind="private")
            ep = _edge_params(pp, priv=True)
            _check_count(q(conn, CREATE_EDGES, {"edges": ep}), len(ep), "private edges")
        edges = q(conn, EDGE_READ, {"rev": base_rev, "batch": batch, "exclude": exclude})
        facts = q(conn, FACT_READ, {"rev": base_rev, "batch": batch, "exclude": exclude})
        return {"edges": edges, "facts": facts}
    finally:
        if not keep:
            conn.rollback()


def partition(read: dict, extra_ids=()) -> dict:
    extra_ids = set(extra_ids)
    base, priv, pub = [], [], []
    for r in read["edges"]:
        if not r["staged"] or r["src"] in extra_ids:
            base.append(r)
        elif r["priv"]:
            priv.append(r)
        else:
            pub.append(r)
    # nonnegativity edges sort last already; keep base first then staged
    base_facts = [f for f in read["facts"] if not f["staged"] or f["id"] in extra_ids]
    draft_facts = [f for f in read["facts"] if f["staged"] and f["id"] not in extra_ids]
    return {"base": _edges_from(base), "private": _edges_from(priv), "public": _edges_from(pub),
            "base_facts": base_facts, "draft_facts": draft_facts, "edge_rows": len(read["edges"])}


def find_decision(conn, request_id: str) -> dict | None:
    r = q(conn, "MATCH (d:Decision {request_id: $rid}) RETURN d.request_id AS request_id, d.payload_digest AS payload_digest, "
                "d.rev AS rev, d.kind AS kind, d.response_json AS response_json", {"rid": request_id})
    return r[0] if r else None


def changes_since(conn, base_rev: int) -> dict:
    rows = q(conn, "MATCH (row:Row) WHERE row.rev > $rev AND row.staged = false RETURN row.id AS id, row.left AS left, "
                   "row.right AS right, row.mode AS mode, row.display AS display, row.rev AS rev ORDER BY row.seq", {"rev": base_rev})
    rels = q(conn, "MATCH (r:Release) WHERE r.rev > $rev RETURN r.rev AS rev, r.kind AS kind, r.created AS created, "
                   "r.note AS note ORDER BY r.rev", {"rev": base_rev})
    return {"rows": rows, "releases": rels}


def create_release(conn, *, base_rev: int, kind: str, request_id: str, policy: dict, targets: list,
                   history_complete: bool, note: str) -> int:
    nrev = base_rev + 1
    out = q(conn, "MATCH (c:Case), (prev:Release {rev: $base}) CREATE (r:Release {rev: $rev, kind: $kind, created: $created, "
                  "policy_json: $policy, targets_json: $targets, history_complete: $hc, request_id: $rid, note: $note}) "
                  "CREATE (c)-[:HAS_RELEASE]->(r) CREATE (r)-[:FOLLOWS]->(prev) RETURN r.rev AS rev",
            {"base": base_rev, "rev": nrev, "kind": kind, "created": now_iso(), "policy": json.dumps(policy),
             "targets": json.dumps(targets), "hc": history_complete, "rid": request_id, "note": note})
    if not out:
        raise GraphError(f"previous release {base_rev} not found")
    return nrev


def finalize_staged(conn, *, batch: str, nrev: int, n_rows: int) -> None:
    """Turn the exact staged public rows the solver read into recorded rows, and
    drop private exact edges so no private value persists."""
    seq_base = nrev * 1000
    q(conn, "MATCH ()-[e:LIMIT]->() WHERE e.batch = $batch AND e.priv = true DELETE e", {"batch": batch})
    out = q(conn, "MATCH (row:Row {batch: $batch}), (rel:Release {rev: $rev}) SET row.staged = false, row.batch = '', "
                  "row.kind = 'approved', row.label = 'Recorded release', row.seq = $sb + row.seq - $s0 "
                  "CREATE (row)-[:RECORDED_IN]->(rel) RETURN count(row) AS n",
            {"batch": batch, "rev": nrev, "sb": seq_base, "s0": STAGED_SEQ})
    _check_count(out, n_rows, "recorded rows")
    out = q(conn, "MATCH ()-[e:LIMIT]->() WHERE e.batch = $batch AND e.priv = false SET e.staged = false, e.batch = '', "
                  "e.seq = e.seq + 2 * ($sb - $s0) RETURN count(e) AS n", {"batch": batch, "sb": seq_base, "s0": STAGED_SEQ})
    _check_count(out, 2 * n_rows, "recorded edges")
    left = q(conn, "MATCH ()-[e:LIMIT]->() WHERE e.priv = true OR e.staged = true RETURN count(e) AS n")
    if left[0]["n"]:
        raise GraphError("staged or private edges remain before commit")


def add_rows(conn, *, nrev: int, rows: list[dict], kind: str, label: str) -> None:
    rowp = _row_params(list(rows), nrev, nrev * 1000, kind=kind, default_label=label)
    _check_count(q(conn, CREATE_ROWS, {"rows": rowp}), len(rowp), "rows")
    ep = _edge_params(rowp)
    _check_count(q(conn, CREATE_EDGES, {"edges": ep}), len(ep), "edges")


def create_decision(conn, *, nrev: int, request_id: str, payload_digest: str, kind: str, response: dict) -> None:
    q(conn, "MATCH (r:Release {rev: $rev}) CREATE (d:Decision {request_id: $rid, payload_digest: $pd, rev: $rev, kind: $kind, "
            "created: $created, response_json: $resp}) CREATE (d)-[:DECIDED]->(r)",
      {"rev": nrev, "rid": request_id, "pd": payload_digest, "kind": kind, "created": now_iso(), "resp": json.dumps(response)})


def advance_revision(conn, *, base_rev: int, nrev: int) -> None:
    out = q(conn, "MATCH (c:Case) WHERE c.revision = $base SET c.revision = $rev RETURN c.revision AS r", {"base": base_rev, "rev": nrev})
    if not out:
        raise GraphError("revision advanced concurrently")


def release_read(conn, rev: int) -> dict:
    """Committed rows up to rev, split into before-rev baseline and rows recorded at rev."""
    edges = q(conn, EDGE_READ, {"rev": rev, "batch": NO_BATCH, "exclude": []})
    facts = q(conn, FACT_READ, {"rev": rev, "batch": NO_BATCH, "exclude": []})
    for e in edges:
        e["staged"] = e["rev"] == rev and e["kind"] != "nonneg"
    for f in facts:
        f["staged"] = f["rev"] == rev
    return {"edges": edges, "facts": facts}


def history(conn) -> list[dict]:
    rels = q(conn, "MATCH (r:Release) OPTIONAL MATCH (d:Decision)-[:DECIDED]->(r) RETURN r.rev AS rev, r.kind AS kind, "
                   "r.created AS created, r.note AS note, r.request_id AS request_id, r.policy_json AS policy, "
                   "r.targets_json AS targets, r.history_complete AS hc, d.response_json AS response ORDER BY rev")
    rows = q(conn, "MATCH (row:Row)-[:RECORDED_IN]->(r:Release) RETURN r.rev AS rev, row.id AS id, row.left AS left, "
                   "row.right AS right, row.mode AS mode, row.display AS display, row.label AS label, row.locator AS locator "
                   "ORDER BY row.seq")
    by = {}
    for r in rows:
        by.setdefault(r["rev"], []).append({k: r[k] for k in ("id", "left", "right", "mode", "display", "label", "locator")})
    out = []
    for r in rels:
        resp = json.loads(r["response"]) if r["response"] else None
        out.append({"revision": r["rev"], "kind": r["kind"], "created": r["created"], "note": r["note"],
                    "policy": json.loads(r["policy"]), "targets": json.loads(r["targets"]), "history_complete": r["hc"],
                    "rows_added": by.get(r["rev"], []), "decision": (resp or {}).get("result", {}).get("decision") if resp else None})
    return out


def graph_snapshot(conn, rev: int) -> dict:
    t0 = time.perf_counter()
    edges = q(conn, EDGE_READ, {"rev": rev, "batch": NO_BATCH, "exclude": []})
    facts = q(conn, FACT_READ, {"rev": rev, "batch": NO_BATCH, "exclude": []})
    bounds = q(conn, "MATCH (b:Boundary) RETURN b.i AS i, b.before AS before, b.after AS after ORDER BY i")
    counts = q(conn, "MATCH (n) RETURN labels(n)[0] AS label, count(n) AS n ORDER BY label")
    rels = q(conn, "MATCH ()-[r]->() RETURN type(r) AS type, count(r) AS n ORDER BY type")
    return {"revision": rev, "edges": edges, "rows": facts, "boundaries": bounds, "node_counts": counts,
            "relationship_counts": rels, "queries": {"edges": EDGE_READ, "rows": FACT_READ},
            "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2)}
