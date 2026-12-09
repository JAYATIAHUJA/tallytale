# Query examples

All examples run read-only against a case file:

```bash
python tasks.py inspect demo/review.rl --query "<Cypher>"
python tasks.py inspect workspace/cases/<case-id>.rl --query "<Cypher>"
```

`demo/review.rl` is a seeded synthetic case (rebuild it with `python tasks.py seed`). Stop the server first if it has the same file open: Relate allows one writer, and a read-only open is refused while a writer holds the file.

## Queries the app runs for every decision

Edges for the solver (from `tallytale/graphstore.py`):

```cypher
MATCH (u:Boundary)-[r:LIMIT]->(v:Boundary)
WHERE ((r.staged = false AND r.rev <= $rev) OR r.batch = $batch) AND NOT r.src IN $exclude
RETURN r.id AS id, u.i AS u, v.i AS v, r.w AS w, r.src AS src, r.kind AS kind,
       r.rev AS rev, r.staged AS staged, r.priv AS priv
ORDER BY r.seq
```

Rows behind the edges, for proof labels and witness verification:

```cypher
MATCH (row:Row)
WHERE ((row.staged = false AND row.rev <= $rev) OR row.batch = $batch) AND NOT row.id IN $exclude
RETURN row.id AS id, row.left AS left, row.right AS right, row.mode AS mode, row.display AS display,
       row.rev AS rev, row.staged AS staged, row.label AS label, row.locator AS locator
ORDER BY row.seq
```

`$rev` lets the same query read history as of any revision; `$batch` adds the staged draft; `$exclude` implements sandbox removals.

## Try these

Every recorded row with the release that published it:

```cypher
MATCH (row:Row)-[:RECORDED_IN]->(r:Release)
RETURN r.rev AS rev, row.id AS id, row.left AS left, row.right AS right, row.mode AS mode, row.display AS display
ORDER BY rev
```

The signed constraint graph:

```cypher
MATCH (u:Boundary)-[r:LIMIT]->(v:Boundary)
RETURN r.src AS source, r.kind AS kind, u.i AS from, v.i AS to, r.w AS weight
ORDER BY r.seq
```

Release chain and approvals:

```cypher
MATCH (r:Release) OPTIONAL MATCH (r)-[:FOLLOWS]->(p:Release) OPTIONAL MATCH (d:Decision)-[:DECIDED]->(r)
RETURN r.rev AS rev, r.kind AS kind, p.rev AS follows, d.request_id AS request_id
ORDER BY rev
```

Which reports touch boundary 2 (the left edge of bin 2):

```cypher
MATCH (row:Row)-[:FROM|TO]->(b:Boundary {i: 2})
RETURN row.id AS id, row.left AS left, row.right AS right
```

Chains of up to three reports that start at boundary 0 (variable-length path over `LIMIT`):

```cypher
MATCH p = (a:Boundary {i: 0})-[:LIMIT*1..3]->(b:Boundary)
RETURN b.i AS reaches, length(p) AS steps
LIMIT 20
```

Proof that no private or staged edge survived a preview:

```cypher
MATCH ()-[r:LIMIT]->() WHERE r.staged = true OR r.priv = true RETURN count(r) AS n
```
