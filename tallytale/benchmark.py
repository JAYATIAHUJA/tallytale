"""Public-data benchmarks. The solver half sees only aggregates; the assessor
half compares its answers to official rows only after solving."""
from __future__ import annotations

import json
import tempfile
import threading
import time
from pathlib import Path

from . import ENGINE_VERSION
from . import graphstore as gs
from .canonical import digest
from .engine import draft_public_rows, evaluate
from .sources import NASA_ACK, load_snapshot
from . import templates as tpl

# The extract supplied with the project brief, kept to cross-check the pinned snapshot.
SUPPLIED_CENSUS_EXTRACT = """Alabama,5024279
Alaska,733391
Arizona,7151502
Arkansas,3011524
California,39538223
Colorado,5773714
Connecticut,3605944
Delaware,989948
District_of_Columbia,689545
Florida,21538187
Georgia,10711908
Hawaii,1455271
Idaho,1839106
Illinois,12812508
Indiana,6785528
Iowa,3190369
Kansas,2937880
Kentucky,4505836
Louisiana,4657757
Maine,1362359
Maryland,6177224
Massachusetts,7029917
Michigan,10077331
Minnesota,5706494
Mississippi,2961279
Missouri,6154913
Montana,1084225
Nebraska,1961504
Nevada,3104614
New_Hampshire,1377529
New_Jersey,9288994
New_Mexico,2117522
New_York,20201249
North_Carolina,10439388
North_Dakota,779094
Ohio,11799448
Oklahoma,3959353
Oregon,4237256
Pennsylvania,13002700
Rhode_Island,1097379
South_Carolina,5118425
South_Dakota,886667
Tennessee,6910840
Texas,29145505
Utah,3271616
Vermont,643077
Virginia,8631393
Washington,7705281
West_Virginia,1793716
Wisconsin,5893718
Wyoming,576851
Puerto_Rico,3285874"""
SUPPLIED_NASA = {"1501-1600": 228, "1601-1700": 248, "1701-1800": 251, "1801-1900": 242, "1901-2000": 228}


class Truth:
    """Assessor-only access to official rows. Never passed to the solver."""

    def __init__(self, snap: dict):
        self.snap = snap
        self.areas = [r for r in snap["census"] if r["kind"] == "area"]
        self.by_area = {r["area"]: r for r in self.areas}
        self.nasa = {r["period"]: r for r in snap["nasa"]}

    def census(self, area):
        return self.by_area[area]


def cross_check_supplied(snap: dict) -> dict:
    pinned = [(r["area"], r["population"]) for r in snap["census"] if r["kind"] == "area"]
    supplied = [(a, int(v)) for a, v in (line.split(",") for line in SUPPLIED_CENSUS_EXTRACT.splitlines())]
    nasa_ok = {r["period"]: r["all_eclipses"] for r in snap["nasa"]} == SUPPLIED_NASA
    tot = {r["kind"]: r["population"] for r in snap["census"] if r["kind"] != "area"}
    return {"census_rows_match": pinned == supplied, "census_rows": len(pinned), "nasa_match": nasa_ok,
            "total_50_dc": tot["total_50_dc"], "total_with_pr": tot["total_with_pr"],
            "sum_check_50_dc": sum(v for _, v in supplied[:51]) == tot["total_50_dc"],
            "sum_check_with_pr": sum(v for _, v in supplied) == tot["total_with_pr"]}


class Scratch:
    """Isolated worker: one temporary .rl, every evaluation inside a single
    transaction that is rolled back, so contexts never mix."""

    def __init__(self, folder: Path | None = None):
        self._tmp = None
        if folder is None:
            self._tmp = tempfile.TemporaryDirectory(prefix="tallytale-bench-")
            folder = Path(self._tmp.name)
        folder.mkdir(parents=True, exist_ok=True)
        self.path = folder / f"scratch-{int(time.time() * 1000)}.rl"
        self.owner = gs.Owner(self.path)
        self.lock = threading.Lock()

    def close(self):
        self.owner.close()
        if self._tmp:
            try:
                self._tmp.cleanup()
            except OSError:
                pass

    def evaluate(self, doc: dict, draft: list[dict], *, extra_history=()) -> dict:
        def run(conn):
            empty = gs.q(conn, "MATCH (n) RETURN count(n) AS n")[0]["n"]
            if empty:
                raise gs.GraphError("scratch store is not empty; isolation broken")
            try:
                n = len(doc["scope"]["bins"])
                rev = doc["revision"]
                gs.q(conn, "CREATE (:Release {rev: $rev, kind: 'scratch'})", {"rev": rev})
                gs.q(conn, "UNWIND range(0, $n) AS i CREATE (:Boundary {i: i})", {"n": n})
                hist = list(doc["history"]) + list(extra_history)
                rowp = gs._row_params(hist, rev, 0, default_label="Benchmark input")
                if rowp:
                    gs.q(conn, gs.CREATE_ROWS, {"rows": rowp})
                    gs.q(conn, gs.CREATE_EDGES, {"edges": gs._edge_params(rowp)})
                nn = [{"id": f"nonnegative:{k}", "u": k + 1, "v": k, "w": 0, "src": "nonnegative", "kind": "nonneg", "rev": 0,
                       "seq": gs.NONNEG_SEQ + k, "staged": False, "batch": "", "priv": False} for k in range(n)]
                gs.q(conn, gs.CREATE_EDGES, {"edges": nn})
                pub = draft_public_rows(draft)
                read = gs.staged_read(conn, base_rev=rev, public_rows=[{k: p[k] for k in ("id", "left", "right", "mode", "display")} for p in pub],
                                      private_rows=draft, batch="bench", keep=True)
            finally:
                conn.rollback()
            parts = gs.partition(read)
            return evaluate(n_bins=n, targets=doc["targets"], policy=doc["policy"], history_complete=doc["history_complete"],
                            base_edges=parts["base"], private_edges=parts["private"], public_edges=parts["public"],
                            base_facts=parts["base_facts"], public_draft_facts=parts["draft_facts"])
        with self.lock:
            return self.owner.call(run)


