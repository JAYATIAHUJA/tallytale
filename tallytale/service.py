"""Case operations. Every decision is computed from rows read back from the
case's Relate store inside its owner thread."""
from __future__ import annotations

import json
import re
import secrets
import threading
import time
from pathlib import Path

from . import ENGINE_VERSION
from . import graphstore as gs
from .canonical import digest, keyed_digest
from .engine import draft_public_rows, evaluate, finest_passing
from .transform import DRAFT_MODES, MODE_FINENESS, band, describe
from .validate import (ID_RE, ValidationFailure, require_fields, validate_case, validate_draft, validate_policy,
                       validate_public_rows, validate_targets)
from .solver import find_conflict
from .witness import construct
from .verify import verify_population
from . import templates as tpl

CASE_ID_RE = re.compile(r"[a-z][a-z0-9-]{2,63}")
REQUEST_ID_RE = re.compile(r"[A-Za-z0-9._-]{8,80}")

WARNINGS = [
    "Model-based review aid over known aggregates. A determined count does not by itself identify a person.",
    "A wider interval does not certify safety, anonymity, legal compliance or differential privacy.",
    "Choosing a precision, refusing, or visibly editing a release can itself reveal information.",
]


class NotFound(Exception):
    pass


class Conflict(Exception):
    def __init__(self, code: str, message: str, detail: dict | None = None):
        super().__init__(message)
        self.code = code
        self.detail = detail or {}


def _summary(st: dict) -> dict:
    return {k: st[k] for k in ("id", "title", "kind", "purpose", "template", "data_label", "created", "revision", "benchmark")} | {
        "scope_id": st["scope"]["id"], "bins": len(st["scope"]["bins"]), "targets": len(st["targets"]), "rows": len(st["ledger"])}


def fingerprint(case_id: str, st: dict, draft: list[dict], key: bytes) -> str:
    return keyed_digest(key, {
        "case": case_id, "base_revision": st["revision"], "scope": st["scope"], "policy": st["policy"],
        "targets": st["targets"], "history_complete": st["history_complete"], "engine": ENGINE_VERSION,
        "ledger": [{k: f[k] for k in ("id", "left", "right", "mode", "display", "rev")} for f in st["ledger"]],
        "draft": draft,
    })


