"""Two-way table check: rows x columns of counts with every row and column total published.

Hidden cells form a bipartite graph between row lines and column lines, stored in a Relate file
per check. What a reader can infer about a hidden cell is a transportation problem: the hidden
cells of each row must add up to the row total minus its shown cells, and likewise for columns.
Bounds come from max-flow on the graph read back from Relate; flows with integer capacities have
integer solutions and the feasible values of one cell form an interval, so every integer between
the bounds is attainable.
"""
from __future__ import annotations

import secrets
import time
from collections import deque
from pathlib import Path

import relate

from .validate import ValidationFailure

MAX_LINES = 12
MAX_HIDDEN = 60
MAX_VALUE = 10**9

HIDDEN_READ = (
    "MATCH (r:Line {axis: 'row'})-[h:HIDDEN]->(c:Line {axis: 'col'}) "
    "RETURN r.i AS r, c.i AS c ORDER BY r.i, c.i"
)
LINE_READ = "MATCH (l:Line) RETURN l.axis AS axis, l.i AS i, l.name AS name, l.total AS total, l.residual AS residual ORDER BY l.axis, l.i"


def _fail(errors):
    raise ValidationFailure("INVALID", errors)


def validate(doc) -> dict:
    errs = []
    if not isinstance(doc, dict):
        _fail([{"path": "/", "message": "must be an object"}])
    rows, cols, cells, hidden = doc.get("rows"), doc.get("cols"), doc.get("cells"), doc.get("hidden")
    for key, names in (("rows", rows), ("cols", cols)):
        if not isinstance(names, list) or not 1 <= len(names) <= MAX_LINES:
            errs.append({"path": f"/{key}", "message": f"must list 1 to {MAX_LINES} names"})
        elif any(not isinstance(x, str) or not x.strip() or len(x) > 40 for x in names):
            errs.append({"path": f"/{key}", "message": "names must be non-empty text of at most 40 characters"})
    if errs:
        _fail(errs)
    if len(rows) * len(cols) < 2:
        _fail([{"path": "/", "message": "a table needs at least two cells"}])
    for key, grid in (("cells", cells), ("hidden", hidden)):
        if not isinstance(grid, list) or len(grid) != len(rows) or any(not isinstance(r, list) or len(r) != len(cols) for r in grid):
            _fail([{"path": f"/{key}", "message": f"must be a {len(rows)} x {len(cols)} grid"}])
    for i, r in enumerate(cells):
        for j, v in enumerate(r):
            if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= MAX_VALUE:
                errs.append({"path": f"/cells/{i}/{j}", "message": "must be a whole number from 0 to 1,000,000,000"})
            if not isinstance(hidden[i][j], bool):
                errs.append({"path": f"/hidden/{i}/{j}", "message": "must be true or false"})
    floor = doc.get("floor", 6)
    if isinstance(floor, bool) or not isinstance(floor, int) or not 2 <= floor <= 100:
        errs.append({"path": "/floor", "message": "must be a whole number from 2 to 100"})
    if errs:
        _fail(errs)
    n_hidden = sum(map(sum, hidden))
    if not 1 <= n_hidden <= MAX_HIDDEN:
        _fail([{"path": "/hidden", "message": f"hide between 1 and {MAX_HIDDEN} cells"}])
    title = doc.get("title") if isinstance(doc.get("title"), str) else ""
    return {"title": title.strip()[:80] or "Two-way table", "rows": [x.strip() for x in rows], "cols": [x.strip() for x in cols],
            "cells": cells, "hidden": hidden, "floor": floor, "suggest": doc.get("suggest") is True}


# ---- max-flow core -------------------------------------------------------------------------

def _maxflow(cap: dict, s, t) -> int:
    flow = 0
    res = {u: dict(vs) for u, vs in cap.items()}
    for u, vs in cap.items():
        for v in vs:
            res.setdefault(v, {}).setdefault(u, 0)
    while True:
        parent = {s: None}
        dq = deque([s])
        while dq and t not in parent:
            u = dq.popleft()
            for v, c in res[u].items():
                if c > 0 and v not in parent:
                    parent[v] = u
                    dq.append(v)
        if t not in parent:
            return flow
        aug, v = None, t
        while parent[v] is not None:
            u = parent[v]
            aug = res[u][v] if aug is None else min(aug, res[u][v])
            v = u
        v = t
        while parent[v] is not None:
            u = parent[v]
            res[u][v] -= aug
            res[v][u] += aug
            v = u
        flow += aug


