"""Brief section 13E: persistence, rollback, concurrency, idempotency, export."""
import json
import shutil
import threading

import pytest
import relate

from tallytale import graphstore as gs
from tallytale.__main__ import inspect_store
from tallytale.service import Conflict, Workspace

from conftest import approve, bounds, drow, hrow, make_case, preview

T = [{"id": "Middle", "left": 1, "right": 2}]
A = hrow("A", 0, 3, 42)
B = [drow("B", 1, 3, 25)]
C = [drow("C", 0, 2, 19)]


def snapshot(ws, cid):
    path = ws.path_for(cid)
    ws.release(cid)
    info = inspect_store(path)
    return {k: info[k] for k in ("node_counts", "relationship_counts", "releases", "rows", "limit_edges", "decisions", "case")}


def test_case_file_reopen_and_revision_scoped_reads(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    approve(ws, cid, B, "req-b-00001")
    assert ws.path_for(cid).exists()
    ws.close()
    ws2 = Workspace(ws.root)
    st = ws2.get_case(cid)
    assert st["revision"] == 2 and [f["id"] for f in st["ledger"]] == ["A", "B"]
    g1 = ws2.graph(cid, 1)
    assert {e["src"] for e in g1["edges"]} == {"A", "nonnegative"}
    assert {e["src"] for e in ws2.graph(cid, 2)["edges"]} == {"A", "B", "nonnegative"}
    ws2.close()


def test_preview_leaves_no_trace(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    before = snapshot(ws, cid)
    preview(ws, cid, C)
    ws.compare(cid, {"base_revision": 1, "draft": C})
    ws.sandbox(cid, {"base_revision": 1, "draft": C, "remove": ["A"]})
    assert snapshot(ws, cid) == before


def test_fault_after_candidate_write_rolls_back(tmp_path):
    def fault(stage):
        if stage == "after_candidate_write":
            raise RuntimeError("simulated crash")
    ws = Workspace(tmp_path / "ws", fault=fault)
    cid = make_case(ws, history=[A], targets=T)["id"]
    before = snapshot(ws, cid)
    with pytest.raises(RuntimeError):
        approve(ws, cid, B, "req-b-00001")
    after = snapshot(ws, cid)
    assert after == before and after["case"]["revision"] == 1
    assert inspect_store(ws.path_for(cid))["staged_or_private_edges_left"] == 0
    ws.fault = None
    assert approve(ws, cid, B, "req-b-00001")["recorded_revision"] == 2
    ws.close()


def test_private_exact_values_not_persisted(ws):
    cid = make_case(ws, history=[A, hrow("B", 1, 3, 25)], targets=T)["id"]
    approve(ws, cid, [drow("C", 0, 2, 19, "nearest10")], "req-c10-0001")
    info = inspect_store((ws.release(cid), ws.path_for(cid))[1])
    assert info["staged_or_private_edges_left"] == 0
    raw = json.dumps(info)
    assert '"display": 20' in raw and not any(e["w"] == 19 or e["w"] == -19 for e in info["limit_edges"])


def test_race_two_clients_one_wins(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    pb, pc = preview(ws, cid, B), preview(ws, cid, C)
    results = {}
    barrier = threading.Barrier(2)

    def go(name, draft, rec):
        barrier.wait()
        try:
            results[name] = approve(ws, cid, draft, f"req-{name}-race", rec)["recorded_revision"]
        except Conflict as e:
            results[name] = e.code
    ts = [threading.Thread(target=go, args=("b", B, pb)), threading.Thread(target=go, args=("c", C, pc))]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(map(str, results.values())) == ["2", "STALE"]
    assert ws.get_case(cid)["revision"] == 2


@pytest.mark.parametrize("first,second", [(B, C), (C, B)])
def test_serial_orders(ws, first, second):
    cid = make_case(ws, history=[A], targets=T)["id"]
    p1, p2 = preview(ws, cid, first), preview(ws, cid, second)
    approve(ws, cid, first, "req-first-01", p1)
    with pytest.raises(Conflict) as e:
        approve(ws, cid, second, "req-second-1", p2)
    assert e.value.code == "STALE" and [r["id"] for r in e.value.detail["changes"]["rows"]] == [first[0]["id"]]
    r = preview(ws, cid, second)
    assert r["result"]["decision"] == "EXACT" and bounds(r) == (2, 2)
    with pytest.raises(Conflict) as e2:
        approve(ws, cid, second, "req-second-2", r)
    assert e2.value.code == "HELD"


def test_stale_on_policy_and_target_change(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    p = preview(ws, cid, C)
    ws.update_settings(cid, {"base_revision": 1, "request_id": "set-policy-01", "policy": {"id": "demo-v2", "min_values": 30, "allowed_modes": ["exact"]}})
    with pytest.raises(Conflict) as e:
        approve(ws, cid, C, "req-c-00001", p)
    assert e.value.code == "STALE" and e.value.detail["changes"]["releases"][0]["kind"] == "settings"
    p2 = preview(ws, cid, C)
    ws.update_settings(cid, {"base_revision": 2, "request_id": "set-target-01", "targets": T + [{"id": "West", "left": 0, "right": 1}]})
    with pytest.raises(Conflict):
        approve(ws, cid, C, "req-c-00002", p2)
    assert len(ws.get_case(cid)["targets"]) == 2


def test_tampered_digest_is_stale(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    p = preview(ws, cid, C)
    with pytest.raises(Conflict) as e:
        ws.approve(cid, {"base_revision": 1, "digest": "0" * 64, "engine_version": p["engine"], "request_id": "req-x-00001", "draft": C})
    assert e.value.code == "STALE"
    with pytest.raises(Conflict) as e:
        ws.approve(cid, {"base_revision": 1, "digest": p["fingerprint"], "engine_version": "old", "request_id": "req-x-00002", "draft": C})
    assert e.value.code == "STALE"


def test_idempotency_repeat_reuse_and_restart(ws):
    cid = make_case(ws, history=[A], targets=T)["id"]
    p = preview(ws, cid, B)
    a1 = approve(ws, cid, B, "req-b-00001", p)
    a2 = approve(ws, cid, B, "req-b-00001", p)
    assert a2["replayed"] and a2["recorded_revision"] == a1["recorded_revision"] == 2
    with pytest.raises(Conflict) as e:
        approve(ws, cid, [drow("B", 1, 3, 24)], "req-b-00001", p)
    assert e.value.code == "REQUEST_ID_REUSED"
    ws.close()
    ws2 = Workspace(ws.root)
    a3 = approve(ws2, cid, B, "req-b-00001", p)
    assert a3["replayed"] and a3["recorded_revision"] == 2 and ws2.get_case(cid)["revision"] == 2
    ws2.close()


def test_export_failure_after_commit_and_allowlist(tmp_path):
    ws = Workspace(tmp_path / "ws")
    cid = make_case(ws, history=[A, hrow("B", 1, 3, 25)], targets=T)["id"]
    p = preview(ws, cid, [drow("C", 0, 2, 19, "nearest10")])
    a = approve(ws, cid, [drow("C", 0, 2, 19, "nearest10")], "req-c10-0001", p)

    def fault(stage):
        if stage == "export":
            raise OSError("disk full")
    ws.fault = fault
    with pytest.raises(OSError):
        ws.export(cid, a["recorded_revision"])
    ws.fault = None
    assert ws.get_case(cid)["revision"] == 2
    exp = ws.export(cid, 2)
    assert set(exp) == {"scope", "rows"} and all(set(r) == {"left", "right", "mode", "display"} for r in exp["rows"])
    assert exp == {"scope": "survey-3", "rows": [{"left": 0, "right": 2, "mode": "nearest10", "display": 20}]}
    assert approve(ws, cid, [drow("C", 0, 2, 19, "nearest10")], "req-c10-0001", p)["replayed"]
    assert ws.get_case(cid)["revision"] == 2
    rep = ws.reproduce(cid, {"revision": 2, "export": exp})
    assert rep["reproduced"] and rep["public_bounds"][0]["lower"] == 0 and rep["public_bounds"][0]["upper"] == 7
    assert ws.proof(cid, 2)["reproduced"] is True
    ws.close()


def test_stored_relationship_controls_the_decision(ws, tmp_path):
    cid = make_case(ws, history=[A, hrow("B", 1, 3, 25)], targets=T)["id"]
    assert bounds(preview(ws, cid, C)) == (2, 2)
    ws.release(cid)
    sandbox_dir = tmp_path / "sandbox"
    (sandbox_dir / "cases").mkdir(parents=True)
    shutil.copy(ws.path_for(cid), sandbox_dir / "cases" / f"{cid}.rl")
    db = relate.connect(str(sandbox_dir / "cases" / f"{cid}.rl"))
    db.autocommit = False
    db.execute("MATCH ()-[r:LIMIT {id: 'B:upper'}]->() SET r.w = 30")
    db.execute("MATCH ()-[r:LIMIT {id: 'B:lower'}]->() SET r.w = -30")
    db.commit()
    db.close()
    other = Workspace(sandbox_dir)
    assert bounds(preview(other, cid, C)) == (7, 7)
    other.close()
    assert bounds(preview(ws, cid, C)) == (2, 2)


def test_live_query_failure_blocks_approval(ws, monkeypatch):
    cid = make_case(ws, history=[A], targets=T)["id"]
    p = preview(ws, cid, B)
    real = gs.q

    def flaky(conn, cypher, params=None):
        if cypher.startswith("MATCH (u:Boundary)-[r:LIMIT]"):
            raise gs.GraphError("graph query failed: injected")
        return real(conn, cypher, params)
    monkeypatch.setattr(gs, "q", flaky)
    with pytest.raises(gs.GraphError):
        approve(ws, cid, B, "req-b-00001", p)
    monkeypatch.setattr(gs, "q", real)
    assert ws.get_case(cid)["revision"] == 1 and inspect_store((ws.release(cid), ws.path_for(cid))[1])["decisions"] == []


def test_seed_demo_is_deterministic(tmp_path):
    from tallytale.__main__ import seed_demo
    m1 = seed_demo(tmp_path / "a" / "review.rl")
    m2 = seed_demo(tmp_path / "b" / "review.rl")
    assert m1["graph_content_sha256"] == m2["graph_content_sha256"]
    assert m1["export_r3"] == {"scope": "survey-3", "rows": [{"left": 0, "right": 2, "mode": "nearest10", "display": 20}]}
