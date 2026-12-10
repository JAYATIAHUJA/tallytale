"""Brief section 13D: official sources, through the Relate scratch worker."""
import copy
import urllib.request

import pytest

from tallytale import benchmark as bm
from tallytale.sources import SourceError, load_snapshot, refresh_sources, validate_census


@pytest.fixture(scope="module")
def snap():
    return load_snapshot()


@pytest.fixture(scope="module")
def scratch(tmp_path_factory):
    s = bm.Scratch(tmp_path_factory.mktemp("bench"))
    yield s
    s.close()


def test_snapshot_values(snap):
    areas = [r for r in snap["census"] if r["kind"] == "area"]
    assert len(areas) == 52 and areas[51]["area"] == "Puerto_Rico" and areas[51]["population"] == 3285874
    assert areas[51]["cell"] == "B57"
    tot = {r["kind"]: r["population"] for r in snap["census"] if r["kind"] != "area"}
    assert sum(r["population"] for r in areas[:51]) == tot["total_50_dc"] == 331449281
    assert sum(r["population"] for r in areas) == tot["total_with_pr"] == 334735155
    assert [r["all_eclipses"] for r in snap["nasa"]] == [228, 248, 251, 242, 228]
    assert all(snap["hash_ok"].values())
    cc = bm.cross_check_supplied(snap)
    assert cc["census_rows_match"] and cc["nasa_match"]


def test_census_pr(scratch, snap):
    r = bm.census_pr(scratch, snap)
    assert r["solver"]["decision"] == "EXACT" and r["solver"]["lower"] == r["solver"]["upper"] == 3285874 and r["match"]
    assert r["solver"]["baseline"]["upper"] is None  # first total alone: unbounded above
    assert r["controls"]["baseline_only"]["decision"] == "UNBOUNDED"
    assert r["controls"]["without_first_total"]["proposed"]["count"] > 1
    assert r["controls"]["with_original_row"]["decision"] == "ALREADY_EXPOSED"


def test_pacific(scratch, snap):
    r = bm.pacific(scratch, snap)["runs"]
    p = lambda k: (r[k]["proposed"]["lower"], r[k]["proposed"]["upper"])  # noqa: E731
    assert p("A_C") == (0, 43775479) and p("A_B") == (0, 11942537) and p("A_B_C") == (4237256, 4237256)
    assert p("A_B_C5") == (4237255, 4237259) and r["A_B_C5"]["decision"] == "NARROW"
    assert p("A_B_C10") == (4237252, 4237261) and r["A_B_C10"]["decision"] == "ELIGIBLE"


def test_nasa(scratch, snap):
    r = bm.nasa(scratch, snap)
    runs = r["runs"]
    p = lambda k, i=0: (runs[k]["targets"][i]["proposed"]["lower"], runs[k]["targets"][i]["proposed"]["upper"])  # noqa: E731
    assert p("history") == (0, 493) and p("B_alone") == (0, 493) and p("C_alone") == (23, 493) and p("both") == (251, 251)
    assert runs["both"]["targets"][0]["upper_path"] == [2, 5, 0, 4, 1, 3]
    assert p("B_alone_two_targets", 1) == (248, 248) and runs["B_alone_two_targets"]["decision"] == "EXACT"
    assert p("C_nearest5") == (250, 254) and p("C_nearest10") == (247, 256)
    assert runs["C_nearest10"]["targets"][0]["witnesses"] == [[228, 248, 247, 246, 228], [228, 248, 256, 237, 228]]
    assert r["match_target"] and r["match_second_target"]


def test_48_windows(scratch, snap):
    r = bm.windows(scratch, snap)
    assert r["count"] == 48 and r["passed"] == 48, [x for x in r["results"] if not x["pass"]]


def test_perturbed_truth_mismatch_is_visible(scratch, snap):
    bad = copy.deepcopy(snap)
    for row in bad["census"]:
        if row["area"] == "Oregon":
            row["population"] += 1
    r = bm.windows(scratch, snap, bm.Truth(bad))
    failing = [x for x in r["results"] if not x["pass"]]
    assert r["passed"] == 47 and [x["states"][1] for x in failing] == ["Oregon"]
    assert all(x["derived"] != x["official"] for x in failing)
    pr = bm.census_pr(scratch, snap, bm.Truth(bad))
    assert pr["match"]  # unrelated row unaffected
    with pytest.raises(SourceError):
        validate_census(bad["census"])


def test_remote_failure_does_not_break_offline_use(monkeypatch, tmp_path):
    def boom(*a, **k):
        raise OSError("network blocked for test")
    monkeypatch.setattr(urllib.request, "urlopen", boom)
    with pytest.raises(OSError):
        refresh_sources(tmp_path / "refresh")
    assert load_snapshot()["hash_ok"]
    from fastapi.testclient import TestClient
    from tallytale.api import create_app
    with TestClient(create_app(tmp_path / "ws"), headers={"Content-Type": "application/json"}) as c:
        assert c.get("/v1/sources").status_code == 200
        lib = c.get("/v1/library").json()
        census = next(t for t in lib["templates"] if t["name"] == "census-pr")["live_case"]
        case = c.get(f"/v1/cases/{census}").json()
        r = c.post(f"/v1/cases/{census}/preview", json={"base_revision": case["revision"], "draft": case["drafts"]["default"]})
        assert r.json()["result"]["targets"][0]["proposed"]["lower"] == 3285874


def test_refresh_with_fake_layout_change_is_rejected(tmp_path):
    def fetch(url):
        return 200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", b"not a zip"
    with pytest.raises(Exception):
        refresh_sources(tmp_path / "r", fetch=fetch)