def _bounds(res, i=0):
    t = res["targets"][i]["proposed"]
    return t["lower"], t["upper"]


def census_pr(scratch: Scratch, snap: dict, truth: Truth | None = None) -> dict:
    doc, meta = tpl.census_pr(snap)
    draft = meta["drafts"]["default"]
    t0 = time.perf_counter()
    res = scratch.evaluate(doc, draft)
    base_only = scratch.evaluate(doc, [{**draft[0], "id": "NOOP", "left": 0, "right": 51, "exact_value": doc["history"][0]["display"]}])
    no_baseline = scratch.evaluate({**doc, "history": []}, draft)
    elapsed = (time.perf_counter() - t0) * 1000
    # Assessor: only now consult the held-out official row.
    truth = truth or Truth(snap)
    pr = truth.census("Puerto_Rico")
    lo, hi = _bounds(res)
    control = scratch.evaluate(doc, draft, extra_history=[{"id": "PR_ROW", "scope": doc["scope"]["id"], "left": 51, "right": 52,
                                                          "mode": "exact", "display": pr["population"]}])
    t = res["targets"][0]
    return {
        "name": "census-pr", "label": "Official observation; deliberately held-out target (simulated review)",
        "solver": {"decision": res["decision"], "lower": lo, "upper": hi,
                   "upper_terms": [{"src": x["src"], "sign": x["sign"], "weight": x["weight"]} for x in t["upper_terms"] or []],
                   "baseline": t["baseline"]},
        "official": {"value": pr["population"], "cell": pr["cell"], "row_label": pr["row_label"], "sheet": "Table 2"},
        "match": lo == hi == pr["population"],
        "controls": {
            "baseline_only": {"decision": base_only["decision"], "proposed": base_only["targets"][0]["proposed"]},
            "without_first_total": {"decision": no_baseline["decision"], "proposed": no_baseline["targets"][0]["proposed"]},
            "with_original_row": {"decision": control["decision"], "baseline": control["targets"][0]["baseline"]},
        },
        "elapsed_ms": round(elapsed, 1),
        "note": "Blind reconstruction benchmark with deliberately limited inputs. Not a Census Bureau privacy incident.",
    }


