# Tallytale

**Two "safe" numbers can name one person. Tallytale blocks the second one.**

[Live demo](https://tallytale.vercel.app) · [Open the app](https://tallytale.vercel.app/app) · Built for the Relate by Neo4j Hackathon

![Survey guard](docs/screenshots/1440x900-guard.png)

## The problem

Survey tools and HR dashboards hide any group smaller than 5. Every view below passes that rule:

| View | People | Rule (≥ 5) |
|---|---|---|
| Paris | 12 | ✅ shown |
| Paris, 1 year or more | 11 | ✅ shown |
| **Paris − Paris, 1 year or more** | **1** | ❌ Marie, exposed |

Subtract the two averages and you have Marie's answer. Culture Amp's own support guide [describes this calculation](https://support.cultureamp.com/hc/en-us/articles/206920633-Confidentiality-protections-in-Reporting-). A threshold rule checks one number at a time. The leak lives in the **history**.

## What Tallytale does

It remembers every group you have shown, in an embedded [Relate](https://pypi.org/project/relate-db/) graph, and checks each new view against that history before it is served.

```mermaid
flowchart LR
    U[Dashboard asks for a number] --> C{Tallytale check}
    C -->|read history| G[(Relate graph<br/>one .rl file)]
    G --> S[Exact solver:<br/>can any group &lt; K<br/>be added/subtracted out?]
    S -->|no| A[allowed: serve it<br/>and record the view]
    S -->|yes| B[blocked: return the<br/>subtraction as proof]
    A --> G
```

- It never sees the values being averaged, only **who** is in each group.
- It catches chains of 3 or more views, not only pairs.
- Every block comes with the exact subtraction, so a person can check it by hand.
- Every block also suggests a **safe broader view** (for example "1 year or more" across all offices) that can be shown right now.
- The **live graph** on the survey guard page redraws the Relate ledger after every check: Answer nodes, Member nodes, `INCLUDES` edges, the blocked view marked "never written", and the exposed person highlighted.

## Lifecycle of a view

```mermaid
stateDiagram-v2
    [*] --> Requested: POST /check {members, label}
    Requested --> TooSmall: group < K
    Requested --> Solving: group ≥ K
    Solving --> Differencing: combines with history<br/>to isolate < K people
    Solving --> Allowed: no small group recoverable
    Allowed --> Recorded: (:Answer)-[:INCLUDES]->(:Member)<br/>written to Relate
    TooSmall --> [*]: blocked, nothing written
    Differencing --> [*]: blocked, proof returned
    Recorded --> [*]: serve the number
```

## Use it from your app

Two calls. Serve the number only when `allowed` is `true`.

```mermaid
sequenceDiagram
    participant App as Your API
    participant T as Tallytale
    participant R as Relate (.rl)
    App->>T: POST /v1/guard/ledgers {"id":"hr","min_group":5}
    T->>R: CREATE (:Ledger)
    App->>T: POST /v1/guard/ledgers/hr/check {"members":[...12 ids],"label":"Paris"}
    T->>R: MATCH (a:Answer)-[:INCLUDES]->(m:Member)
    T-->>App: allowed: true
    App->>T: POST .../check {"members":[...11 ids],"label":"Paris, 1 year or more"}
    T->>R: MATCH history
    T-->>App: allowed: false, reason: DIFFERENCING, exposed: [e12]
```

```bash
curl -X POST http://127.0.0.1:8765/v1/guard/ledgers \
  -H "Content-Type: application/json" -d '{"id":"hr","min_group":5}'

curl -X POST http://127.0.0.1:8765/v1/guard/ledgers/hr/check \
  -H "Content-Type: application/json" -d '{"members":["e01","e02","..."],"label":"Paris"}'
```

The app's **Integrate** tab has a live playground for these calls, with the ledger graph drawn under it.

To get the graph itself: `GET /v1/guard/ledgers/<id>/graph` returns the nodes, edges and member classes, read from the `.rl` file with Cypher.

## How we use Relate, and why

**Mode: single file, embedded and persistent.** Each ledger is one Relate file, opened in-process with `relate.connect(path)`. There is no server, nothing in memory only, and no directory store.

| Where | File | What is in it |
|---|---|---|
| Survey guard | `workspace/guard/<ledger>.rl` | `(:Ledger)`, `(:Answer)-[:INCLUDES]->(:Member)` |
| Table checks | `workspace/tables/table-<id>.rl` | rows and columns, `SHOWN` / `HIDDEN` cells |
| Release review | `workspace/cases/<case>.rl` | releases, rows, signed `LIMIT` constraints, decisions |

Why a single file:
- **It is an audit trail.** Whoever owns a dashboard can hand over one file that proves what was shown and when.
- **Isolation.** Every survey or table has its own store, so one customer's members never mix with another's.
- **Runs anywhere.** Laptops, a serverless function, or offline, with no database to operate.

### Inspect the committed graphs

Two Relate stores are committed so you can open them without running the app:

```bash
# The Marie attack: "Paris" was recorded, "Paris, 1 year or more" was blocked and never written
python tasks.py inspect demo/guard-marie.rl --query "MATCH (a:Answer)-[:INCLUDES]->(m:Member) RETURN a.label AS view, count(m) AS members"

# A release-review case with its constraint graph
python tasks.py inspect demo/review.rl
```

`demo/guard-marie.rl` returns one row, `Paris | 12`. The blocked view is not in the graph.

### Graph model

```mermaid
erDiagram
    Ledger ||--o{ Answer : holds
    Answer ||--|{ Member : INCLUDES
    Answer {
        int n
        string label
        int size
    }
    Member {
        string id
    }
```

- **Embedded, one file per ledger** (`workspace/guard/<id>.rl`). No database server; copy, archive or open it read-only.
- **The question is a graph question.** "Which members sit in exactly the same set of views?" is a read over `INCLUDES` relationships. The solver works on those member classes.
- **Transactions:** a blocked view is never written; previews in table cases run inside a transaction and roll back.

Published tables use the same idea: totals become signed `LIMIT` relationships between boundaries, and what a reader can infer is a shortest signed path. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Also in the app

| Page | What it shows |
|---|---|
| Survey guard | The Marie attack, live, against a real ledger |
| Table checks | Tick hidden cells in your own table; see which a reader recovers and what else to hide. Two-way tables supported |
| Real data | Two 2020 Census totals reveal Puerto Rico's held-out row (3,285,874), checked against the source |
| Benchmarks | 48 sliding windows on Census data, 48/48 |
| Integrate | API playground, quick table check, JSON import |

## Run it

Python 3.12 and Node 22+.

```bash
python tasks.py bootstrap   # venv, npm ci, UI build
python tasks.py start       # http://127.0.0.1:8765 (localhost only)
python tasks.py verify      # pytest, brute-force oracle, browser suite, performance
```

Everything works offline after bootstrap. Nothing is uploaded. The hosted demo is a shared server that resets often, so use made-up data there.

## Limits

It guards against subtraction across shown aggregates. It does **not** cover free-text comments, response timing, outside knowledge, or values pinned by their scale limits. Up to 500 views and 5,000 members per ledger. "Eligible" means the demo rule is met, not a privacy guarantee.

## More

[Methodology](docs/METHODOLOGY.md) · [Architecture](docs/ARCHITECTURE.md) · [Cypher queries](docs/QUERIES.md) · [Test results](docs/TEST_RESULTS.md) · [Notices](NOTICES.md) · MIT [License](LICENSE)
