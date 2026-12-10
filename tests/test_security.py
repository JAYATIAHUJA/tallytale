"""Each test replays an attack found in the audit and requires it to fail."""
import json

from fastapi.testclient import TestClient

from tallytale import graphstore as gs
from tallytale.api import create_app
from tallytale.canonical import digest
from tallytale.service import Workspace, fingerprint

CASE = {
    "version": 1, "title": "Secret draft",
    "scope": {"id": "s3", "snapshot": "S01", "universe": "all", "measure": "count", "unit": "people", "bins": ["a", "b", "c"]},
    "revision": 1, "history_complete": True,
    "policy": {"id": "p", "min_values": 6, "allowed_modes": ["exact", "nearest5", "nearest10"]},
    "targets": [{"id": "b", "left": 1, "right": 2}],
    "history": [{"id": "A", "scope": "s3", "left": 0, "right": 3, "mode": "exact", "display": 42}],
    "draft": [{"id": "C", "scope": "s3", "left": 0, "right": 2, "mode": "nearest10", "exact_value": 19}],
}


def test_fingerprint_cannot_be_brute_forced(tmp_path):
    ws = Workspace(tmp_path)
    cid = ws.create_case(CASE)["id"]
    fp = ws.preview(cid, {"base_revision": 1, "draft": CASE["draft"]})["fingerprint"]
    st = ws._call(cid, gs.load_state)
    def guess(v):
        return [{**CASE["draft"][0], "exact_value": v}]
    # The audit's attack: hash every candidate value the old (unkeyed) way.
    from tallytale import ENGINE_VERSION
    plain = [digest({"case": cid, "base_revision": 1, "scope": st["scope"], "policy": st["policy"], "targets": st["targets"],
                     "history_complete": st["history_complete"], "engine": ENGINE_VERSION,
                     "ledger": [{k: f[k] for k in ("id", "left", "right", "mode", "display", "rev")} for f in st["ledger"]],
                     "draft": guess(v)}) for v in range(1000)]
    assert fp not in plain
    assert all(fingerprint(cid, st, guess(v), b"wrong key") != fp for v in range(1000))
    assert fingerprint(cid, st, guess(19), ws.key) == fp
    ws.close()


def test_import_draft_values_are_not_written_to_the_case_file(tmp_path):
    ws = Workspace(tmp_path)
    case = {**CASE, "draft": [{**CASE["draft"][0], "exact_value": 777123}]}
    cid = ws.create_case(case)["id"]
    assert ws.get_case(cid)["drafts"]["default"][0]["exact_value"] == 777123
    ws.close()
    raw = (tmp_path / "cases" / f"{cid}.rl").read_bytes()
    assert b"777123" not in raw and b"exact_value" not in raw
    ws2 = Workspace(tmp_path)  # a restart
    assert "default" not in ws2.get_case(cid)["drafts"]
    ws2.close()


def test_cross_site_and_rebinding_requests_are_refused(tmp_path):
    c = TestClient(create_app(tmp_path / "ws", seed=False))
    body = json.dumps(CASE)
    assert c.post("/v1/cases", content=body, headers={"Content-Type": "text/plain"}).status_code == 422
    assert c.post("/v1/cases", content=body, headers={"Content-Type": "application/json", "Origin": "https://evil.example"}).status_code == 403
    assert c.post("/v1/cases", content=body, headers={"Content-Type": "application/json", "Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert c.get("/v1/health", headers={"Host": "attacker.example"}).status_code == 403
    assert c.post("/v1/guard/demo/reset", headers={"Origin": "https://evil.example"}).status_code == 403
    ok = c.post("/v1/cases", content=body, headers={"Content-Type": "application/json", "Origin": "http://testserver", "Sec-Fetch-Site": "same-origin"})
    assert ok.status_code == 201
