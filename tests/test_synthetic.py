"""Brief section 13B and 13C, run through the Relate-backed service."""
import pytest

from tallytale.service import Conflict
from tallytale.validate import ValidationFailure

from conftest import approve, bounds, drow, hrow, make_case, preview

T = [{"id": "Middle", "left": 1, "right": 2}]
A = hrow("A", 0, 3, 42)


def sb(ws, cid, **kw):
    return ws.sandbox(cid, {"base_revision": ws.get_case(cid)["revision"], **kw})


def test_section_13b_story(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    assert bounds(sb(ws, cid, draft=[])) == (0, 42)
    assert bounds(preview(ws, cid, [drow("C", 0, 2, 19)])) == (0, 19)
    assert bounds(preview(ws, cid, [drow("B", 1, 3, 25)])) == (0, 25)
    joint = preview(ws, cid, [drow("B", 1, 3, 25), drow("C", 0, 2, 19)])
    t = joint["result"]["targets"][0]
    assert joint["result"]["decision"] == "EXACT" and bounds(joint) == (2, 2)
    assert [(x["src"], x["sign"], x["weight"]) for x in t["upper_terms"]] == [("B", "+", 25), ("A", "-", -42), ("C", "+", 19)]
    # Record B, then C is evaluated against the new ledger.
    approve(ws, cid, [drow("B", 1, 3, 25)], "req-b-00001")
    r5 = preview(ws, cid, [drow("C", 0, 2, 19, "nearest5")])
    assert r5["proposed"][0]["display"] == 20 and bounds(r5) == (1, 5) and r5["result"]["decision"] == "NARROW"
    r10 = preview(ws, cid, [drow("C", 0, 2, 19, "nearest10")])
    assert bounds(r10) == (0, 7) and r10["result"]["decision"] == "ELIGIBLE"
    pops = [w["population"] for w in r10["result"]["targets"][0]["witnesses"]]
    exact_pop = preview(ws, cid, [drow("C", 0, 2, 19)])["result"]["targets"][0]["witnesses"][0]["population"]
    assert exact_pop == [17, 2, 23] and pops[-1] == [17, 7, 18]
    assert all(w["verified"] for w in r10["result"]["targets"][0]["witnesses"])
    # Public clue Middle < 5 makes the baseline too narrow already.
    clue = sb(ws, cid, draft=[drow("C", 0, 2, 19, "nearest10")], add_facts=[{"id": "Clue", "scope": "survey-3", "left": 1, "right": 2, "mode": "below", "display": 5}])
    assert bounds(clue) == (0, 4) and clue["result"]["decision"] == "BASELINE_NARROW" and clue["approvable"] is False


def test_runtime_change_22_and_identical_public_output(ws):
    cid = make_case(ws, history=[A, hrow("B", 1, 3, 25)], targets=T)["id"]
    assert bounds(preview(ws, cid, [drow("C", 0, 2, 22)])) == (5, 5)
    p19 = preview(ws, cid, [drow("C", 0, 2, 19, "nearest10")])
    p22 = preview(ws, cid, [drow("C", 0, 2, 22, "nearest10")])
    assert p19["proposed"] == p22["proposed"] and bounds(p19) == bounds(p22) == (0, 7)
    assert p19["fingerprint"] != p22["fingerprint"]
    a = approve(ws, cid, [drow("C", 0, 2, 22, "nearest10")], "req-c22-0001", p22)
    assert ws.export(cid, a["recorded_revision"]) == {"scope": "survey-3", "rows": [{"left": 0, "right": 2, "mode": "nearest10", "display": 20}]}


def test_private_infeasibility_precedes_public(ws):
    cid = make_case(ws, history=[A, hrow("B", 1, 3, 25)], targets=T)["id"]
    r = preview(ws, cid, [drow("C", 0, 2, 16, "nearest10")])
    assert r["result"]["decision"] == "INCONSISTENT_DRAFT"
    assert set(r["result"]["private_conflict"]["sources"]) >= {"C"}
    with pytest.raises(Conflict) as e:
        approve(ws, cid, [drow("C", 0, 2, 16, "nearest10")], "req-c16-0001", r)
    assert e.value.code == "HELD"
    assert ws.get_case(cid)["revision"] == 1


def test_inconsistent_history(ws):
    cid = make_case(ws, history=[A, hrow("A2", 0, 3, 43)], targets=T)["id"]
    r = preview(ws, cid, [drow("C", 0, 2, 19)])
    assert r["result"]["decision"] == "INCONSISTENT_HISTORY"
    assert set(r["result"]["conflict"]["sources"]) == {"A", "A2"}


def base_doc():
    return {"version": 1, "scope": {"id": "survey-3", "snapshot": "S01", "universe": "eligible", "measure": "positive", "unit": "responses",
                                    "bins": ["West", "Middle", "East"]}, "revision": 1, "history_complete": True,
            "policy": {"id": "demo-v1", "min_values": 6, "allowed_modes": ["exact", "nearest5", "nearest10"]},
            "targets": T, "history": [{"scope": "survey-3", **A}]}


@pytest.mark.parametrize("mutate,code,path", [
    (lambda d: d["history"].append({"scope": "survey-3", **hrow("A", 0, 2, 5)}), "INVALID", "/history/1/id"),
    (lambda d: d["history"].append({"scope": "other", **hrow("Z", 0, 2, 5)}), "OUT_OF_SCOPE", "/history/1/scope"),
    (lambda d: d["history"].append({"scope": "survey-3", **hrow("Z", 0, 2, 23, "nearest10")}), "INVALID", "/history/1/display"),
    (lambda d: d.pop("history_complete"), "INCOMPLETE", "/history_complete"),
    (lambda d: d["history"].append({"scope": "survey-3", **hrow("Z", 2, 2, 5)}), "INVALID", "/history/1/right"),
    (lambda d: d["history"].append({"scope": "survey-3", **hrow("pin", 0, 2, 5)}), "INVALID", "/history/1/id"),
    (lambda d: d["history"][0].update(display=4.0), "INVALID", "/history/0/display"),
    (lambda d: d["history"][0].update(display=True), "INVALID", "/history/0/display"),
    (lambda d: d.update(extra=1), "INVALID", "/extra"),
    (lambda d: d["policy"].update(min_values=1), "INVALID", "/policy/min_values"),
    (lambda d: d["scope"].update(bins=["West"]), "INVALID", "/scope/bins"),
])
def test_import_rejections(ws, mutate, code, path):
    d = base_doc()
    mutate(d)
    with pytest.raises(ValidationFailure) as e:
        ws.create_case(d)
    assert e.value.code == code and any(err["path"] == path for err in e.value.errors), e.value.errors
    assert ws.list_cases() == []


def test_draft_rejections_write_nothing(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    for bad, code in [([drow("A", 0, 2, 19)], "INVALID"), ([drow("C", 0, 2, 19, scope="other")], "OUT_OF_SCOPE"),
                      ([drow("C", 0, 4, 19)], "INVALID"), ([drow("C", 0, 2, -1)], "INVALID"),
                      ([drow("C", 0, 2, 19), drow("C", 1, 3, 2)], "INVALID")]:
        with pytest.raises(ValidationFailure) as e:
            preview(ws, cid, bad)
        assert e.value.code == code
    assert ws.get_case(cid)["revision"] == 1 and len(ws.history(cid)["releases"]) == 1


def test_incomplete_history_holds(ws):
    cid = make_case(ws, history=[A], targets=T, complete=False)["id"]
    r = preview(ws, cid, [drow("C", 0, 2, 19)])
    assert r["result"]["decision"] == "INCOMPLETE"


def test_zero_total_group_and_unbounded(ws):
    cid = make_case(ws, history=[hrow("Z", 0, 3, 0)], targets=T)["id"]
    r = preview(ws, cid, [drow("C", 0, 2, 0)])
    assert r["result"]["decision"] == "ALREADY_EXPOSED" and bounds(r, which="baseline") == (0, 0)
    cid2 = make_case(ws, history=[], targets=T)["id"]
    r2 = preview(ws, cid2, [drow("W", 0, 1, 4)])
    assert r2["result"]["decision"] == "UNBOUNDED"
    t = r2["result"]["targets"][0]
    assert t["proposed"]["upper"] is None and [w["value"] for w in t["witnesses"]] == [0, 1]
    with pytest.raises(Conflict):
        approve(ws, cid2, [drow("W", 0, 1, 4)], "req-unb-0001", r2)


def test_compare_finest_passing(ws):
    cid = make_case(ws, history=[A, hrow("B", 1, 3, 25)], targets=T)["id"]
    c = ws.compare(cid, {"base_revision": 1, "draft": [drow("C", 0, 2, 19)]})["comparisons"][0]
    got = {o["mode"]: (o["display"], o["result"]["decision"], bounds(o)) for o in c["options"]}
    assert got == {"exact": (19, "EXACT", (2, 2)), "nearest5": (20, "NARROW", (1, 5)), "nearest10": (20, "ELIGIBLE", (0, 7))}
    assert c["finest_passing"] == "nearest10" and all(o["requires_confirmation"] for o in c["options"])


FIVE = ["North", "Arc", "Center", "Park", "South"]


def five_case(ws, bins=FIVE, order=(0, 1, 2), cid=None):
    hist = [hrow("R", 2, 5, 16), hrow("T", 0, 5, 27), hrow("F", 0, 4, 22)]
    return make_case(ws, history=[hist[i] for i in order], targets=[{"id": bins[2], "left": 2, "right": 3}], bins=bins, scope="town-5", case_id=cid)["id"]


@pytest.mark.parametrize("bins,order", [(FIVE, (0, 1, 2)), (["b0", "b1", "b2", "b3", "b4"], (2, 0, 1)), (["Zed", "Yak", "Xu", "Wren", "Vale"], (1, 2, 0))])
def test_section_13c_five_bin(ws, bins, order):
    cid = five_case(ws, bins, order)
    B, C = drow("B", 1, 4, 18, scope="town-5"), drow("C", 1, 3, 11, scope="town-5")
    assert bounds(preview(ws, cid, [B])) == (0, 11)
    assert bounds(preview(ws, cid, [C])) == (0, 11)
    assert bounds(preview(ws, cid, [B, C])) == (4, 4)
    two = ws.sandbox(cid, {"base_revision": 1, "draft": [B], "targets": [{"id": bins[2], "left": 2, "right": 3}, {"id": bins[1], "left": 1, "right": 2}]})
    assert bounds(two, 1) == (7, 7) and two["result"]["decision"] == "EXACT"
    r = preview(ws, cid, [B, drow("C", 1, 3, 11, "nearest10", scope="town-5")])
    assert bounds(r) == (0, 7)
