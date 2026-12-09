"""Independent checks. Deliberately avoids the solver and transform modules so a
bug in either cannot certify its own output."""
from __future__ import annotations

from itertools import accumulate


def _shown(mode: str, x: int) -> int:
    if mode == "exact":
        return x
    step = {"nearest5": 5, "nearest10": 10}[mode]
    # Half-up via quotient and remainder, a different formulation from transform.round_half_up.
    q, r = divmod(x, step)
    return (q + (1 if 2 * r >= step else 0)) * step


def consistent(mode: str, display: int, x: int) -> bool:
    if mode == "below":
        return 0 <= x < display
    return _shown(mode, x) == display


def verify_population(pop, facts, n_bins: int, target_left: int, target_right: int, value: int) -> list[dict]:
    checks = []
    shape_ok = isinstance(pop, list) and len(pop) == n_bins and all(isinstance(x, int) and not isinstance(x, bool) for x in pop)
    checks.append({"check": "shape", "ok": shape_ok, "detail": f"{n_bins} integer bins"})
    if not shape_ok:
        return checks
    checks.append({"check": "nonnegative", "ok": all(x >= 0 for x in pop), "detail": "every bin >= 0"})
    pre = [0, *accumulate(pop)]
    for f in facts:
        s = pre[f["right"]] - pre[f["left"]]
        checks.append({"check": f"fact:{f['id']}", "ok": consistent(f["mode"], f["display"], s),
                       "detail": f"[{f['left']},{f['right']}) sums to {s}; shown as {f['mode']} {f['display']}"})
    t = sum(pop[target_left:target_right])
    checks.append({"check": "target", "ok": t == value, "detail": f"target sums to {t}, expected {value}"})
    return checks


def verify_path(path, edge_index: dict, start: int, end: int, expected: int) -> dict:
    """path: list of edge dicts; edge_index: id -> (u, v, w) as read from the graph."""
    at = start
    total = 0
    for e in path:
        stored = edge_index.get(e["id"])
        if stored is None or tuple(stored) != (e["u"], e["v"], e["w"]):
            return {"ok": False, "detail": f"edge {e['id']} not found in graph read"}
        if e["u"] != at:
            return {"ok": False, "detail": f"path breaks at {e['id']}"}
        at = e["v"]
        total += e["w"]
    ok = at == end and total == expected
    return {"ok": ok, "detail": f"{len(path)} steps sum to {total}; expected {expected}"}
