from tallytale import guard, guard_demo


def test_graph_reads_relate_and_blocked_view_is_not_written(tmp_path):
    guard_demo.reset(tmp_path)
    guard_demo.ask(tmp_path, {"office": "Paris"})
    blocked = guard_demo.ask(tmp_path, {"office": "Paris", "tenure": "1 year or more"})
    assert blocked["reason"] == "DIFFERENCING"

    g = guard.graph(tmp_path, guard_demo.LEDGER)
    assert [a["label"] for a in g["answers"]] == ["Paris"]
    assert len(g["members"]) == 12 and len(g["edges"]) == 12
    assert sum(len(c["members"]) for c in g["classes"]) == 12


def test_blocked_view_suggests_a_safe_broader_view(tmp_path):
    guard_demo.reset(tmp_path)
    guard_demo.ask(tmp_path, {"office": "Paris"})
    blocked = guard_demo.ask(tmp_path, {"office": "Paris", "tenure": "1 year or more"})
    assert blocked["suggestions"], "expected at least one safe alternative"
    s = blocked["suggestions"][0]
    assert s["label"] != "Paris"
    again = guard_demo.ask(tmp_path, {k: s[k] for k in ("office", "team", "tenure")})
    assert again["allowed"]


def test_graph_of_missing_ledger_is_empty(tmp_path):
    assert guard.graph(tmp_path, "nope")["answers"] == []
