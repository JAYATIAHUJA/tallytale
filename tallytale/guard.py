"""Guard for minimum-group-size rules on aggregate answers.

A dashboard, survey tool or analytics API answers questions such as "average score for the Paris
office" only when the group has at least K people. Each answer is safe on its own, but two answers
can be subtracted: "Paris" minus "Paris, 1 year or more" is the one person who joined this year.

The guard keeps a ledger of every group that has been answered, one embedded Relate file per
ledger, with (:Answer)-[:INCLUDES]->(:Member) relationships. It never sees the values being
aggregated, only who is in each group. Before a new answer is served it reads the ledger back with
Cypher and asks whether any group of fewer than K people now has its total pinned down by adding
and subtracting answered totals.

Why the check is exact: every combination of answered totals is constant on each "cell" of members
that belong to exactly the same answered groups. So a group whose total can be worked out is a
union of whole cells, and only unions with fewer than K members matter. The guard enumerates those
unions and solves for integer-free rational coefficients by exact Gaussian elimination; the
coefficients are the proof shown to the user (for example +Q1 - Q2).
"""
from __future__ import annotations

import re
import threading
import time
from fractions import Fraction
from itertools import combinations
from pathlib import Path

import relate

from .validate import ValidationFailure

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
MEMBER_RE = re.compile(r"^[A-Za-z0-9._:@-]{1,64}$")
MAX_MEMBERS = 5000
MAX_ANSWERS = 500
MAX_UNIONS = 50000

ANSWER_READ = "MATCH (a:Answer)-[:INCLUDES]->(m:Member) RETURN a.n AS n, m.id AS member ORDER BY a.n"
META_READ = "MATCH (l:Ledger) RETURN l.min_group AS min_group, l.title AS title"
LABEL_READ = "MATCH (a:Answer) RETURN a.n AS n, a.label AS label, a.size AS size, a.at AS at ORDER BY a.n"

_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _fail(path, message):
    raise ValidationFailure("INVALID", [{"path": path, "message": message}])


def _lock(path: Path) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(str(path.resolve()), threading.Lock())


# ---- core ----------------------------------------------------------------------------------

def _cells(groups: list[frozenset]) -> list[tuple[frozenset, tuple[int, ...]]]:
    """Members grouped by exactly which answered groups contain them."""
    sig: dict[tuple[int, ...], set] = {}
    for m in set().union(*groups) if groups else set():
        key = tuple(j for j, g in enumerate(groups) if m in g)
        sig.setdefault(key, set()).add(m)
    return [(frozenset(ms), key) for key, ms in sorted(sig.items(), key=lambda kv: (len(kv[1]), sorted(kv[1])))]


def _solve(groups_n: int, cells: list[tuple[frozenset, tuple[int, ...]]], target: set[int]) -> list[Fraction] | None:
    """Coefficients c with sum_j c_j * [cell in group j] == [cell in target] for every cell, or None."""
    rows = []
    for ci, (_, key) in enumerate(cells):
        row = [Fraction(0)] * groups_n
        for j in key:
            row[j] = Fraction(1)
        rows.append(row + [Fraction(1 if ci in target else 0)])
    pivots, r = [], 0
    for col in range(groups_n):
        p = next((i for i in range(r, len(rows)) if rows[i][col] != 0), None)
        if p is None:
            continue
        rows[r], rows[p] = rows[p], rows[r]
        pv = rows[r][col]
        rows[r] = [v / pv for v in rows[r]]
        for i in range(len(rows)):
            if i != r and rows[i][col] != 0:
                f = rows[i][col]
                rows[i] = [a - f * b for a, b in zip(rows[i], rows[r])]
        pivots.append(col)
        r += 1
    if any(rows[i][-1] != 0 for i in range(r, len(rows))):
        return None
    coef = [Fraction(0)] * groups_n
    for i, col in enumerate(pivots):
        coef[col] = rows[i][-1]
    return coef


