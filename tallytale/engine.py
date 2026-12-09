"""Batch evaluation: feasibility, bounds per target, decision table, proof
terms and verified witnesses. Pure functions over rows read from the graph."""
from __future__ import annotations

from . import ENGINE_VERSION
from .solver import Edge, find_conflict, interval_bounds
from .transform import MODE_FINENESS, band, describe, publish
from .verify import verify_path, verify_population
from .witness import construct

PRIORITY = ["ALREADY_EXPOSED", "EXACT", "BASELINE_NARROW", "NARROW", "UNBOUNDED", "ELIGIBLE"]
HOLD_STATES = set(PRIORITY[:-1])
STATUS_TEXT = {
    "ALREADY_EXPOSED": "Already exposed before this batch",
    "EXACT": "This batch determines a single value",
    "BASELINE_NARROW": "Already narrower than the policy floor before this batch",
    "NARROW": "Too few possible values under the policy floor",
    "UNBOUNDED": "No upper limit from these reports (held under the demo policy)",
    "ELIGIBLE": "Eligible under this demo rule",
}
PRE_STATES = {
    "INVALID": "The input does not match the case contract.",
    "OUT_OF_SCOPE": "A row refers to a different scope.",
    "INCOMPLETE": "The case does not declare a complete history, so unknown context cannot pass.",
    "INCONSISTENT_HISTORY": "The recorded history contradicts itself.",
    "INCONSISTENT_DRAFT": "The private exact draft contradicts the recorded history.",
    "INTERNAL_ERROR": "The proof could not be completed or verified, so nothing can be recorded.",
}


def _range(lower: int, upper: int | None) -> dict:
    if upper is None:
        return {"lower": lower, "upper": None, "state": "unbounded", "count": None,
                "text": f"at least {lower:,}; no upper limit from these reports"}
    count = upper - lower + 1
    return {"lower": lower, "upper": upper, "state": "exact" if count == 1 else "range", "count": count,
            "text": f"exactly {lower:,}" if count == 1 else f"{lower:,} to {upper:,}"}


def _term(e: Edge, facts: dict) -> dict:
    f = facts.get(e.src)
    t = {"edge_id": e.id, "src": e.src, "from": e.u, "to": e.v, "weight": e.w, "kind": e.kind,
         "revision": e.rev, "staged": e.staged}
    if e.kind == "upper":
        t.update(sign="+", bound="U", why="forward along the report: adds its upper limit")
    elif e.kind == "lower":
        t.update(sign="-", bound="L", why="backward along the report: subtracts its lower limit, because a reader may remove a known block from a larger one")
    elif e.kind == "nonneg":
        t.update(sign="0", bound="0", why=f"bin {e.v} cannot be negative, so stepping from boundary {e.u} back to {e.v} costs nothing")
    else:
        t.update(sign="pin", bound="pin", why="temporary pin used only to build a possible population")
    if f:
        t.update(row_left=f["left"], row_right=f["right"], mode=f["mode"], display=f["display"],
                 label=f.get("label"), locator=f.get("locator"), fact_text=describe(f["mode"], f["display"]))
    return t


def _edge_index(edges):
    return {e.id: (e.u, e.v, e.w) for e in edges}


def _path_dicts(path):
    return [e.to_dict() for e in path] if path is not None else None


def target_status(base: dict, prop: dict, floor: int) -> tuple[str, list[str]]:
    failed = []
    if base["state"] == "exact":
        failed.append("ALREADY_EXPOSED")
    if prop["state"] == "exact" and base["state"] != "exact":
        failed.append("EXACT")
    if base["count"] is not None and base["state"] != "exact" and base["count"] < floor:
        failed.append("BASELINE_NARROW")
    if prop["count"] is not None and prop["state"] != "exact" and prop["count"] < floor:
        failed.append("NARROW")
    if prop["state"] == "unbounded":
        failed.append("UNBOUNDED")
    status = next((p for p in PRIORITY if p in failed), "ELIGIBLE")
    return status, failed


