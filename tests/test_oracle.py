"""Independent enumeration oracle versus the shortest-path solver."""
import itertools
import random

import pytest

from tallytale.engine import evaluate
from tallytale.solver import Edge, compile_fact, find_conflict, interval_bounds, nonneg_edges
from tallytale.transform import band, publish
from tallytale.verify import consistent, verify_population
from tallytale.witness import construct


def compositions(n, max_total):
    for v in itertools.product(range(max_total + 1), repeat=n):
        if sum(v) <= max_total:
            yield v


COMPS = {n: list(compositions(n, 12)) for n in (3, 4, 5)}


def edges_for(n, facts):
    out = []
    for f in facts:
        lo, hi = band(f["mode"], f["display"])
        out += compile_fact(f["id"], f["left"], f["right"], lo, hi)
    return out + nonneg_edges(n)


def rand_interval(rng, n):
    a = rng.randrange(0, n)
    return a, rng.randrange(a + 1, n + 1)


def make_case(seed, exact):
    rng = random.Random(seed)
    n = rng.choice([3, 4, 5])
    total = rng.randrange(0, 13)
    cuts = sorted(rng.randrange(0, total + 1) for _ in range(n - 1))
    pop = [b - a for a, b in zip([0] + cuts, cuts + [total])]
    facts = [{"id": "TOT", "left": 0, "right": n, "mode": "exact" if exact else "below", "display": total if exact else 13}]
    for k in range(rng.randrange(0, 4)):
        a, b = rand_interval(rng, n)
        mode = "exact" if exact else rng.choice(["nearest5", "nearest10", "below", "exact"])
        s = sum(pop[a:b])
        if mode == "below":
            d = s + rng.randrange(1, 4)
        else:
            d = publish(mode, s)
        facts.append({"id": f"R{k}", "left": a, "right": b, "mode": mode, "display": d})
    ta, tb = rand_interval(rng, n)
    return n, facts, (ta, tb), pop


@pytest.mark.parametrize("seed", range(600))
def test_oracle(seed):
    exact = seed % 2 == 0
    n, facts, (a, b), _ = make_case(seed, exact)
    feasible = [v for v in COMPS[n] if all(consistent(f["mode"], f["display"], sum(v[f["left"]:f["right"]])) for f in facts)]
    edges = edges_for(n, facts)
    assert feasible, "generated from a hidden population, so must be feasible"
    assert find_conflict(n + 1, edges) is None
    attainable = sorted({sum(v[a:b]) for v in feasible})
    lo, hi, lpath, upath = interval_bounds(n + 1, edges, a, b)
    assert hi is not None
    assert attainable == list(range(lo, hi + 1)), f"solver [{lo},{hi}] vs oracle {attainable}"
    for k in (lo, hi):
        w = construct(n + 1, edges, a, b, k)
        assert all(c["ok"] for c in verify_population(w, facts, n, a, b, k))
        assert tuple(w) in set(feasible)
    assert sum(e.w for e in upath) == hi and sum(e.w for e in lpath) == -lo


@pytest.mark.parametrize("seed", range(150))
def test_random_contradictions_detected(seed):
    rng = random.Random(10_000 + seed)
    n = rng.choice([3, 4, 5])
    facts = [{"id": "TOT", "left": 0, "right": n, "mode": "below", "display": 13}]
    for k in range(rng.randrange(1, 5)):
        a, b = rand_interval(rng, n)
        mode = rng.choice(["exact", "nearest5", "nearest10", "below"])
        d = rng.randrange(0, 13)
        if mode == "nearest5":
            d -= d % 5
        if mode == "nearest10":
            d -= d % 10
        if mode == "below":
            d = max(1, d)
        facts.append({"id": f"R{k}", "left": a, "right": b, "mode": mode, "display": d})
    feasible = any(all(consistent(f["mode"], f["display"], sum(v[f["left"]:f["right"]])) for f in facts) for v in COMPS[n])
    cyc = find_conflict(n + 1, edges_for(n, facts))
    assert (cyc is None) == feasible
    if cyc is not None:
        assert sum(e.w for e in cyc) < 0
        assert all(cyc[i].v == cyc[(i + 1) % len(cyc)].u for i in range(len(cyc)))


def E(*facts, n):
    return edges_for(n, [dict(zip(("id", "left", "right", "mode", "display"), f)) for f in facts])


def test_equal_cost_parallel_edges_are_distinct_and_deterministic():
    n = 3
    edges = E(("A", 0, 3, "exact", 10), ("A2", 0, 3, "exact", 10), n=n)
    ids = [e.id for e in edges]
    assert len(ids) == len(set(ids))
    r1 = interval_bounds(n + 1, edges, 0, 3)
    r2 = interval_bounds(n + 1, edges, 0, 3)
    assert r1[0] == r1[1] == 10 and [e.id for e in r1[3]] == [e.id for e in r2[3]] == ["A:upper"]