def exposed_groups(groups: list[frozenset], k: int) -> list[dict]:
    """Every group of 1..k-1 members whose total follows from the answered totals, with a proof."""
    cells = _cells(groups)
    small = [i for i, (ms, _) in enumerate(cells) if len(ms) < k]
    found, tried = [], 0
    for size in range(1, k):
        for combo in combinations(small, size):
            n = sum(len(cells[i][0]) for i in combo)
            if n >= k:
                continue
            tried += 1
            if tried > MAX_UNIONS:
                raise ValidationFailure("TOO_COMPLEX", [{"path": "/", "message": "too many overlapping groups to check exactly"}])
            coef = _solve(len(groups), cells, set(combo))
            if coef is not None:
                members = sorted(set().union(*(cells[i][0] for i in combo)))
                if not any(set(f["members"]) == set(members) for f in found):
                    found.append({"members": members, "coefficients": coef})
    return found


def decide(answered: list[frozenset], candidate: frozenset, k: int) -> dict:
    if len(candidate) == 0:
        return {"allowed": True, "reason": "EMPTY", "exposed": []}
    if len(candidate) < k:
        return {"allowed": False, "reason": "TOO_SMALL", "exposed": [{"members": sorted(candidate), "terms": [{"answer": "this", "sign": 1}]}]}
    before = {frozenset(f["members"]) for f in exposed_groups(answered, k)} if answered else set()
    after = exposed_groups(answered + [candidate], k)
    new = [f for f in after if frozenset(f["members"]) not in before]
    out = []
    for f in new:
        terms = [{"answer": (j + 1) if j < len(answered) else "this", "sign": int(c) if c.denominator == 1 else str(c)}
                 for j, c in enumerate(f["coefficients"]) if c != 0]
        out.append({"members": f["members"], "terms": terms})
    return {"allowed": not out, "reason": "DIFFERENCING" if out else "OK", "exposed": out,
            "already_exposed": [sorted(m) for m in before]}


# ---- Relate ledger -------------------------------------------------------------------------

def _path(wdir: Path, lid: str) -> Path:
    if not isinstance(lid, str) or not ID_RE.match(lid):
        _fail("/ledger", "ledger id must be 1-40 lowercase letters, digits or dashes")
    return Path(wdir) / "guard" / f"{lid}.rl"


def create_ledger(wdir: Path, doc) -> dict:
    if not isinstance(doc, dict):
        _fail("/", "must be an object")
    lid = doc.get("id")
    k = doc.get("min_group", 5)
    if isinstance(k, bool) or not isinstance(k, int) or not 2 <= k <= 50:
        _fail("/min_group", "must be a whole number from 2 to 50")
    title = doc.get("title") if isinstance(doc.get("title"), str) else ""
    path = _path(wdir, lid)
    path.parent.mkdir(parents=True, exist_ok=True)
    with _lock(path):
        if path.exists():
            if doc.get("replace") is not True:
                _fail("/id", "a ledger with this id already exists")
            path.unlink()
        conn = relate.connect(str(path))
        try:
            conn.execute("CREATE (:Ledger {title: $t, min_group: $k})", {"t": title.strip()[:80] or lid, "k": k})
        finally:
            conn.close()
    return {"id": lid, "min_group": k, "file": f"workspace/guard/{lid}.rl", "answers": []}


def _read(path: Path) -> dict:
    conn = relate.connect(str(path), read_only=True)
    try:
        t0 = time.perf_counter()
        meta = conn.execute(META_READ, {}).fetchall()
        rows = conn.execute(ANSWER_READ, {}).fetchall()
        labels = conn.execute(LABEL_READ, {}).fetchall()
        ms = (time.perf_counter() - t0) * 1000
    finally:
        conn.close()
    groups: dict[int, set] = {x["n"]: set() for x in labels}
    for x in rows:
        groups[x["n"]].add(x["member"])
    order = sorted(groups)
    return {"min_group": meta[0]["min_group"], "title": meta[0]["title"], "groups": [frozenset(groups[n]) for n in order],
            "answers": [{"n": x["n"], "label": x["label"], "size": x["size"], "at": x["at"]} for x in labels],
            "includes_read": len(rows), "read_ms": round(ms, 2)}


