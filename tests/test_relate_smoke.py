"""The Relate persistence spike, kept as a real test."""
import relate


def test_relate_file_spike(tmp_path):
    p = tmp_path / "spike.rl"
    db = relate.connect(str(p))
    db.autocommit = False
    for i in range(4):
        db.execute("CREATE (:Boundary {i: $i})", {"i": i})
    db.execute("MATCH (a:Boundary {i: $u}), (b:Boundary {i: $v}) CREATE (a)-[:LIMIT {w: $w, src: $s}]->(b)", {"u": 0, "v": 3, "w": 42, "s": "A"})
    db.commit()
    db.execute("MATCH (a:Boundary {i: 1}), (b:Boundary {i: 3}) CREATE (a)-[:LIMIT {w: 25, src: 'B'}]->(b)")
    staged = db.execute("MATCH ()-[r:LIMIT]->() RETURN r.src AS src ORDER BY src").fetchall()
    assert [r["src"] for r in staged] == ["A", "B"]  # staged write visible inside the transaction
    db.rollback()
    db.execute("MATCH (a:Boundary {i: 0}), (b:Boundary {i: 2}) CREATE (a)-[:LIMIT {w: 19, src: 'C'}]->(b)")
    db.commit()
    try:
        relate.connect(str(p), read_only=True)
        locked = False
    except relate.OperationalError:
        locked = True
    assert locked, "an open writer must block a second read-only open"
    db.close()
    with relate.connect(str(p), read_only=True) as view:
        rows = view.execute("MATCH (u:Boundary)-[r:LIMIT]->(v:Boundary) RETURN u.i AS u, v.i AS v, r.w AS w, r.src AS src ORDER BY src").fetchall()
        assert rows == [{"u": 0, "v": 3, "w": 42, "src": "A"}, {"u": 0, "v": 2, "w": 19, "src": "C"}]
        try:
            view.execute("CREATE (:X)")
            wrote = True
        except relate.Error:
            wrote = False
        assert not wrote


def test_failed_statement_requires_rollback(tmp_path):
    db = relate.connect(str(tmp_path / "x.rl"))
    db.autocommit = False
    db.execute("CREATE CONSTRAINT u IF NOT EXISTS FOR (n:N) REQUIRE n.id IS UNIQUE")
    db.commit()
    db.execute("CREATE (:N {id: 1})")
    db.commit()
    try:
        db.execute("CREATE (:N {id: 1})")
    except relate.IntegrityError:
        pass
    db.rollback()
    assert db.execute("MATCH (n:N) RETURN count(n) AS n").fetchall() == [{"n": 1}]
    db.close()
