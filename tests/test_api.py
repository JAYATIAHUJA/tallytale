"""Every HTTP operation against the real app and real Relate files (no mocks)."""
import json

import pytest
from fastapi.testclient import TestClient

from tallytale.api import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(tmp_path / "ws"), headers={"Content-Type": "application/json"}) as c:
        yield c


def live(c, name):
    return next(t for t in c.get("/v1/library").json()["templates"] if t["name"] == name)["live_case"]


SURVEY = {"version": 1, "scope": {"id": "survey-3", "snapshot": "S01", "universe": "eligible", "measure": "positive", "unit": "responses",
                                  "bins": ["West", "Middle", "East"]}, "revision": 1, "history_complete": True,
          "policy": {"id": "demo-v1", "min_values": 6, "allowed_modes": ["exact", "nearest5", "nearest10"]},
          "targets": [{"id": "Middle", "left": 1, "right": 2}],
          "history": [{"id": "A", "scope": "survey-3", "left": 0, "right": 3, "mode": "exact", "display": 42}]}


def test_full_route_walk(client):
    c = client
    assert c.get("/v1/health").json()["ok"]
    lib = c.get("/v1/library").json()
    assert [t["name"] for t in lib["templates"]] == ["census-pr", "pacific", "nasa", "survey", "five-bin"]
    assert all(t["live_case"] for t in lib["templates"])
    r = c.post("/v1/cases", content=json.dumps(SURVEY))
    assert r.status_code == 201
    cid = r.json()["id"]
    case = c.get(f"/v1/cases/{cid}").json()
    assert case["revision"] == 1 and case["scope"]["bins"] == ["West", "Middle", "East"]
    B = [{"id": "B", "scope": "survey-3", "left": 1, "right": 3, "mode": "exact", "exact_value": 25}]
    C = [{"id": "C", "scope": "survey-3", "left": 0, "right": 2, "mode": "exact", "exact_value": 19}]
    pc = c.post(f"/v1/cases/{cid}/preview", json={"base_revision": 1, "draft": C}).json()
    pb = c.post(f"/v1/cases/{cid}/preview", json={"base_revision": 1, "draft": B}).json()
    assert pc["result"]["decision"] == pb["result"]["decision"] == "ELIGIBLE"
    ok = c.post(f"/v1/cases/{cid}/approve", json={"base_revision": 1, "digest": pb["fingerprint"], "engine_version": pb["engine"],
                                                  "request_id": "api-b-0001", "draft": B})
    assert ok.status_code == 200 and ok.json()["recorded_revision"] == 2
    stale = c.post(f"/v1/cases/{cid}/approve", json={"base_revision": 1, "digest": pc["fingerprint"], "engine_version": pc["engine"],
                                                     "request_id": "api-c-0001", "draft": C})
    assert stale.status_code == 409 and stale.json()["error"] == "STALE" and stale.json()["changes"]["rows"][0]["id"] == "B"
    assert c.post(f"/v1/cases/{cid}/preview", json={"base_revision": 1, "draft": C}).status_code == 409
    held = c.post(f"/v1/cases/{cid}/preview", json={"base_revision": 2, "draft": C}).json()
    assert held["result"]["decision"] == "EXACT"
    h = c.post(f"/v1/cases/{cid}/approve", json={"base_revision": 2, "digest": held["fingerprint"], "engine_version": held["engine"],
                                                 "request_id": "api-c-0002", "draft": C})
    assert h.status_code == 409 and h.json()["error"] == "HELD"
    cmp = c.post(f"/v1/cases/{cid}/compare", json={"base_revision": 2, "draft": C}).json()
    assert cmp["comparisons"][0]["finest_passing"] == "nearest10"
    sb = c.post(f"/v1/cases/{cid}/sandbox", json={"base_revision": 2, "draft": C, "remove": ["B"]}).json()
    assert sb["sandbox"] and sb["result"]["targets"][0]["proposed"]["upper"] == 19
    w = c.post(f"/v1/cases/{cid}/witness", json={"base_revision": 2, "draft": [], "target": "Middle", "value": 20}).json()
    assert w["feasible"] and w["verified"] and w["population"][1] == 20
    w2 = c.post(f"/v1/cases/{cid}/witness", json={"base_revision": 2, "draft": [], "target": "Middle", "value": 26}).json()
    assert w2["feasible"] is False
    C10 = [dict(C[0], mode="nearest10")]
    p10 = c.post(f"/v1/cases/{cid}/preview", json={"base_revision": 2, "draft": C10}).json()
    a10 = c.post(f"/v1/cases/{cid}/approve", json={"base_revision": 2, "digest": p10["fingerprint"], "engine_version": p10["engine"],
                                                   "request_id": "api-c10-001", "draft": C10}).json()
    assert a10["recorded_revision"] == 3
    hist = c.get(f"/v1/cases/{cid}/history").json()["releases"]
    assert [x["revision"] for x in hist] == [1, 2, 3]
    pr = c.get(f"/v1/cases/{cid}/proof/3").json()
    assert pr["reproduced"] is True
    ex = c.get(f"/v1/cases/{cid}/export/3")
    assert ex.status_code == 200 and "attachment" in ex.headers["content-disposition"]
    assert ex.json() == {"scope": "survey-3", "rows": [{"left": 0, "right": 2, "mode": "nearest10", "display": 20}]}
    rep = c.post(f"/v1/cases/{cid}/reproduce", json={"revision": 3, "export": ex.json()}).json()
    assert rep["reproduced"]
    assert c.get(f"/v1/cases/{cid}/export/1").status_code == 404
    g = c.get(f"/v1/cases/{cid}/graph").json()
    assert g["revision"] == 3 and any(e["src"] == "C" for e in g["edges"])
    assert c.get(f"/v1/cases/{cid}/public-scope").json()["bins"] == ["West", "Middle", "East"]
    s = c.put(f"/v1/cases/{cid}/settings", json={"base_revision": 3, "request_id": "api-set-0001", "add_facts": [
        {"id": "Clue", "scope": "survey-3", "left": 1, "right": 2, "mode": "below", "display": 5}]})
    assert s.status_code == 200 and s.json()["recorded_revision"] == 4
    assert c.get("/v1/samples/survey-3").json()["revision"] == 2
    assert c.get("/v1/sources").json()["cross_check"]["census_rows_match"]
    fresh = c.post("/v1/library/pacific/fresh")
    assert fresh.status_code == 201 and fresh.json()["id"] != live(c, "census-pr")