class Workspace:
    def __init__(self, root: Path, fault=None, key: bytes | None = None):
        self.root = Path(root)
        self.cases_dir = self.root / "cases"
        self.cases_dir.mkdir(parents=True, exist_ok=True)
        self.key = key or self._load_key()
        # Drafts of imported cases hold the user's private exact values; they live only in this process.
        self._mem_drafts: dict[str, dict] = {}
        self.owners: dict[str, gs.Owner] = {}
        self.lock = threading.Lock()
        self.fault = fault  # test hook: callable(stage) raising to simulate a crash
        self._row_meta: dict[str, dict] = {}

    def _load_key(self) -> bytes:
        p = self.root / ".secret"
        if not p.exists():
            p.write_text(secrets.token_hex(32), encoding="ascii")
        return bytes.fromhex(p.read_text(encoding="ascii").strip())

    # ---------- lifecycle ----------
    def close(self):
        with self.lock:
            for o in self.owners.values():
                o.close()
            self.owners.clear()

    def path_for(self, case_id: str) -> Path:
        if not isinstance(case_id, str) or not CASE_ID_RE.fullmatch(case_id):
            raise NotFound(f"no case {case_id!r}")
        return self.cases_dir / f"{case_id}.rl"

    def owner(self, case_id: str) -> gs.Owner:
        p = self.path_for(case_id)
        with self.lock:
            o = self.owners.get(case_id)
            if o is None:
                if not p.exists():
                    raise NotFound(f"no case {case_id!r}")
                o = gs.Owner(p)
                self.owners[case_id] = o
            return o

    def release(self, case_id: str):
        """Close a case's writer so the file can be opened read-only elsewhere."""
        with self.lock:
            o = self.owners.pop(case_id, None)
        if o:
            o.close()

    # ---------- creation ----------
    def create_case(self, doc, meta: dict | None = None) -> dict:
        validate_case(doc)
        meta = dict(meta or {})
        base = re.sub(r"[^a-z0-9]+", "-", (meta.get("template") or doc["scope"]["id"]).lower()).strip("-")[:40] or "case"
        if not base[0].isalpha():
            base = "c-" + base
        case_id = meta.get("case_id") or f"{base}-{secrets.token_hex(3)}"
        meta["case_id"] = case_id
        mem = {"default": doc["draft"]} if "drafts" not in meta and doc.get("draft") else None
        row_meta = meta.get("row_meta", {})
        meta.setdefault("title", doc.get("title") or doc["scope"]["id"])
        hist = [{**r, **row_meta.get(r["id"], {})} for r in doc["history"]]
        p = self.path_for(case_id)
        if p.exists():
            raise Conflict("CASE_EXISTS", f"case {case_id} already exists")
        o = gs.Owner(p)
        try:
            o.call(lambda c: gs.init_case(c, {**doc, "history": hist}, {**meta, "drafts": {"row_meta": row_meta, **meta.get("drafts", {}),
                                                                                          **{k: meta[k] for k in ("second_target", "held_out") if k in meta}}}))
        except BaseException:
            o.close()
            p.unlink(missing_ok=True)
            raise
        with self.lock:
            self.owners[case_id] = o
            if mem:
                self._mem_drafts[case_id] = mem
        return self.get_case(case_id)

    def fresh_from_template(self, name: str) -> dict:
        try:
            doc, meta = tpl.build(name)
        except KeyError:
            raise NotFound(f"no template {name!r}") from None
        return self.create_case(doc, meta)

    def ensure_templates(self) -> None:
        have = {c["template"] for c in self.list_cases()}
        for name in tpl.TEMPLATE_ORDER:
            if name not in have:
                self.fresh_from_template(name)

    # ---------- reads ----------
    def _call(self, case_id, fn):
        return self.owner(case_id).call(fn)

    def get_case(self, case_id: str) -> dict:
        st = self._call(case_id, gs.load_state)
        return self._public_state(st)

    def _public_state(self, st):
        extras = st["drafts"]
        drafts = {k: v for k, v in extras.items() if k not in ("row_meta", "second_target", "held_out")} | self._mem_drafts.get(st["id"], {})
        return {**{k: v for k, v in st.items() if k not in ("drafts", "at_revision")}, "drafts": drafts,
                "row_meta": extras.get("row_meta", {}), "second_target": extras.get("second_target"),
                "held_out": extras.get("held_out"), "engine": ENGINE_VERSION}

    def list_cases(self) -> list[dict]:
        out = []
        for p in sorted(self.cases_dir.glob("*.rl"), key=lambda x: x.stat().st_mtime):
            try:
                st = self._call(p.stem, gs.load_state)
                out.append(_summary(st))
            except Exception as e:  # noqa: BLE001
                out.append({"id": p.stem, "error": f"could not open: {e}"})
        return out

    def library(self) -> dict:
        cases = self.list_cases()
        live = {}
        for c in cases:
            if c.get("template"):
                live[c["template"]] = c["id"]  # newest wins (sorted by mtime)
        return {"templates": [{"name": n, "live_case": live.get(n)} for n in tpl.TEMPLATE_ORDER], "cases": cases}

    # ---------- evaluation core ----------
    def _draft(self, st, draft, *, allow_empty=False):
        if allow_empty and draft == []:
            return []
        return validate_draft(draft, n=len(st["scope"]["bins"]), scope_id=st["scope"]["id"],
                              allowed=st["policy"]["allowed_modes"], taken_ids={f["id"] for f in st["ledger"]})

    def _check_base(self, conn, st, base_revision):
        if isinstance(base_revision, bool) or not isinstance(base_revision, int):
            raise ValidationFailure("INVALID", [{"path": "/base_revision", "message": "must be an integer"}])
        if base_revision != st["revision"]:
            raise Conflict("STALE", f"this review used revision {base_revision}; the ledger is now at revision {st['revision']}",
                           {"base_revision": base_revision, "current_revision": st["revision"], "changes": gs.changes_since(conn, base_revision)})

    def _run(self, conn, case_id, st, draft, *, exclude=(), extra=(), targets=None, private=True, batch="preview",
             keep=False, modes=None):
        row_meta = st["drafts"].get("row_meta", {})
        use = [{**r, "mode": modes.get(r["id"], r["mode"])} if modes else r for r in draft]
        pub = draft_public_rows(use)
        staged = [{**{k: p[k] for k in ("id", "left", "right", "mode", "display")}, **row_meta.get(p["id"], {})} for p in pub]
        for s in staged:
            if s.get("label"):
                s["label"] = f"Proposed: {s['label']}"
        t0 = time.perf_counter()
        read = gs.staged_read(conn, base_rev=st["revision"], public_rows=staged, private_rows=use if private else None,
                              exclude=exclude, extra_facts=extra, batch=batch, keep=keep)
        t_read = time.perf_counter() - t0
        parts = gs.partition(read, extra_ids={x["id"] for x in extra})
        res = evaluate(n_bins=len(st["scope"]["bins"]), targets=targets or st["targets"], policy=st["policy"],
                       history_complete=st["history_complete"], base_edges=parts["base"],
                       private_edges=parts["private"] if private else None, public_edges=parts["public"],
                       base_facts=parts["base_facts"], public_draft_facts=parts["draft_facts"])
        res["graph"] = {"edge_rows_read": parts["edge_rows"], "fact_rows_read": len(read["facts"]),
                        "read_ms": round(t_read * 1000, 2), "solve_ms": round((time.perf_counter() - t0 - t_read) * 1000, 2),
                        "query": gs.EDGE_READ}
        return res, pub, use

    def _receipt(self, case_id, st, draft, res, pub, *, kind="preview"):
        return {
            "kind": kind, "case": case_id, "base_revision": st["revision"], "fingerprint": fingerprint(case_id, st, draft, self.key),
            "engine": ENGINE_VERSION, "policy_version": st["policy"]["id"], "scope": st["scope"]["id"],
            "proposed": [{k: p[k] for k in ("id", "left", "right", "mode", "display", "implied", "text")} for p in pub],
            "result": res, "warnings": WARNINGS + self._extra_warnings(res, st),
        }

    def _extra_warnings(self, res, st):
        w = []
        for t in res.get("targets", []):
            p = t["proposed"]
            if p["state"] == "range" and p["count"] is not None and p["count"] < 100 and p["upper"] and p["upper"] > 10000:
                w.append(f"{t['target']}: {p['count']} possible values around {p['lower']:,} may still be highly revealing; "
                         f"the floor of {st['policy']['min_values']} is a teaching rule.")
        return w

    # ---------- operations ----------
    def preview(self, case_id: str, body) -> dict:
        require_fields(body, ("base_revision", "draft"))

        def run(conn):
            st = gs.load_state(conn)
            self._check_base(conn, st, body["base_revision"])
            draft = self._draft(st, body["draft"])
            res, pub, _ = self._run(conn, case_id, st, draft)
            return self._receipt(case_id, st, draft, res, pub)
        return self._call(case_id, run)

    def compare(self, case_id: str, body) -> dict:
        require_fields(body, ("base_revision", "draft"), ("row",))

        def run(conn):
            st = gs.load_state(conn)
            self._check_base(conn, st, body["base_revision"])
            draft = self._draft(st, body["draft"])
            rows = [r["id"] for r in draft] if body.get("row") is None else [body["row"]]
            if any(r not in {d["id"] for d in draft} for r in rows):
                raise ValidationFailure("INVALID", [{"path": "/row", "message": "row must be one of the draft rows"}])
            out = []
            for rid in rows:
                options = []
                for m in sorted(st["policy"]["allowed_modes"], key=MODE_FINENESS.get):
                    res, pub, _ = self._run(conn, case_id, st, draft, modes={rid: m}, batch="compare")
                    me = next(p for p in pub if p["id"] == rid)
                    options.append({"mode": m, "display": me["display"], "implied": me["implied"], "text": me["text"],
                                    "result": res, "requires_confirmation": True,
                                    "batch": [{k: p[k] for k in ("id", "mode", "display", "text")} for p in pub]})
                best = finest_passing(options)
                out.append({"row": rid, "options": options, "finest_passing": best["mode"] if best else None,
                            "explanation": (f"Finest evaluated option that passes: {best['mode']}. Not a claim of global optimality; "
                                            "nothing is switched or published automatically." if best else
                                            "No evaluated option passes for this row with the rest of the batch unchanged. "
                                            "Hold the batch, remove a row, or change a different row.")})
            return {"case": case_id, "base_revision": st["revision"], "engine": ENGINE_VERSION, "comparisons": out}
        return self._call(case_id, run)

    def sandbox(self, case_id: str, body) -> dict:
        require_fields(body, ("base_revision",), ("draft", "remove", "add_facts", "targets"))

        def run(conn):
            st = gs.load_state(conn)
            self._check_base(conn, st, body["base_revision"])
            draft = self._draft(st, body.get("draft", []), allow_empty=True)
            remove = body.get("remove", [])
            ledger_ids = {f["id"] for f in st["ledger"]}
            if not isinstance(remove, list) or any(r not in ledger_ids for r in remove):
                raise ValidationFailure("INVALID", [{"path": "/remove", "message": "may only list recorded row IDs"}])
            n = len(st["scope"]["bins"])
            add = validate_public_rows(body.get("add_facts", []), n=n, scope_id=st["scope"]["id"],
                                       taken_ids=ledger_ids | {d["id"] for d in draft}, path="/add_facts")
            add = [{**a, "label": "Sandbox fact (not recorded)"} for a in add]
            targets = validate_targets(body["targets"], n=n) if "targets" in body else None
            res, pub, _ = self._run(conn, case_id, st, draft, exclude=remove, extra=add, targets=targets, batch="sandbox")
            r = self._receipt(case_id, st, draft, res, pub, kind="sandbox")
            r.update(sandbox=True, removed=remove, added=add, approvable=False,
                     note="Sandbox only: nothing is written to the approved history. Removing a past publication here cannot undo real-world disclosure.")
            return r
        return self._call(case_id, run)

    def witness(self, case_id: str, body) -> dict:
        require_fields(body, ("base_revision", "draft", "target", "value"), ("remove", "add_facts", "targets"))

        def run(conn):
            st = gs.load_state(conn)
            self._check_base(conn, st, body["base_revision"])
            draft = self._draft(st, body["draft"], allow_empty=True)
            pool = validate_targets(body["targets"], n=len(st["scope"]["bins"])) if "targets" in body else st["targets"]
            t = next((t for t in pool if t["id"] == body["target"]), None)
            if t is None:
                raise ValidationFailure("INVALID", [{"path": "/target", "message": "unknown target"}])
            k = body["value"]
            if isinstance(k, bool) or not isinstance(k, int) or k < 0:
                raise ValidationFailure("INVALID", [{"path": "/value", "message": "must be a nonnegative integer"}])
            remove = body.get("remove", [])
            ledger_ids = {f["id"] for f in st["ledger"]}
            if not isinstance(remove, list) or any(r not in ledger_ids for r in remove):
                raise ValidationFailure("INVALID", [{"path": "/remove", "message": "may only list recorded row IDs"}])
            add = validate_public_rows(body.get("add_facts", []), n=len(st["scope"]["bins"]), scope_id=st["scope"]["id"],
                                       taken_ids=ledger_ids | {d["id"] for d in draft}, path="/add_facts")
            pub = draft_public_rows(draft)
            read = gs.staged_read(conn, base_rev=st["revision"], public_rows=[{k2: p[k2] for k2 in ("id", "left", "right", "mode", "display")} for p in pub],
                                  private_rows=None, exclude=remove, extra_facts=add, batch="witness")
            parts = gs.partition(read, extra_ids={a["id"] for a in add})
            edges = parts["base"] + parts["public"]
            pop = construct(len(st["scope"]["bins"]) + 1, edges, t["left"], t["right"], k)
            facts = parts["base_facts"] + parts["draft_facts"]
            if pop is None:
                return {"target": t["id"], "value": k, "feasible": False, "population": None,
                        "detail": f"No population satisfies every public fact with {t['id']} = {k:,}."}
            checks = verify_population(pop, facts, len(st["scope"]["bins"]), t["left"], t["right"], k)
            return {"target": t["id"], "value": k, "feasible": True, "population": pop, "bins": st["scope"]["bins"],
                    "verified": all(c["ok"] for c in checks), "checks": checks, "label": "Possible population",
                    "facts_checked": len(facts)}
        return self._call(case_id, run)

    def approve(self, case_id: str, body) -> dict:
        require_fields(body, ("base_revision", "digest", "engine_version", "request_id", "draft"))
        rid = body["request_id"]
        if not isinstance(rid, str) or not REQUEST_ID_RE.fullmatch(rid):
            raise ValidationFailure("INVALID", [{"path": "/request_id", "message": "must be 8-80 characters of [A-Za-z0-9._-]"}])
        payload = keyed_digest(self.key, {"case": case_id, "base_revision": body["base_revision"], "digest": body["digest"],
                          "engine": body["engine_version"], "draft": body["draft"]})

        def run(conn):
            prior = gs.find_decision(conn, rid)
            if prior:
                if prior["payload_digest"] != payload:
                    raise Conflict("REQUEST_ID_REUSED", "this request ID was already used with different content")
                return {**json.loads(prior["response_json"]), "replayed": True}
            st = gs.load_state(conn)
            self._check_base(conn, st, body["base_revision"])
            if body["engine_version"] != ENGINE_VERSION:
                raise Conflict("STALE", f"reviewed with engine {body['engine_version']}; server runs {ENGINE_VERSION}",
                               {"changes": {"rows": [], "releases": []}, "reason": "engine"})
            draft = self._draft(st, body["draft"])
            fp = fingerprint(case_id, st, draft, self.key)
            if fp != body["digest"]:
                raise Conflict("STALE", "the reviewed input no longer matches the saved case state; recheck before approving",
                               {"changes": gs.changes_since(conn, body["base_revision"]), "reason": "fingerprint"})
            try:
                res, pub, _ = self._run(conn, case_id, st, draft, batch="approve", keep=True)
                if res["decision"] != "ELIGIBLE":
                    conn.rollback()
                    raise Conflict("HELD", f"cannot record: {res['decision_text']}", {"result": res})
                nrev = gs.create_release(conn, base_rev=st["revision"], kind="approval", request_id=rid, policy=st["policy"],
                                         targets=st["targets"], history_complete=st["history_complete"],
                                         note="Approved: " + ", ".join(p["id"] for p in pub))
                gs.finalize_staged(conn, batch="approve", nrev=nrev, n_rows=len(pub))
                if self.fault:
                    self.fault("after_candidate_write")
                # Re-read what will be committed and require the same decision and bounds.
                rr = gs.release_read(conn, nrev)
                parts = gs.partition(rr)
                check = evaluate(n_bins=len(st["scope"]["bins"]), targets=st["targets"], policy=st["policy"],
                                 history_complete=st["history_complete"], base_edges=parts["base"], private_edges=None,
                                 public_edges=parts["public"], base_facts=parts["base_facts"], public_draft_facts=parts["draft_facts"])
                same = check["decision"] == "ELIGIBLE" and [(t["proposed"]["lower"], t["proposed"]["upper"]) for t in check["targets"]] == \
                    [(t["proposed"]["lower"], t["proposed"]["upper"]) for t in res["targets"]]
                if not same:
                    raise gs.GraphError("re-read of the candidate release did not reproduce the decision")
                receipt = self._receipt(case_id, st, draft, res, pub, kind="approval")
                response = {"recorded_revision": nrev, "request_id": rid, "receipt": receipt, "result": {"decision": res["decision"]},
                            "export_url": f"/v1/cases/{case_id}/export/{nrev}"}
                gs.create_decision(conn, nrev=nrev, request_id=rid, payload_digest=payload, kind="approval", response=response)
                gs.advance_revision(conn, base_rev=st["revision"], nrev=nrev)
                conn.commit()
            except BaseException:
                conn.rollback()
                raise
            return {**response, "replayed": False}
        return self._call(case_id, run)

    def update_settings(self, case_id: str, body) -> dict:
        require_fields(body, ("base_revision", "request_id"), ("policy", "targets", "history_complete", "add_facts", "note"))
        rid = body["request_id"]
        if not isinstance(rid, str) or not REQUEST_ID_RE.fullmatch(rid):
            raise ValidationFailure("INVALID", [{"path": "/request_id", "message": "must be 8-80 characters of [A-Za-z0-9._-]"}])
        payload = digest({"case": case_id, "settings": body})

        def run(conn):
            prior = gs.find_decision(conn, rid)
            if prior:
                if prior["payload_digest"] != payload:
                    raise Conflict("REQUEST_ID_REUSED", "this request ID was already used with different content")
                return {**json.loads(prior["response_json"]), "replayed": True}
            st = gs.load_state(conn)
            self._check_base(conn, st, body["base_revision"])
            n = len(st["scope"]["bins"])
            policy = validate_policy(body["policy"]) if "policy" in body else st["policy"]
            targets = validate_targets(body["targets"], n=n) if "targets" in body else st["targets"]
            hc = body.get("history_complete", st["history_complete"])
            if not isinstance(hc, bool):
                raise ValidationFailure("INVALID", [{"path": "/history_complete", "message": "must be true or false"}])
            add = validate_public_rows(body.get("add_facts", []), n=n, scope_id=st["scope"]["id"],
                                       taken_ids={f["id"] for f in st["ledger"]}, path="/add_facts")
            try:
                note = body.get("note") if isinstance(body.get("note"), str) else "Settings change"
                nrev = gs.create_release(conn, base_rev=st["revision"], kind="settings", request_id=rid, policy=policy,
                                         targets=targets, history_complete=hc, note=note[:200])
                if add:
                    gs.add_rows(conn, nrev=nrev, rows=add, kind="side_fact", label="Declared side fact")
                # A recorded side fact must not make the ledger contradict itself.
                rr = gs.release_read(conn, nrev)
                if find_conflict(n + 1, gs._edges_from(rr["edges"])) is not None:
                    raise Conflict("INCONSISTENT_HISTORY", "the added side facts contradict the recorded history")
                response = {"recorded_revision": nrev, "request_id": rid, "kind": "settings"}
                gs.create_decision(conn, nrev=nrev, request_id=rid, payload_digest=payload, kind="settings", response=response)
                gs.advance_revision(conn, base_rev=st["revision"], nrev=nrev)
                conn.commit()
            except BaseException:
                conn.rollback()
                raise
            return {**response, "replayed": False}
        return self._call(case_id, run)

    def history(self, case_id: str) -> dict:
        return self._call(case_id, lambda c: {"case": case_id, "releases": gs.history(c)})

    def proof(self, case_id: str, revision: int) -> dict:
        def run(conn):
            st = gs.load_state(conn)
            if not 0 <= revision <= st["revision"]:
                raise NotFound(f"no revision {revision}")
            dec = gs.q(conn, "MATCH (d:Decision {rev: $rev}) RETURN d.response_json AS r, d.kind AS kind", {"rev": revision})
            stored = json.loads(dec[0]["r"]) if dec else None
            at = gs.load_state(conn, revision)
            rr = gs.release_read(conn, revision)
            parts = gs.partition(rr)
            res = evaluate(n_bins=len(at["scope"]["bins"]), targets=at["targets"], policy=at["policy"],
                           history_complete=at["history_complete"], base_edges=parts["base"], private_edges=None,
                           public_edges=parts["public"], base_facts=parts["base_facts"], public_draft_facts=parts["draft_facts"])
            reproduced = None
            if stored and stored.get("receipt"):
                old = stored["receipt"]["result"]["targets"]
                reproduced = [(t["proposed"]["lower"], t["proposed"]["upper"], t["status"]) for t in old] == \
                             [(t["proposed"]["lower"], t["proposed"]["upper"], t["status"]) for t in res["targets"]]
            return {"case": case_id, "revision": revision, "stored": stored, "recomputed": res,
                    "reproduced": reproduced, "rows_at_revision": parts["draft_facts"]}
        return self._call(case_id, run)

    def export(self, case_id: str, revision: int) -> dict:
        def run(conn):
            st = gs.load_state(conn)
            if not 0 <= revision <= st["revision"]:
                raise NotFound(f"no revision {revision}")
            rows = gs.q(conn, "MATCH (row:Row)-[:RECORDED_IN]->(r:Release {rev: $rev, kind: 'approval'}) "
                              "RETURN row.left AS left, row.right AS right, row.mode AS mode, row.display AS display ORDER BY row.seq",
                        {"rev": revision})
            if not rows:
                raise NotFound(f"revision {revision} is not an approved release")
            return {"scope": st["scope"]["id"], "rows": rows}
        out = self._call(case_id, run)
        if self.fault:
            self.fault("export")
        # Strict allowlist: construct anew, never pass through stored objects.
        return {"scope": str(out["scope"]), "rows": [{"left": int(r["left"]), "right": int(r["right"]), "mode": str(r["mode"]),
                                                      "display": int(r["display"])} for r in out["rows"]]}

    def public_scope(self, case_id: str) -> dict:
        st = self._call(case_id, gs.load_state)
        s = st["scope"]
        return {"scope": s["id"], "bins": s["bins"], "unit": s["unit"], "measure": s["measure"], "snapshot": s["snapshot"],
                "boundaries": "half-open [left, right) over the ordered bins; boundary i sits before bin i"}

    def reproduce(self, case_id: str, body) -> dict:
        require_fields(body, ("revision", "export"))
        exp = body["export"]
        require_fields(exp, ("scope", "rows"), path="/export")

        def run(conn):
            st = gs.load_state(conn)
            rev = body["revision"]
            if isinstance(rev, bool) or not isinstance(rev, int) or not 1 <= rev <= st["revision"]:
                raise ValidationFailure("INVALID", [{"path": "/revision", "message": "unknown revision"}])
            if exp["scope"] != st["scope"]["id"]:
                raise ValidationFailure("OUT_OF_SCOPE", [{"path": "/export/scope", "message": f"export scope {exp['scope']!r} does not match {st['scope']['id']!r}"}])
            base = gs.load_state(conn, rev - 1)
            taken = {f["id"] for f in st["ledger"]}
            rows = []
            for i, r in enumerate(exp["rows"] if isinstance(exp["rows"], list) else [None]):
                require_fields(r, ("left", "right", "mode", "display"), path=f"/export/rows/{i}")
                rid = f"public{i + 1}"
                while rid in taken:
                    rid += "x"
                rows.append({"id": rid, "scope": exp["scope"], **r})
            rows = validate_public_rows(rows, n=len(st["scope"]["bins"]), scope_id=st["scope"]["id"], taken_ids=taken, path="/export/rows")
            read = gs.staged_read(conn, base_rev=rev - 1, public_rows=rows, private_rows=None, batch="reproduce")
            parts = gs.partition(read)
            res = evaluate(n_bins=len(st["scope"]["bins"]), targets=base["targets"], policy=base["policy"],
                           history_complete=base["history_complete"], base_edges=parts["base"], private_edges=None,
                           public_edges=parts["public"], base_facts=parts["base_facts"], public_draft_facts=parts["draft_facts"])
            dec = gs.q(conn, "MATCH (d:Decision {rev: $rev}) RETURN d.response_json AS r", {"rev": rev})
            stored = json.loads(dec[0]["r"])["receipt"]["result"]["targets"] if dec else []
            got = [(t["target"], t["proposed"]["lower"], t["proposed"]["upper"]) for t in res["targets"]]
            want = [(t["target"], t["proposed"]["lower"], t["proposed"]["upper"]) for t in stored]
            return {"revision": rev, "reproduced": got == want, "public_bounds": [{"target": g[0], "lower": g[1], "upper": g[2]} for g in got],
                    "recorded_bounds": [{"target": w[0], "lower": w[1], "upper": w[2]} for w in want], "decision": res["decision"]}
        return self._call(case_id, run)

    def graph(self, case_id: str, revision: int | None = None) -> dict:
        def run(conn):
            st = gs.load_state(conn)
            rev = st["revision"] if revision is None else revision
            if not 0 <= rev <= st["revision"]:
                raise NotFound(f"no revision {rev}")
            return gs.graph_snapshot(conn, rev) | {"file": f"{case_id}.rl"}
        return self._call(case_id, run)
