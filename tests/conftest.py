import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tallytale.service import Workspace  # noqa: E402


@pytest.fixture
def ws(tmp_path):
    w = Workspace(tmp_path / "ws")
    yield w
    w.close()


def make_case(ws, *, history, targets, bins=("West", "Middle", "East"), scope="survey-3", policy=None, complete=True, rev=1, case_id=None):
    doc = {"version": 1, "scope": {"id": scope, "snapshot": "S01", "universe": "eligible", "measure": "positive", "unit": "responses",
                                   "bins": list(bins)},
           "revision": rev, "history_complete": complete,
           "policy": policy or {"id": "demo-v1", "min_values": 6, "allowed_modes": ["exact", "nearest5", "nearest10"]},
           "targets": targets, "history": [{"scope": scope, **h} for h in history]}
    meta = {"case_id": case_id} if case_id else {}
    return ws.create_case(doc, meta)


def drow(id, left, right, value, mode="exact", scope="survey-3"):
    return {"id": id, "scope": scope, "left": left, "right": right, "mode": mode, "exact_value": value}


def hrow(id, left, right, display, mode="exact"):
    return {"id": id, "left": left, "right": right, "mode": mode, "display": display}


def preview(ws, cid, draft):
    rev = ws.get_case(cid)["revision"]
    return ws.preview(cid, {"base_revision": rev, "draft": draft})


def approve(ws, cid, draft, rid, receipt=None):
    receipt = receipt or preview(ws, cid, draft)
    return ws.approve(cid, {"base_revision": receipt["base_revision"], "digest": receipt["fingerprint"],
                            "engine_version": receipt["engine"], "request_id": rid, "draft": draft})


def bounds(receipt, i=0, which="proposed"):
    t = receipt["result"]["targets"][i][which]
    return (t["lower"], t["upper"])