def _network(a, b, edges, skip=None, dec=None):
    """Source -> row i (a_i) -> col j (hidden cell) -> sink (b_j). `dec` lowers one row and one column supply."""
    inf = sum(a) + 1
    cap: dict = {"s": {}, "t": {}}
    for i, x in enumerate(a):
        cap["s"][("r", i)] = x - (dec[2] if dec and dec[0] == i else 0)
        cap.setdefault(("r", i), {})
    for j, x in enumerate(b):
        cap.setdefault(("c", j), {})["t"] = x - (dec[2] if dec and dec[1] == j else 0)
    for (i, j) in edges:
        if (i, j) != skip:
            cap[("r", i)][("c", j)] = inf
    return cap


def cell_bounds(a: list[int], b: list[int], edges: list[tuple[int, int]], e: tuple[int, int]) -> tuple[int, int]:
    total = sum(a)
    lo = total - _maxflow(_network(a, b, edges, skip=e), "s", "t")

    def feasible(x):
        return _maxflow(_network(a, b, edges, skip=e, dec=(e[0], e[1], x)), "s", "t") == total - x

    hi_cap = min(a[e[0]], b[e[1]])
    lo_ok, hi = lo, hi_cap
    while lo_ok < hi:  # largest feasible x; the feasible set is an interval containing lo
        mid = (lo_ok + hi + 1) // 2
        if feasible(mid):
            lo_ok = mid
        else:
            hi = mid - 1
    return lo, lo_ok


def _loop(edges: list[tuple[int, int]], e: tuple[int, int]) -> list[tuple[int, int]]:
    """A cycle of hidden cells through e, as cells; empty when e is a bridge (then it is always determined)."""
    adj: dict = {}
    for (i, j) in edges:
        if (i, j) == e:
            continue
        adj.setdefault(("r", i), []).append((("c", j), (i, j)))
        adj.setdefault(("c", j), []).append((("r", i), (i, j)))
    start, goal = ("r", e[0]), ("c", e[1])
    prev = {start: None}
    dq = deque([start])
    while dq:
        u = dq.popleft()
        if u == goal:
            break
        for v, cell in adj.get(u, []):
            if v not in prev:
                prev[v] = (u, cell)
                dq.append(v)
    if goal not in prev:
        return []
    path, v = [], goal
    while prev[v] is not None:
        u, cell = prev[v]
        path.append(cell)
        v = u
    return [e] + path[::-1]


def audit(t: dict, hidden: list[list[bool]]) -> dict:
    rows, cols, cells, floor = t["rows"], t["cols"], t["cells"], t["floor"]
    a = [sum(v for j, v in enumerate(r) if hidden[i][j]) for i, r in enumerate(cells)]
    b = [sum(cells[i][j] for i in range(len(rows)) if hidden[i][j]) for j in range(len(cols))]
    edges = [(i, j) for i in range(len(rows)) for j in range(len(cols)) if hidden[i][j]]
    return _audit(t, a, b, edges, floor)


def _audit(t, a, b, edges, floor) -> dict:
    rows, cols, cells = t["rows"], t["cols"], t["cells"]
    out = []
    for e in edges:
        lo, hi = cell_bounds(a, b, edges, e)
        count = hi - lo + 1
        status = "EXACT" if count == 1 else "NARROW" if count < floor else "ELIGIBLE"
        i, j = e
        row_hidden = [x for x in edges if x[0] == i]
        col_hidden = [x for x in edges if x[1] == j]
        how = None
        if count == 1:
            if len(row_hidden) == 1:
                how = {"line": "row", "name": rows[i], "total": sum(cells[i]), "shown": sum(cells[i]) - a[i], "value": lo}
            elif len(col_hidden) == 1:
                ct = sum(cells[k][j] for k in range(len(rows)))
                how = {"line": "col", "name": cols[j], "total": ct, "shown": ct - b[j], "value": lo}
        out.append({"r": i, "c": j, "lower": lo, "upper": hi, "count": count, "status": status,
                    "loop": [list(x) for x in _loop(edges, e)], "how": how})
    eligible = all(x["status"] == "ELIGIBLE" for x in out)
    return {"cells": out, "eligible": eligible, "decision": "ELIGIBLE" if eligible else "HOLD"}