def graph(wdir: Path, lid: str) -> dict:
    """Nodes and INCLUDES edges of a ledger, read with Cypher, plus the member classes the solver works on."""
    path = _path(wdir, lid)
    if not path.exists():
        return {"id": lid, "min_group": None, "answers": [], "members": [], "edges": [], "classes": [], "query": ANSWER_READ, "read_ms": 0}
    with _lock(path):
        g = _read(path)
    edges = [[a["n"], m] for a, grp in zip(g["answers"], g["groups"]) for m in sorted(grp)]
    classes = [{"members": sorted(ms), "views": [g["answers"][j]["n"] for j in key]} for ms, key in _cells(g["groups"])]
    return {"id": lid, "min_group": g["min_group"], "file": f"workspace/guard/{lid}.rl",
            "answers": [{"n": a["n"], "label": a["label"], "size": a["size"]} for a in g["answers"]],
            "members": sorted(set().union(*g["groups"])) if g["groups"] else [], "edges": edges, "classes": classes,
            "query": ANSWER_READ, "read_ms": g["read_ms"]}


def get_ledger(wdir: Path, lid: str) -> dict:
    path = _path(wdir, lid)
    if not path.exists():
        from .service import NotFound
        raise NotFound(f"no ledger named {lid}")
    with _lock(path):
        g = _read(path)
    return {"id": lid, "title": g["title"], "min_group": g["min_group"], "file": f"workspace/guard/{lid}.rl", "answers": g["answers"]}


def check(wdir: Path, lid: str, doc) -> dict:
    path = _path(wdir, lid)
    if not path.exists():
        from .service import NotFound
        raise NotFound(f"no ledger named {lid}")
    if not isinstance(doc, dict):
        _fail("/", "must be an object")
    members = doc.get("members")
    if not isinstance(members, list) or len(members) > MAX_MEMBERS or any(not isinstance(m, str) or not MEMBER_RE.match(m) for m in members):
        _fail("/members", f"must be a list of up to {MAX_MEMBERS} member ids (letters, digits and ._:@-)")
    if len(set(members)) != len(members):
        _fail("/members", "member ids must be unique")
    label = doc.get("label") if isinstance(doc.get("label"), str) else ""
    label = label.strip()[:120] or f"group of {len(members)}"
    commit = doc.get("commit", True) is True
    cand = frozenset(members)
    with _lock(path):
        g = _read(path)
        if len(g["groups"]) >= MAX_ANSWERS:
            raise ValidationFailure("LEDGER_FULL", [{"path": "/", "message": f"the ledger holds at most {MAX_ANSWERS} answers"}])
        k = g["min_group"]
        t0 = time.perf_counter()
        d = decide(g["groups"], cand, k)
        solve_ms = round((time.perf_counter() - t0) * 1000, 2)
        recorded = None
        if d["allowed"] and commit and cand:
            n = (max((a["n"] for a in g["answers"]), default=0)) + 1
            conn = relate.connect(str(path))
            conn.autocommit = False
            try:
                conn.execute("CREATE (:Answer {n: $n, label: $label, size: $size, at: $at})",
                             {"n": n, "label": label, "size": len(cand), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
                conn.execute("UNWIND $ms AS m MERGE (:Member {id: m})", {"ms": sorted(cand)})
                conn.execute("UNWIND $ms AS m MATCH (a:Answer {n: $n}), (x:Member {id: m}) CREATE (a)-[:INCLUDES]->(x)", {"ms": sorted(cand), "n": n})
                conn.commit()
            except BaseException:
                conn.rollback()
                raise
            finally:
                conn.close()
            recorded = n
    labels = {a["n"]: a["label"] for a in g["answers"]}
    for f in d["exposed"]:
        for t in f["terms"]:
            t["label"] = label if t["answer"] == "this" else labels.get(t["answer"], "")
    return {"ledger": lid, "label": label, "size": len(cand), "min_group": k, "allowed": d["allowed"], "reason": d["reason"],
            "exposed": d["exposed"], "recorded_as": recorded,
            "graph": {"answers_read": len(g["groups"]), "includes_read": g["includes_read"], "read_ms": g["read_ms"],
                      "solve_ms": solve_ms, "query": ANSWER_READ}}
