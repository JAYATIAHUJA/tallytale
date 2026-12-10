"""Two-way table check against brute-force enumeration, plus the Relate round trip and suggestions."""
import itertools
import random

import pytest

from tallytale import crosstab as xt
from tallytale.validate import ValidationFailure


def brute(cells, hidden):
    nr, nc = len(cells), len(cells[0])
    hid = [(i, j) for i in range(nr) for j in range(nc) if hidden[i][j]]
    rt = [sum(r) for r in cells]
    ct = [sum(cells[i][j] for i in range(nr)) for j in range(nc)]
    vals = {e: set() for e in hid}
    caps = [min(rt[i], ct[j]) for (i, j) in hid]
    for combo in itertools.product(*[range(c + 1) for c in caps]):
        g = [row[:] for row in cells]
        for (i, j), v in zip(hid, combo):
            g[i][j] = v
        if all(sum(g[i]) == rt[i] for i in range(nr)) and all(sum(g[i][j] for i in range(nr)) == ct[j] for j in range(nc)):
            for e, v in zip(hid, combo):
                vals[e].add(v)
    return vals


def table(cells, hidden, floor=3):
    return xt.validate({"rows": [f"R{i}" for i in range(len(cells))], "cols": [f"C{j}" for j in range(len(cells[0]))],
                        "cells": cells, "hidden": hidden, "floor": floor})


@pytest.mark.parametrize("seed", range(300))
def test_bounds_match_brute_force(seed):
    rng = random.Random(seed)
    nr, nc = rng.randint(1, 3), rng.randint(2, 3)
    cells = [[rng.randint(0, 4) for _ in range(nc)] for _ in range(nr)]
    hidden = [[rng.random() < 0.45 for _ in range(nc)] for _ in range(nr)]
    if not any(map(any, hidden)):
        hidden[0][0] = True
    t = table(cells, hidden)
    res = xt.audit(t, hidden)
    truth = brute(cells, hidden)
    for c in res["cells"]:
        seen = truth[(c["r"], c["c"])]
        assert (c["lower"], c["upper"]) == (min(seen), max(seen))
        assert seen == set(range(c["lower"], c["upper"] + 1)), "every integer between the bounds is attainable"
        assert c["lower"] <= cells[c["r"]][c["c"]] <= c["upper"]
        if not c["loop"]:
            assert c["count"] == 1, "a hidden cell on no loop of hidden cells is always determined"


def test_lone_hidden_cell_in_a_row_is_revealed_with_the_row_arithmetic():
    cells = [[41, 3, 38], [40, 35, 37]]
    hidden = [[False, True, False], [False, False, False]]
    c = xt.audit(table(cells, hidden), hidden)["cells"][0]
    assert (c["lower"], c["upper"], c["status"]) == (3, 3, "EXACT")
    assert c["how"] == {"line": "row", "name": "R0", "total": 82, "shown": 79, "value": 3}


def test_a_loop_of_four_hidden_cells_leaves_a_range():
    cells = [[5, 3, 9], [4, 6, 8], [7, 7, 7]]
    hidden = [[True, True, False], [True, True, False], [False, False, False]]
    res = xt.audit(table(cells, hidden), hidden)
    first = res["cells"][0]
    assert (first["lower"], first["upper"]) == (0, 8)
    assert len(first["loop"]) == 4


@pytest.mark.parametrize("seed", range(40))
def test_suggestion_result_is_a_true_audit_and_only_adds_cells(seed):
    rng = random.Random(1000 + seed)
    cells = [[rng.randint(0, 30) for _ in range(3)] for _ in range(3)]
    hidden = [[False] * 3 for _ in range(3)]
    hidden[rng.randrange(3)][rng.randrange(3)] = True
    t = table(cells, hidden, floor=4)
    s = xt.suggest(t)
    for i, j in s["added"]:
        assert not hidden[i][j] and s["hidden"][i][j]
    assert s["result"] == xt.audit(t, s["hidden"])
    if s["complete"]:
        assert all(c["status"] == "ELIGIBLE" for c in s["result"]["cells"])


def test_relate_round_trip_matches_in_memory_audit(tmp_path):
    doc = {"title": "Clinic visits", "rows": ["North", "South"], "cols": ["0-17", "18-64", "65+"],
           "cells": [[12, 3, 20], [15, 40, 9]], "hidden": [[False, True, False], [False, False, False]], "floor": 6, "suggest": True}
    out = xt.run_check(tmp_path, doc)
    assert (tmp_path / "tables" / f"{out['id']}.rl").exists()
    assert out["graph"]["hidden_edges_read"] == 1 and out["graph"]["lines"] == 5
    assert out["result"] == xt.audit(xt.validate(doc), doc["hidden"])
    assert out["result"]["cells"][0]["status"] == "EXACT"
    assert out["suggestion"]["complete"] is True
    assert len(out["suggestion"]["added"]) == 3, "a hidden cell needs a loop of four to stay protected"


def test_validation_errors():
    with pytest.raises(ValidationFailure):
        xt.validate({"rows": ["a"], "cols": ["b"], "cells": [[1]], "hidden": [[True]]})
    with pytest.raises(ValidationFailure):
        xt.validate({"rows": ["a", "b"], "cols": ["x", "y"], "cells": [[1, -1], [2, 3]], "hidden": [[True, False], [False, False]]})
    with pytest.raises(ValidationFailure):
        xt.validate({"rows": ["a", "b"], "cols": ["x", "y"], "cells": [[1, 1], [2, 3]], "hidden": [[False, False], [False, False]]})
