"""Difference-constraint solver over prefix boundaries.

Edge u->v with weight w states P[v] <= P[u] + w. Shortest signed path weights
give tight bounds on P[b] - P[a]; see docs/METHODOLOGY.md for the proof."""
from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Edge:
    id: str
    u: int
    v: int
    w: int
    src: str
    kind: str  # upper | lower | nonneg | pin
    rev: int = 0
    staged: bool = False

    def to_dict(self) -> dict:
        return asdict(self)


def compile_fact(src: str, left: int, right: int, lo: int, hi: int, *, rev: int = 0, staged: bool = False) -> list[Edge]:
    """L <= P[right] - P[left] <= U as two opposing edges."""
    return [
        Edge(f"{src}:upper", left, right, hi, src, "upper", rev, staged),
        Edge(f"{src}:lower", right, left, -lo, src, "lower", rev, staged),
    ]


def nonneg_edges(n_bins: int) -> list[Edge]:
    return [Edge(f"nonnegative:{k}", k + 1, k, 0, "nonnegative", "nonneg") for k in range(n_bins)]


class SolveResult:
    __slots__ = ("dist", "pred", "cycle")

    def __init__(self, dist, pred, cycle):
        self.dist = dist
        self.pred = pred
        self.cycle = cycle


def bellman_ford(num_nodes: int, edges: list[Edge], source: int | None = None) -> SolveResult:
    """source=None adds a virtual source with zero-cost edges to every node,
    so a negative cycle anywhere (even disconnected) is detected."""
    us = [e.u for e in edges]
    vs = [e.v for e in edges]
    ws = [e.w for e in edges]
    m = len(edges)
    if source is None:
        dist = [0] * num_nodes
        passes = num_nodes
    else:
        dist = [None] * num_nodes
        dist[source] = 0
        passes = num_nodes - 1
    pred: list[int | None] = [None] * num_nodes
    for _ in range(passes):
        changed = False
        for i in range(m):
            du = dist[us[i]]
            if du is None:
                continue
            nd = du + ws[i]
            dv = dist[vs[i]]
            # Strict improvement only, so ties keep the earliest edge in input order.
            if dv is None or nd < dv:
                dist[vs[i]] = nd
                pred[vs[i]] = i
                changed = True
        if not changed:
            return SolveResult(dist, pred, None)
    for i in range(m):
        du = dist[us[i]]
        if du is not None and (dist[vs[i]] is None or du + ws[i] < dist[vs[i]]):
            pred[vs[i]] = i
            return SolveResult(dist, pred, _extract_cycle(num_nodes, edges, pred, vs[i]))
    return SolveResult(dist, pred, None)


def _extract_cycle(num_nodes, edges, pred, start):
    x = start
    for _ in range(num_nodes):
        p = pred[x]
        if p is None:
            return [edges[pred[start]]] if pred[start] is not None else []
        x = edges[p].u
    cycle = []
    y = x
    while True:
        p = pred[y]
        cycle.append(edges[p])
        y = edges[p].u
        if y == x or len(cycle) > num_nodes:
            break
    cycle.reverse()
    return cycle


def trace(pred, edges, start, end) -> list[Edge] | None:
    if start == end:
        return []
    path = []
    x = end
    seen = set()
    while x != start:
        p = pred[x]
        if p is None or x in seen:
            return None
        seen.add(x)
        path.append(edges[p])
        x = edges[p].u
    path.reverse()
    return path


def find_conflict(num_nodes: int, edges: list[Edge]) -> list[Edge] | None:
    return bellman_ford(num_nodes, edges, None).cycle


def interval_bounds(num_nodes: int, edges: list[Edge], a: int, b: int):
    """Tight bounds on P[b]-P[a]. Assumes the system is feasible.
    Returns (lower, upper_or_None, lower_path, upper_path)."""
    up = bellman_ford(num_nodes, edges, a)
    lo = bellman_ford(num_nodes, edges, b)
    if up.cycle or lo.cycle:
        raise RuntimeError("bounds requested on an infeasible system")
    upper = up.dist[b]
    lower_d = lo.dist[a]
    if lower_d is None:
        raise RuntimeError("no lower path; nonnegativity edges are missing")
    upper_path = trace(up.pred, edges, a, b) if upper is not None else None
    lower_path = trace(lo.pred, edges, b, a)
    return -lower_d, upper, lower_path, upper_path


def potentials(num_nodes: int, edges: list[Edge]) -> list[int] | None:
    r = bellman_ford(num_nodes, edges, None)
    if r.cycle:
        return None
    return [d - r.dist[0] for d in r.dist]