def assess_target(num_nodes, base_edges, prop_edges, target, public_facts, floor, n_bins):
    a, b = target["left"], target["right"]
    facts = {f["id"]: f for f in public_facts}
    bl, bu, _, _ = interval_bounds(num_nodes, base_edges, a, b)
    pl, pu, lpath, upath = interval_bounds(num_nodes, prop_edges, a, b)
    base, prop = _range(bl, bu), _range(pl, pu)
    status, failed = target_status(base, prop, floor)
    idx = _edge_index(prop_edges)
    checks = {"lower_path": verify_path(_path_dicts(lpath), idx, b, a, -pl)}
    if pu is not None:
        checks["upper_path"] = verify_path(_path_dicts(upath), idx, a, b, pu)
    if prop["state"] == "exact":
        values = [pl]
    elif prop["state"] == "range":
        values = [pl, pu]
    else:
        values = [pl, pl + 1]
    witnesses = []
    for k in values:
        pop = construct(num_nodes, prop_edges, a, b, k)
        vchecks = verify_population(pop, public_facts, n_bins, a, b, k) if pop is not None else [{"check": "construct", "ok": False, "detail": "no population"}]
        # Receipts carry only failures; the full per-fact list is served on demand by the witness endpoint.
        witnesses.append({"value": k, "population": pop, "verified": all(c["ok"] for c in vchecks), "checks_run": len(vchecks),
                          "failed_checks": [c for c in vchecks if not c["ok"]], "label": "Possible population"})
    verified = all(c["ok"] for c in checks.values()) and all(w["verified"] for w in witnesses)
    upper_terms = [_term(e, facts) for e in upath] if upath is not None else None
    lower_terms = [_term(e, facts) for e in lpath]
    staged_srcs = sorted({t["src"] for t in (upper_terms or []) + lower_terms if t["staged"]})
    recorded_srcs = sorted({t["src"] for t in (upper_terms or []) + lower_terms if not t["staged"] and t["kind"] in ("upper", "lower")})
    return {
        "target": target["id"], "left": a, "right": b,
        "baseline": base, "proposed": prop, "status": status, "status_text": STATUS_TEXT[status],
        "failed_conditions": failed,
        "upper_terms": upper_terms, "lower_terms": lower_terms,
        "uses_nonnegativity": any(t["kind"] == "nonneg" for t in (upper_terms or []) + lower_terms),
        "changed_by": staged_srcs, "depends_on": recorded_srcs,
        "path_checks": checks, "witnesses": witnesses, "verified": verified,
    }


def overall(statuses: list[str]) -> str:
    return min(statuses, key=PRIORITY.index) if statuses else "ELIGIBLE"


def cycle_report(cycle: list[Edge], facts: dict) -> dict:
    return {"edges": [_term(e, facts) for e in cycle], "total": sum(e.w for e in cycle),
            "sources": sorted({e.src for e in cycle if e.kind != "nonneg"})}


def evaluate(*, n_bins: int, targets: list[dict], policy: dict, history_complete: bool,
             base_edges: list[Edge], private_edges: list[Edge] | None, public_edges: list[Edge],
             base_facts: list[dict], public_draft_facts: list[dict]) -> dict:
    """base_edges include nonnegativity; private_edges / public_edges are the
    staged draft edges only (as read back from the graph)."""
    num_nodes = n_bins + 1
    res = {"engine": ENGINE_VERSION, "policy": {"id": policy["id"], "min_values": policy["min_values"]},
           "targets": [], "conflict": None, "private_conflict": None}
    if not history_complete:
        return res | {"decision": "INCOMPLETE", "decision_text": PRE_STATES["INCOMPLETE"], "eligible": False}
    facts_all = {f["id"]: f for f in base_facts + public_draft_facts}
    cyc = find_conflict(num_nodes, base_edges)
    if cyc is not None:
        return res | {"decision": "INCONSISTENT_HISTORY", "decision_text": PRE_STATES["INCONSISTENT_HISTORY"],
                      "eligible": False, "conflict": cycle_report(cyc, facts_all)}
    if private_edges is not None:
        cyc = find_conflict(num_nodes, base_edges + private_edges)
        if cyc is not None:
            # Private exact values: report sources and direction, not the values.
            return res | {"decision": "INCONSISTENT_DRAFT", "decision_text": PRE_STATES["INCONSISTENT_DRAFT"],
                          "eligible": False, "private_conflict": {"sources": sorted({e.src for e in cyc if e.kind != 'nonneg'}),
                                                                  "edges": [{"src": e.src, "kind": e.kind, "from": e.u, "to": e.v} for e in cyc]}}
    prop_edges = base_edges + public_edges
    cyc = find_conflict(num_nodes, prop_edges)
    if cyc is not None:
        return res | {"decision": "INTERNAL_ERROR", "decision_text": PRE_STATES["INTERNAL_ERROR"], "eligible": False,
                      "conflict": cycle_report(cyc, facts_all)}
    public_facts = base_facts + public_draft_facts
    floor = policy["min_values"]
    for t in targets:
        res["targets"].append(assess_target(num_nodes, base_edges, prop_edges, t, public_facts, floor, n_bins))
    if not all(t["verified"] for t in res["targets"]):
        return res | {"decision": "INTERNAL_ERROR", "decision_text": "A proof path or possible population failed independent verification.", "eligible": False}
    d = overall([t["status"] for t in res["targets"]])
    return res | {"decision": d, "decision_text": STATUS_TEXT[d], "eligible": d == "ELIGIBLE"}


def draft_public_rows(draft: list[dict]) -> list[dict]:
    """The public projection of a draft: display and band, never the exact value."""
    out = []
    for r in draft:
        d = publish(r["mode"], r["exact_value"])
        lo, hi = band(r["mode"], d)
        out.append({"id": r["id"], "left": r["left"], "right": r["right"], "mode": r["mode"], "display": d,
                    "implied": [lo, hi], "text": describe(r["mode"], d)})
    return out


def finest_passing(options: list[dict]) -> dict | None:
    passing = [o for o in options if o["result"].get("eligible")]
    return min(passing, key=lambda o: MODE_FINENESS[o["mode"]]) if passing else None
