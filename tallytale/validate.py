"""Strict input contract for private case files and drafts.

Errors carry JSON-pointer paths. Codes: INVALID, OUT_OF_SCOPE, INCOMPLETE."""
from __future__ import annotations

import json
import re
from typing import Any

from .transform import DRAFT_MODES, HISTORY_MODES, STEPS

MAX_BYTES = 1024 * 1024
ID_RE = re.compile(r"[A-Za-z][A-Za-z0-9._-]{0,47}")
RESERVED_IDS = {"pin", "nonnegative"}
MAX_COUNT = 1_000_000_000


class ValidationFailure(Exception):
    def __init__(self, code: str, errors: list[dict[str, str]]):
        super().__init__(f"{code}: " + "; ".join(f"{e['path']}: {e['message']}" for e in errors))
        self.code = code
        self.errors = errors


def _no_dupes(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise ValidationFailure("INVALID", [{"path": "/", "message": f"duplicate key {k!r}"}])
        out[k] = v
    return out


def _bad_constant(name):
    raise ValidationFailure("INVALID", [{"path": "/", "message": f"non-finite number {name} is not allowed"}])


def parse_json_bytes(raw: bytes, max_bytes: int = MAX_BYTES) -> Any:
    if len(raw) > max_bytes:
        raise ValidationFailure("INVALID", [{"path": "/", "message": f"input is {len(raw)} bytes; limit is {max_bytes}"}])
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as e:
        raise ValidationFailure("INVALID", [{"path": "/", "message": f"not UTF-8: {e.reason}"}]) from None
    if text.startswith("\ufeff"):
        text = text[1:]
    try:
        return json.loads(text, object_pairs_hook=_no_dupes, parse_constant=_bad_constant)
    except ValidationFailure:
        raise
    except json.JSONDecodeError as e:
        raise ValidationFailure("INVALID", [{"path": "/", "message": f"malformed JSON at line {e.lineno} column {e.colno}: {e.msg}"}]) from None


class _V:
    def __init__(self):
        self.errors: list[dict[str, str]] = []
        self.scope_errors: list[dict[str, str]] = []

    def err(self, path, msg):
        self.errors.append({"path": path, "message": msg})

    def obj(self, v, path, required, optional=()):
        if not isinstance(v, dict):
            self.err(path, "must be an object")
            return False
        for k in required:
            if k not in v:
                self.err(f"{path}/{k}", "is required")
        for k in v:
            if k not in required and k not in optional:
                self.err(f"{path}/{k}", "unknown field")
        return True

    def int_(self, v, path, lo, hi):
        if isinstance(v, bool) or not isinstance(v, int):
            self.err(path, f"must be an integer (got {type(v).__name__})")
            return False
        if not lo <= v <= hi:
            self.err(path, f"must be between {lo} and {hi}")
            return False
        return True

    def ident(self, v, path):
        if not isinstance(v, str) or not ID_RE.fullmatch(v):
            self.err(path, "must match [A-Za-z][A-Za-z0-9._-]{0,47}")
            return False
        return True

    def arr(self, v, path, lo, hi):
        if not isinstance(v, list):
            self.err(path, "must be an array")
            return False
        if not lo <= len(v) <= hi:
            self.err(path, f"must contain {lo}-{hi} items (has {len(v)})")
            return False
        return True

    def interval(self, row, path, n):
        l, r = row.get("left"), row.get("right")
        ok = self.int_(l, f"{path}/left", 0, 64) & self.int_(r, f"{path}/right", 0, 64)
        if ok and n is not None and not (0 <= l < r <= n):
            self.err(f"{path}/right", f"need 0 <= left < right <= {n} (got [{l},{r}))")


ROW_KEYS = ("id", "scope", "left", "right", "mode", "display")
DRAFT_KEYS = ("id", "scope", "left", "right", "mode", "exact_value")


def _check_scope_ref(v: _V, row, path, scope_id):
    if "scope" in row and isinstance(row.get("scope"), str) and row["scope"] != scope_id:
        v.scope_errors.append({"path": f"{path}/scope", "message": f"row refers to scope {row['scope']!r}, case scope is {scope_id!r}"})
    elif "scope" in row:
        v.ident(row["scope"], f"{path}/scope")


def check_history_row(v: _V, row, path, n, scope_id):
    if not v.obj(row, path, ROW_KEYS):
        return
    v.ident(row.get("id"), f"{path}/id")
    _check_scope_ref(v, row, path, scope_id)
    v.interval(row, path, n)
    mode = row.get("mode")
    if mode not in HISTORY_MODES:
        v.err(f"{path}/mode", f"must be one of {', '.join(HISTORY_MODES)}")
    if v.int_(row.get("display"), f"{path}/display", 0, MAX_COUNT):
        d = row["display"]
        if mode in STEPS and d % STEPS[mode]:
            v.err(f"{path}/display", f"{d} is not a multiple of {STEPS[mode]}, so it cannot be a {mode} display")
        if mode == "below" and d < 1:
            v.err(f"{path}/display", "'below' needs a positive display")


def check_draft_row(v: _V, row, path, n, scope_id, allowed):
    if not v.obj(row, path, DRAFT_KEYS):
        return
    v.ident(row.get("id"), f"{path}/id")
    _check_scope_ref(v, row, path, scope_id)
    v.interval(row, path, n)
    mode = row.get("mode")
    if mode not in DRAFT_MODES:
        v.err(f"{path}/mode", f"must be one of {', '.join(DRAFT_MODES)}")
    elif allowed is not None and mode not in allowed:
        v.err(f"{path}/mode", f"mode {mode!r} is not allowed by the policy ({', '.join(allowed)})")
    v.int_(row.get("exact_value"), f"{path}/exact_value", 0, MAX_COUNT)


def _check_ids(v: _V, rows_with_paths, taken=()):
    seen = {t: "(recorded ledger)" for t in taken}
    for row, path in rows_with_paths:
        rid = row.get("id") if isinstance(row, dict) else None
        if not isinstance(rid, str):
            continue
        if rid.lower() in RESERVED_IDS:
            v.err(f"{path}/id", f"{rid!r} is reserved")
        if rid in seen:
            v.err(f"{path}/id", f"duplicate source ID {rid!r} (already used at {seen[rid]})")
        seen[rid] = path


def _raise(v: _V):
    if v.errors:
        raise ValidationFailure("INVALID", v.errors)
    if v.scope_errors:
        raise ValidationFailure("OUT_OF_SCOPE", v.scope_errors)


def validate_case(doc: Any) -> dict:
    """Validate an imported case document; return it unchanged on success."""
    v = _V()
    if not v.obj(doc, "", ("version", "scope", "revision", "history_complete", "policy", "targets", "history"),
                 ("draft", "title")):
        _raise(v)
    if doc.get("version") != 1 or isinstance(doc.get("version"), bool):
        v.err("/version", "must be 1")
    if "title" in doc and (not isinstance(doc["title"], str) or not 1 <= len(doc["title"]) <= 120):
        v.err("/title", "must be a string of 1-120 characters")
    v.int_(doc.get("revision"), "/revision", 0, 1_000_000)
    if "history_complete" in doc and not isinstance(doc["history_complete"], bool):
        v.err("/history_complete", "must be true or false")
    n = None
    scope = doc.get("scope")
    scope_id = None
    if v.obj(scope, "/scope", ("id", "snapshot", "universe", "measure", "unit", "bins")):
        for k in ("id", "snapshot", "universe", "measure", "unit"):
            v.ident(scope.get(k), f"/scope/{k}")
        scope_id = scope.get("id")
        bins = scope.get("bins")
        if v.arr(bins, "/scope/bins", 2, 64):
            good = all(v.ident(b, f"/scope/bins/{i}") for i, b in enumerate(bins))
            if good and len(set(bins)) != len(bins):
                v.err("/scope/bins", "bin names must be unique")
            n = len(bins)
    policy = doc.get("policy")
    allowed = None
    if v.obj(policy, "/policy", ("id", "min_values", "allowed_modes")):
        v.ident(policy.get("id"), "/policy/id")
        v.int_(policy.get("min_values"), "/policy/min_values", 2, 100)
        am = policy.get("allowed_modes")
        if v.arr(am, "/policy/allowed_modes", 1, 3):
            if any(m not in DRAFT_MODES for m in am) or len(set(am)) != len(am):
                v.err("/policy/allowed_modes", "must be a non-empty set drawn from exact, nearest5, nearest10")
            else:
                allowed = list(am)
    targets = doc.get("targets")
    if v.arr(targets, "/targets", 1, 16):
        tids = set()
        for i, t in enumerate(targets):
            p = f"/targets/{i}"
            if v.obj(t, p, ("id", "left", "right")):
                if v.ident(t.get("id"), f"{p}/id"):
                    if t["id"] in tids:
                        v.err(f"{p}/id", f"duplicate target {t['id']!r}")
                    tids.add(t["id"])
                v.interval(t, p, n)
    hist = doc.get("history")
    pairs = []
    if v.arr(hist, "/history", 0, 256):
        for i, row in enumerate(hist):
            check_history_row(v, row, f"/history/{i}", n, scope_id)
            pairs.append((row, f"/history/{i}"))
    if "draft" in doc:
        dr = doc["draft"]
        if v.arr(dr, "/draft", 1, 16):
            for i, row in enumerate(dr):
                check_draft_row(v, row, f"/draft/{i}", n, scope_id, allowed)
                pairs.append((row, f"/draft/{i}"))
    _check_ids(v, pairs)
    if "history_complete" not in doc and len(v.errors) == 1 and not v.scope_errors:
        # A missing declaration means unknown context, which is not a formatting slip.
        raise ValidationFailure("INCOMPLETE", [{"path": "/history_complete", "message": "declare whether the history is complete; unknown context cannot pass"}])
    _raise(v)
    return doc


def validate_draft(draft: Any, *, n: int, scope_id: str, allowed: list[str], taken_ids, path="/draft") -> list[dict]:
    v = _V()
    if v.arr(draft, path, 1, 16):
        for i, row in enumerate(draft):
            check_draft_row(v, row, f"{path}/{i}", n, scope_id, allowed)
        _check_ids(v, [(r, f"{path}/{i}") for i, r in enumerate(draft)], taken_ids)
    _raise(v)
    return draft


def validate_public_rows(rows: Any, *, n: int, scope_id: str, taken_ids, path: str) -> list[dict]:
    v = _V()
    if v.arr(rows, path, 0, 256):
        for i, row in enumerate(rows):
            check_history_row(v, row, f"{path}/{i}", n, scope_id)
        _check_ids(v, [(r, f"{path}/{i}") for i, r in enumerate(rows)], taken_ids)
    _raise(v)
    return rows


def validate_targets(targets: Any, *, n: int, path="/targets") -> list[dict]:
    v = _V()
    if v.arr(targets, path, 1, 16):
        tids = set()
        for i, t in enumerate(targets):
            p = f"{path}/{i}"
            if v.obj(t, p, ("id", "left", "right")):
                if v.ident(t.get("id"), f"{p}/id"):
                    if t["id"] in tids:
                        v.err(f"{p}/id", f"duplicate target {t['id']!r}")
                    tids.add(t["id"])
                v.interval(t, p, n)
    _raise(v)
    return targets


def validate_policy(policy: Any, path="/policy") -> dict:
    v = _V()
    if v.obj(policy, path, ("id", "min_values", "allowed_modes")):
        v.ident(policy.get("id"), f"{path}/id")
        v.int_(policy.get("min_values"), f"{path}/min_values", 2, 100)
        am = policy.get("allowed_modes")
        if v.arr(am, f"{path}/allowed_modes", 1, 3) and (any(m not in DRAFT_MODES for m in am) or len(set(am)) != len(am)):
            v.err(f"{path}/allowed_modes", "must be a non-empty set drawn from exact, nearest5, nearest10")
    _raise(v)
    return policy


def require_fields(body: Any, required, optional=(), path="") -> dict:
    v = _V()
    v.obj(body, path, required, optional)
    _raise(v)
    return body