def test_five_hop_proof():
    edges = E(("R", 2, 5, "exact", 721), ("T", 0, 5, "exact", 1197), ("F", 0, 4, "exact", 969),
              ("B", 1, 4, "exact", 741), ("C", 1, 3, "exact", 499), n=5)
    lo, hi, _, up = interval_bounds(6, edges, 2, 3)
    assert lo == hi == 251
    assert [e.u for e in up] + [up[-1].v] == [2, 5, 0, 4, 1, 3]


def test_exact_zero_forced_by_nonnegativity():
    edges = E(("A", 0, 3, "exact", 5), ("B", 0, 1, "exact", 5), n=3)
    lo, hi, lpath, upath = interval_bounds(4, edges, 1, 2)
    assert (lo, hi) == (0, 0)
    assert any(e.kind == "nonneg" for e in upath + lpath)


def test_contradiction_in_unrelated_component():
    edges = E(("A", 0, 1, "exact", 3), ("X", 3, 4, "exact", 5), ("Y", 3, 4, "exact", 6), n=4)
    cyc = find_conflict(5, edges)
    assert cyc is not None and {e.src for e in cyc} == {"X", "Y"}


def test_missing_upper_path_is_unbounded_not_capped():
    edges = E(("A", 0, 1, "exact", 3), n=3)
    lo, hi, _, up = interval_bounds(4, edges, 1, 2)
    assert (lo, hi, up) == (0, None, None)
    w = construct(4, edges, 1, 2, 10 ** 12)
    assert w is not None and w[1] == 10 ** 12


def test_empty_history():
    edges = nonneg_edges(3)
    assert interval_bounds(4, edges, 0, 3)[:2] == (0, None)


def test_long_path_no_hop_ceiling():
    n = 64
    facts = [("T", 0, n, "exact", 1000)] + [(f"P{i}", i, n, "exact", 1000 - 10 * i) for i in range(1, n)]
    edges = E(*facts, n=n)
    lo, hi, _, _ = interval_bounds(n + 1, edges, 31, 32)
    assert lo == hi == 10


def _bounds_for(n, facts, a, b):
    return interval_bounds(n + 1, edges_for(n, facts), a, b)[:2]


@pytest.mark.parametrize("seed", range(80))
def test_row_order_invariance_monotonicity_and_relaxation(seed):
    n, facts, (a, b), pop = make_case(50_000 + seed, seed % 2 == 0)
    base = _bounds_for(n, facts, a, b)
    shuffled = facts[:]
    random.Random(seed).shuffle(shuffled)
    assert _bounds_for(n, shuffled, a, b) == base
    # Adding a true fact can only narrow.
    c, d = rand_interval(random.Random(seed + 1), n)
    more = facts + [{"id": "EXTRA", "left": c, "right": d, "mode": "exact", "display": sum(pop[c:d])}]
    lo2, hi2 = _bounds_for(n, more, a, b)
    assert lo2 >= base[0] and hi2 <= base[1]
    # Relaxing an exact fact to "below display+3" can only widen.
    relaxed = [dict(f, mode="below", display=f["display"] + 3) if f["mode"] == "exact" and f["id"] != "TOT" else f for f in facts]
    lo3, hi3 = _bounds_for(n, relaxed, a, b)
    assert lo3 <= base[0] and hi3 >= base[1]


def test_engine_decision_priority():
    n = 3
    base = edges_for(n, [{"id": "A", "left": 0, "right": 3, "mode": "exact", "display": 42}])
    pub = [Edge("C:upper", 0, 2, 19, "C", "upper", 2, True), Edge("C:lower", 2, 0, -19, "C", "lower", 2, True)]
    r = evaluate(n_bins=3, targets=[{"id": "M", "left": 1, "right": 2}], policy={"id": "p", "min_values": 6},
                 history_complete=True, base_edges=base, private_edges=None, public_edges=pub,
                 base_facts=[{"id": "A", "left": 0, "right": 3, "mode": "exact", "display": 42}],
                 public_draft_facts=[{"id": "C", "left": 0, "right": 2, "mode": "exact", "display": 19}])
    assert r["decision"] == "ELIGIBLE" and r["targets"][0]["proposed"]["text"] == "0 to 19"
    r2 = evaluate(n_bins=3, targets=[{"id": "M", "left": 1, "right": 2}], policy={"id": "p", "min_values": 6},
                  history_complete=False, base_edges=base, private_edges=None, public_edges=pub, base_facts=[], public_draft_facts=[])
    assert r2["decision"] == "INCOMPLETE"