def suggest(t: dict, max_steps: int = 20) -> dict:
    """Greedy complementary suppression: keep hiding the shown cell that fixes the most failing
    hidden cells (ties: smallest value), preferring cells in the same row or column as a failure."""
    hidden = [r[:] for r in t["hidden"]]
    added: list[list[int]] = []
    res = audit(t, hidden)
    for _ in range(max_steps):
        failing = [x for x in res["cells"] if x["status"] != "ELIGIBLE"]
        if not failing:
            return {"added": added, "result": res, "hidden": hidden, "complete": True}
        lines = {("r", x["r"]) for x in failing} | {("c", x["c"]) for x in failing}
        shown = [(i, j) for i in range(len(t["rows"])) for j in range(len(t["cols"])) if not hidden[i][j]]
        near = [x for x in shown if ("r", x[0]) in lines or ("c", x[1]) in lines] or shown
        if not near or sum(map(sum, hidden)) >= MAX_HIDDEN:
            break
        best = None
        for (i, j) in near:
            hidden[i][j] = True
            r2 = audit(t, hidden)
            hidden[i][j] = False
            bad = sum(1 for x in r2["cells"] if x["status"] != "ELIGIBLE")
            short = sum(max(0, t["floor"] - x["count"]) for x in r2["cells"])
            key = (bad, short, t["cells"][i][j])
            if best is None or key < best[0]:
                best = (key, (i, j), r2)
        (_, (i, j), res) = best
        hidden[i][j] = True
        added.append([i, j])
    return {"added": added, "result": res, "hidden": hidden, "complete": res["eligible"]}


# ---- Relate storage --------------------------------------------------------------------------

def _store(path: Path, t: dict) -> None:
    conn = relate.connect(str(path))
    conn.autocommit = False
    try:
        rows, cols, cells, hidden = t["rows"], t["cols"], t["cells"], t["hidden"]
        lines = [{"axis": "row", "i": i, "name": n, "total": sum(cells[i]),
                  "residual": sum(v for j, v in enumerate(cells[i]) if hidden[i][j])} for i, n in enumerate(rows)]
        lines += [{"axis": "col", "i": j, "name": n, "total": sum(cells[i][j] for i in range(len(rows))),
                   "residual": sum(cells[i][j] for i in range(len(rows)) if hidden[i][j])} for j, n in enumerate(cols)]
        conn.execute("CREATE (:Table {title: $title, floor: $floor, rows: $nr, cols: $nc})",
                     {"title": t["title"], "floor": t["floor"], "nr": len(rows), "nc": len(cols)})
        conn.execute("UNWIND $ls AS l CREATE (:Line {axis: l.axis, i: l.i, name: l.name, total: l.total, residual: l.residual})", {"ls": lines})
        shown = [{"r": i, "c": j, "v": cells[i][j]} for i in range(len(rows)) for j in range(len(cols)) if not hidden[i][j]]
        hid = [{"r": i, "c": j} for i in range(len(rows)) for j in range(len(cols)) if hidden[i][j]]
        # Shown cells keep their published value; hidden cells are stored only as edges, never with their value.
        conn.execute("UNWIND $cs AS x MATCH (r:Line {axis: 'row', i: x.r}), (c:Line {axis: 'col', i: x.c}) CREATE (r)-[:SHOWN {value: x.v}]->(c)", {"cs": shown})
        conn.execute("UNWIND $cs AS x MATCH (r:Line {axis: 'row', i: x.r}), (c:Line {axis: 'col', i: x.c}) CREATE (r)-[:HIDDEN]->(c)", {"cs": hid})
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()


def _read(path: Path) -> dict:
    conn = relate.connect(str(path), read_only=True)
    try:
        t0 = time.perf_counter()
        lines = conn.execute(LINE_READ, {}).fetchall()
        edges = conn.execute(HIDDEN_READ, {}).fetchall()
        ms = (time.perf_counter() - t0) * 1000
    finally:
        conn.close()
    a = [x["residual"] for x in lines if x["axis"] == "row"]
    b = [x["residual"] for x in lines if x["axis"] == "col"]
    return {"a": a, "b": b, "edges": [(x["r"], x["c"]) for x in edges], "read_ms": round(ms, 2), "lines": len(lines)}


def run_check(wdir: Path, doc) -> dict:
    t = validate(doc)
    folder = Path(wdir) / "tables"
    folder.mkdir(parents=True, exist_ok=True)
    tid = "table-" + secrets.token_hex(4)
    path = folder / f"{tid}.rl"
    _store(path, t)
    g = _read(path)
    t0 = time.perf_counter()
    result = _audit(t, g["a"], g["b"], g["edges"], t["floor"])
    solve_ms = round((time.perf_counter() - t0) * 1000, 2)
    out = {"id": tid, "file": f"workspace/tables/{tid}.rl", "title": t["title"], "rows": t["rows"], "cols": t["cols"],
           "floor": t["floor"], "hidden": t["hidden"], "result": result,
           "graph": {"lines": g["lines"], "hidden_edges_read": len(g["edges"]), "read_ms": g["read_ms"], "solve_ms": solve_ms,
                     "query": HIDDEN_READ}}
    if t["suggest"] and not result["eligible"]:
        s = suggest(t)
        out["suggestion"] = {"added": s["added"], "complete": s["complete"], "result": s["result"], "hidden": s["hidden"]}
    return out