def windows(scratch: Scratch, snap: dict, truth: Truth | None = None) -> dict:
    truth = truth or Truth(snap)
    states = [r for r in snap["census"] if r["kind"] == "area" and r["area"] not in ("District_of_Columbia", "Puerto_Rico")]
    results = []
    t_all = time.perf_counter()
    for i in range(len(states) - 2):
        tri = states[i:i + 3]
        v = [r["population"] for r in tri]
        sid = f"w{i:02d}"
        doc = {"version": 1, "scope": {"id": sid, "snapshot": "census2020.T2.resident", "universe": "resident_population",
                                       "measure": "persons", "unit": "persons", "bins": [r["area"] for r in tri]},
               "revision": 1, "history_complete": True, "policy": dict(tpl.DEMO_POLICY),
               "targets": [{"id": "middle", "left": 1, "right": 2}],
               "history": [{"id": "A", "scope": sid, "left": 0, "right": 3, "mode": "exact", "display": sum(v)}]}
        draft = [{"id": "B", "scope": sid, "left": 1, "right": 3, "mode": "exact", "exact_value": v[1] + v[2]},
                 {"id": "C", "scope": sid, "left": 0, "right": 2, "mode": "exact", "exact_value": v[0] + v[1]}]
        t0 = time.perf_counter()
        err = None
        try:
            res = scratch.evaluate(doc, draft)
            lo, hi = _bounds(res)
            decision = res["decision"]
        except Exception as e:  # noqa: BLE001
            lo = hi = None
            decision = "ERROR"
            err = str(e)
        ms = (time.perf_counter() - t0) * 1000
        official = truth.census(tri[1]["area"])["population"]  # assessor, after solving
        results.append({"index": i, "states": [r["area"] for r in tri], "aggregates": {"A": sum(v), "B": v[1] + v[2], "C": v[0] + v[1]},
                        "decision": decision, "derived": lo if lo == hi else None, "lower": lo, "upper": hi,
                        "official": official, "official_cell": tri[1]["cell"], "pass": decision == "EXACT" and lo == hi == official,
                        "ms": round(ms, 2), "error": err})
    total = (time.perf_counter() - t_all) * 1000
    passed = sum(r["pass"] for r in results)
    return {"name": "windows", "engine": ENGINE_VERSION, "input_digest": digest(snap["census"]), "run_at": gs.now_iso(),
            "count": len(results), "passed": passed, "failed": len(results) - passed, "total_ms": round(total, 1),
            "label": "Algebraic regression test by construction; not a statistical accuracy study or evidence of real breaches.",
            "results": results}


def nasa(scratch: Scratch, snap: dict, truth: Truth | None = None) -> dict:
    truth = truth or Truth(snap)
    doc, meta = tpl.nasa(snap)
    B, C = meta["drafts"]["default"]
    second = meta["second_target"]
    runs = {
        "history": scratch.evaluate(doc, [{**B, "id": "NOOP", "left": 0, "right": 5, "exact_value": doc["history"][1]["display"]}]),
        "B_alone": scratch.evaluate(doc, [B]),
        "C_alone": scratch.evaluate(doc, [C]),
        "both": scratch.evaluate(doc, [B, C]),
        "B_alone_two_targets": scratch.evaluate({**doc, "targets": doc["targets"] + [second]}, [B]),
        "C_nearest5": scratch.evaluate(doc, [B, {**C, "mode": "nearest5"}]),
        "C_nearest10": scratch.evaluate(doc, [B, {**C, "mode": "nearest10"}]),
    }
    out = {}
    for k, r in runs.items():
        out[k] = {"decision": r["decision"], "targets": [{"target": t["target"], "proposed": t["proposed"], "status": t["status"],
                                                          "upper_path": [x["from"] for x in t["upper_terms"] or []] + ([t["upper_terms"][-1]["to"]] if t["upper_terms"] else []),
                                                          "witnesses": [w["population"] for w in t["witnesses"]]} for t in r["targets"]]}
    official = {p: r["all_eclipses"] for p, r in truth.nasa.items()}
    both = out["both"]["targets"][0]["proposed"]
    sec = out["B_alone_two_targets"]["targets"][1]["proposed"]
    return {"name": "nasa", "acknowledgment": NASA_ACK, "runs": out,
            "official": official, "match_target": both["lower"] == both["upper"] == official["1701-1800"],
            "match_second_target": sec["lower"] == sec["upper"] == official["1601-1700"],
            "label": "Official observations (catalogued solar eclipses, not population data); simulated review."}


def pacific(scratch: Scratch, snap: dict, truth: Truth | None = None) -> dict:
    truth = truth or Truth(snap)
    doc, meta = tpl.pacific(snap)
    C = meta["drafts"]["default"][0]
    B = meta["drafts"]["second_reviewer"][0]
    runs = {"A_C": scratch.evaluate(doc, [C]), "A_B": scratch.evaluate(doc, [B]), "A_B_C": scratch.evaluate(doc, [B, C]),
            "A_B_C5": scratch.evaluate(doc, [B, {**C, "mode": "nearest5"}]), "A_B_C10": scratch.evaluate(doc, [B, {**C, "mode": "nearest10"}])}
    o = truth.census("Oregon")["population"]
    res = {k: {"decision": r["decision"], "proposed": r["targets"][0]["proposed"]} for k, r in runs.items()}
    return {"name": "pacific", "runs": res, "official_oregon": o,
            "match": res["A_B_C"]["proposed"]["lower"] == res["A_B_C"]["proposed"]["upper"] == o,
            "label": "Calculated from official observations; simulated review."}


def run_all(snap=None, truth=None, folder=None) -> dict:
    snap = snap or load_snapshot()
    s = Scratch(folder)
    try:
        return {"cross_check": cross_check_supplied(snap), "census_pr": census_pr(s, snap, truth), "pacific": pacific(s, snap, truth),
                "nasa": nasa(s, snap, truth), "windows": windows(s, snap, truth)}
    finally:
        s.close()


def save_cache(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1), encoding="utf-8")