def test_error_codes(client):
    c = client
    assert c.post("/v1/cases", content=b"{not json").json()["error"] == "INVALID"
    assert c.post("/v1/cases", content=b'{"a":1,"a":2}').status_code == 422
    assert c.post("/v1/cases", content=b"[" + b" " * (1024 * 1024 + 10) + b"]").status_code == 413
    bad = dict(SURVEY, revision="1")
    r = c.post("/v1/cases", json=bad)
    assert r.status_code == 422 and r.json()["errors"][0]["path"] == "/revision"
    assert c.get("/v1/cases/nope-123").status_code == 404
    assert c.get("/v1/cases/..%2F..%2Fsecret").status_code == 404
    cid = live(c, "survey")
    r = c.post(f"/v1/cases/{cid}/preview", json={"base_revision": 1, "draft": [{"id": "C", "scope": "x", "left": 0, "right": 2, "mode": "exact", "exact_value": 1}]})
    assert r.status_code == 422 and r.json()["error"] == "OUT_OF_SCOPE"
    assert c.post(f"/v1/cases/{cid}/preview", json={"base_revision": 1}).status_code == 422
    assert c.get("/v1/unknown").status_code == 404
    assert c.post("/v1/benchmarks/nope/run").status_code == 404


def test_unavailable_worker_is_503(client, monkeypatch):
    from tallytale.graphstore import Unavailable
    ws = client.app.state.ws

    def full(*a, **k):
        raise Unavailable("graph worker queue is full; retry shortly")
    monkeypatch.setattr(ws, "_call", full)
    cid = live(client, "survey")
    assert client.get(f"/v1/cases/{cid}").status_code == 503


def test_benchmark_routes(client):
    r = client.post("/v1/benchmarks/windows/run").json()
    assert r["passed"] == 48 and r["count"] == 48
    cached = client.get("/v1/benchmarks").json()["windows_cached"]
    assert cached["engine"] == r["engine"] and cached["input_digest"] == r["input_digest"]
    pr = client.post("/v1/benchmarks/census-pr/run").json()
    assert pr["match"] and pr["official"]["cell"] == "B57"
    # Ordinary solver responses never carry official truth for the held-out target.
    cid = live(client, "census-pr")
    case = client.get(f"/v1/cases/{cid}").json()
    assert "3285874" not in json.dumps(case)
