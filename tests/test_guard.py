import random
from fractions import Fraction
from itertools import combinations

import pytest

from tallytale import guard, guard_demo
from tallytale.validate import ValidationFailure


def _rank(rows):
    m = [[Fraction(v) for v in r] for r in rows]
    rank, col, ncols = 0, 0, len(m[0]) if m else 0
    while rank < len(m) and col < ncols:
        p = next((i for i in range(rank, len(m)) if m[i][col] != 0), None)
        if p is None:
            col += 1
            continue
        m[rank], m[p] = m[p], m[rank]
        for i in range(len(m)):
            if i != rank and m[i][col] != 0:
                f = m[i][col] / m[rank][col]
                m[i] = [a - f * b for a, b in zip(m[i], m[rank])]
        rank += 1
        col += 1
    return rank


def oracle(groups, members, k):
    """Every member set of size 1..k-1 whose 0/1 vector lies in the span of the group vectors (member coordinates)."""
    rows = [[1 if m in g else 0 for m in members] for g in groups]
    base = _rank(rows) if rows else 0
    out = set()
    for size in range(1, k):
        for d in combinations(members, size):
            v = [1 if m in d else 0 for m in members]
            if _rank(rows + [v]) == base:
                out.add(frozenset(d))
    return out


@pytest.mark.parametrize("seed", range(300))
def test_exposed_groups_match_brute_force(seed):
    rng = random.Random(seed)
    n = rng.randint(2, 8)
    members = [f"m{i}" for i in range(n)]
    k = rng.randint(2, 4)
    groups = [frozenset(m for m in members if rng.random() < 0.55) for _ in range(rng.randint(1, 5))]
    groups = [g for g in groups if g] or [frozenset(members)]
    got = guard.exposed_groups(groups, k)
    assert {frozenset(f["members"]) for f in got} == oracle(groups, members, k)
    for f in got:  # the coefficients are a real proof: they rebuild the exposed group member by member
        for m in members:
            s = sum(c for c, g in zip(f["coefficients"], groups) if m in g)
            assert s == (1 if m in f["members"] else 0)


def test_team_minus_one_is_blocked_with_proof():
    paris = frozenset(f"p{i}" for i in range(12))
    d = guard.decide([paris], paris - {"p0"}, 5)
    assert not d["allowed"] and d["reason"] == "DIFFERENCING"
    assert d["exposed"][0]["members"] == ["p0"]
    assert {(t["answer"], t["sign"]) for t in d["exposed"][0]["terms"]} == {(1, 1), ("this", -1)}


def test_small_group_and_safe_overlap():
    a = frozenset(f"x{i}" for i in range(10))
    assert guard.decide([], frozenset({"x1", "x2"}), 5)["reason"] == "TOO_SMALL"
    # Partial overlap only reveals (A minus B) - (B minus A), not either part alone.
    assert guard.decide([a], frozenset(f"x{i}" for i in range(4, 14)), 5)["allowed"]
    # A subset that leaves out 4 people reveals those 4 people's total.
    assert not guard.decide([a], frozenset(f"x{i}" for i in range(4, 10)) | {"x0"}, 5)["allowed"]
    assert guard.decide([a], frozenset(f"x{i}" for i in range(5, 10)), 5)["allowed"]


def test_three_way_chain():
    # No single pair reveals anyone, but A - B - C + D isolates one person.
    people = [f"q{i}" for i in range(20)]
    A = frozenset(people[:12]); B = frozenset(people[1:7]); C = frozenset(people[7:12])
    d = guard.decide([A, B], C, 5)
    assert not d["allowed"] and d["exposed"][0]["members"] == ["q0"]
    assert len(d["exposed"][0]["terms"]) == 3


def test_ledger_round_trip_and_restart(tmp_path):
    guard.create_ledger(tmp_path, {"id": "hr", "min_group": 5})
    team = [f"e{i}" for i in range(8)]
    r1 = guard.check(tmp_path, "hr", {"members": team, "label": "Team"})
    assert r1["allowed"] and r1["recorded_as"] == 1
    r2 = guard.check(tmp_path, "hr", {"members": team[1:], "label": "Team minus"})
    assert not r2["allowed"] and r2["recorded_as"] is None
    assert r2["exposed"][0]["terms"][0]["label"] in ("Team", "Team minus")
    # The blocked answer was not written; a fresh read of the file sees only the first answer.
    g = guard.get_ledger(tmp_path, "hr")
    assert [a["label"] for a in g["answers"]] == ["Team"]
    # Dry run does not record either.
    r3 = guard.check(tmp_path, "hr", {"members": [f"z{i}" for i in range(6)], "commit": False})
    assert r3["allowed"] and r3["recorded_as"] is None
    assert len(guard.get_ledger(tmp_path, "hr")["answers"]) == 1
    assert r2["graph"]["includes_read"] == 8


def test_decision_comes_from_the_relate_file(tmp_path):
    import relate
    guard.create_ledger(tmp_path, {"id": "g", "min_group": 3})
    guard.check(tmp_path, "g", {"members": ["a", "b", "c", "d"]})
    assert not guard.check(tmp_path, "g", {"members": ["a", "b", "c"], "commit": False})["allowed"]
    conn = relate.connect(str(tmp_path / "guard" / "g.rl"))
    conn.execute("MATCH (:Answer)-[r:INCLUDES]->(:Member {id: 'd'}) DELETE r", {})
    conn.close()
    # With d removed from the stored answer, {a,b,c} equals the answered group, so nothing new is exposed.
    assert guard.check(tmp_path, "g", {"members": ["a", "b", "c"], "commit": False})["allowed"]


def test_validation(tmp_path):
    with pytest.raises(ValidationFailure):
        guard.create_ledger(tmp_path, {"id": "../x"})
    with pytest.raises(ValidationFailure):
        guard.create_ledger(tmp_path, {"id": "ok", "min_group": 1})
    guard.create_ledger(tmp_path, {"id": "ok"})
    with pytest.raises(ValidationFailure):
        guard.create_ledger(tmp_path, {"id": "ok"})
    for bad in ({"members": "x"}, {"members": ["a", "a"]}, {"members": ["bad id"]}):
        with pytest.raises(ValidationFailure):
            guard.check(tmp_path, "ok", bad)


def test_demo_marie(tmp_path):
    guard_demo.reset(tmp_path)
    a = guard_demo.ask(tmp_path, {"office": "Paris"})
    assert a["allowed"] and a["size"] == 12 and "average" in a
    b = guard_demo.ask(tmp_path, {"office": "Paris", "tenure": "1 year or more"})
    assert not b["allowed"] and b["naive_threshold_would_show"] and "average" not in b
    assert b["exposed"][0]["names"][0].startswith("Marie")


def test_api(tmp_path):
    from fastapi.testclient import TestClient
    from tallytale.api import create_app
    c = TestClient(create_app(tmp_path))
    assert c.post("/v1/guard/ledgers", json={"id": "api", "min_group": 5}).status_code == 201
    assert c.post("/v1/guard/ledgers/api/check", json={"members": [f"u{i}" for i in range(9)]}).json()["allowed"]
    r = c.post("/v1/guard/ledgers/api/check", json={"members": [f"u{i}" for i in range(1, 9)]}).json()
    assert r["allowed"] is False and r["exposed"][0]["members"] == ["u0"]
    assert c.get("/v1/guard/ledgers/nope").status_code == 404
    assert c.post("/v1/guard/demo/reset").status_code == 200
