# Tallytale

**When numbers reveal more than they should.**

Survey tools, HR dashboards and analytics APIs hide any group smaller than 5 people. Each view passes that check. But a manager can look at "Paris" (12 people), then "Paris, 1 year or more" (11 people), and subtract: the difference is the one person who joined this year. Culture Amp's own support guide [walks through this calculation](https://support.cultureamp.com/hc/en-us/articles/206920633-Confidentiality-protections-in-Reporting-), and employees [say so on Reddit](https://www.reddit.com/r/managers/comments/1piodlc/anonymous_survey/).

Tallytale is a local guard for that gap. It keeps a ledger of every group already shown, in an embedded [Relate](https://pypi.org/project/relate-db/) graph file, and before a new number is served it checks whether adding and subtracting what is already out pins down any group smaller than the minimum. If it does, the view is blocked and the user sees the exact subtraction, for example `"Paris" − "Paris, 1 year or more" = Marie`. The guard never sees the values being averaged, only who is in each group.

The same engine also checks published tables (one row of groups, or two-way tables such as area × age) and keeps a release history for statistics teams; that part is described below.

Built for the Relate by Neo4j Hackathon. Everything runs on your machine. Nothing is uploaded.

**Hosted demo:** https://tallytale.vercel.app (Vercel, Relate embedded in the serverless function). It is a shared server: data lives in `/tmp` and resets whenever the instance restarts, so use made-up numbers only. For real use, run it locally as described below.

## Survey guard (start here)

Open http://127.0.0.1:8765 after `python tasks.py start` (the app opens on the guard) and press **Try the Marie attack**. The dashboard (36 invented employees) shows "Paris"; the next view, "Paris, 1 year or more", is blocked, with the subtraction that would reveal Marie and a note that a plain "at least 5 people" check would have shown it.

How it works:

- **Graph:** one Relate file per ledger (`workspace/guard/<id>.rl`). Each shown view is an `(:Answer)` node with `[:INCLUDES]` relationships to `(:Member)` nodes. A blocked view is never written.
- **Check:** every combination of shown totals is constant on each set of members that belong to exactly the same views, so any group whose total can be worked out is a union of such sets. The guard reads the ledger with Cypher, enumerates unions with fewer than K members, and solves for the add/subtract coefficients by exact rational elimination. The coefficients are the proof shown on screen. It catches chains of three or more views, not only pairs.
- **Tested:** 300 random cases compared against brute force over every small group, plus Relate round trip, dry run, a stored-relationship edit that changes the decision, API and browser tests.
- **Use it from your own code:** `POST /v1/guard/ledgers {"id": "hr-survey", "min_group": 5}`, then `POST /v1/guard/ledgers/hr-survey/check {"members": [...ids], "label": "Paris"}` before serving each aggregate; serve it only if `allowed` is true.
- **Not covered:** free-text comments, response timing, outside knowledge, and values pinned by their limits (an average of exactly 5.0 on a 1–5 scale means everyone answered 5). Up to 500 shown views and 5,000 members per ledger.

![Scene 1: two official totals give Puerto Rico's row, which the solver is not given](docs/screenshots/scene1-challenge.png)
## Who it is for

Health departments, school districts and anyone who hides small counts ("never show fewer than 10") but still publishes totals or earlier tables. Hiding a cell does not help if a reader can subtract: a total of 82 with Grade 3 = 41 and Grade 5 = 38 shown gives away a hidden Grade 4 = 3.

**Check your own table:** the "Table checks" page (`/#/drills`) has a table where you type counts and tick the ones you would hide. Tallytale checks every hidden count against everything still visible and shows, for each one, how many values a reader cannot rule out (one dot per value) and, when a count is revealed, the one line of arithmetic a reader would use. The landing page is served at http://127.0.0.1:8765/landing/ and links to the app; the app links back under "About Tallytale".

**Two-way tables (rows × columns).** Switch "Check your own table" to "Two-way table" for tables such as area × age where every row total and column total is published. Tallytale works out the exact range a reader can infer for each hidden cell (as a max-flow problem; the bounds are tested against brute-force enumeration on 300 random tables), outlines the loop of hidden cells that keeps a range open, and shows the row or column subtraction when a cell is revealed. Each check is stored in its own Relate file (`workspace/tables/table-<id>.rl`): rows and columns are nodes, shown cells are `SHOWN` relationships with their values, hidden cells are `HIDDEN` relationships with no value, and the solver reads them back with Cypher. Hidden values are never written to the file.

**Suggesting what else to hide.** When a hidden count can still be worked out, Tallytale suggests extra cells to hide (in two-way tables, cells in the same rows and columns, smallest values first, rechecked until every hidden count meets the rule) and applies the suggestion with one click. This is a greedy suggestion, not a guaranteed minimum.

Scope: two-way tables up to 12 × 12 with up to 60 hidden cells, totals published for every row and column. Three-way tables, partial totals and links between several tables are not supported.

## What it shows in two minutes

1. **Two official totals, a known answer.** The U.S. Census Bureau's 2020 Table 2 prints a total for the 50 states and DC (331,449,281) and a total that also includes Puerto Rico (334,735,155). The solver is given only those two cells, not Puerto Rico's own row (cell B57). From the two totals it derives **3,285,874**, then a separate checker opens B57: equal. B57 is in the same public spreadsheet (and in `data/official/`), so this is a drill with a known answer, not a discovery. Ticking "include the original row" shows `ALREADY_EXPOSED`: the source document itself already publishes it.
2. **Two reviewers, one ledger.** Two browser tabs work on the Pacific states. Tab 1's draft C (California + Oregon) is eligible on its own. Tab 2 records B (Oregon + Washington). Tab 1's preview immediately shows as expired; rechecking gives `B − A + C`, which pins Oregon at exactly **4,237,256**. The sandbox removes B temporarily to show the dependency, inside a transaction that is rolled back.
3. **Same printed answer, different information.** Publishing C to the nearest 5 or the nearest 10 both print **43,775,480**. With B on record, nearest 5 leaves Oregon at 4,237,255–4,237,259 (5 values, under the floor of 6, held). Nearest 10 leaves 4,237,252–4,237,261 (10 values, eligible under this demo rule). Type any value in that range and the server rebuilds and rechecks a full population.
4. **Another domain.** The same solver on NASA eclipse counts per century (228, 248, 251, 242, 228). Drafts B and C force the 1701–1800 count (251) through a five-step signed path 2→5→0→4→1→3. Protecting 1601–1700 as well shows that B alone forces it to 248. Eclipse Predictions by Fred Espenak (NASA's GSFC).

A **48-window regression check** derives the middle state of every run of three alphabetical states from three totals and compares it with the official row (48/48, with per-window timings and drill-down). The arithmetic (middle = B + C − A, where A covers all three states, B the last two and C the first two) is an identity, so 48/48 is expected by construction: it tests the whole pipeline (source parsing, graph writes and reads, solver, independent verifier) on real numbers, not the accuracy of a statistical method.

## Security and privacy of the tool itself

- The service binds to 127.0.0.1, answers only to local host names (blocks DNS rebinding), refuses state-changing requests from other web pages (Origin and Sec-Fetch-Site checks), and accepts request bodies only as `application/json`.
- Digests that cover private exact values (preview fingerprints and approval payloads) are HMAC-SHA256 with a random per-workspace key in `workspace/.secret`, so a stored digest cannot be reversed by trying every value. The synthetic demo store uses a fixed key so it is reproducible.
- Draft exact values of imported cases are kept in memory only and are never written to the case file; after a restart, re-enter them. Approved releases store only the published (rounded) rows.
- `tests/test_security.py` replays each of these attacks and requires it to fail.

## Quick start

Requirements: Python 3.12, Node 22, 24 or 26, and internet access once for installing dependencies. Tested on Windows 11 (Node 22.18) and macOS on Apple silicon (Node 22.23, 24.23 and 26.14).

```bash
python tasks.py bootstrap   # .venv from requirements.lock (hash-checked), npm ci, Playwright Chromium, UI build
python tasks.py start       # http://127.0.0.1:8765  (bound to localhost only)
python tasks.py verify      # all checks: pytest, source hashes, benchmarks, UI build, browser suite, performance
```

Other commands:

| Command | What it does |
|---|---|
| `python tasks.py inspect [file.rl] [--query "MATCH ..."]` | Read-only view of a case file; defaults to `demo/review.rl` |
| `python tasks.py seed` | Rebuilds `demo/review.rl` and `demo/review.seed.json` (synthetic data, deterministic graph digest) |
| `python tasks.py refresh --yes` | **Opt-in, uses the network.** Downloads current Census and NASA sources into a new folder and reports drift. The pinned snapshot is never changed. |
| `python tasks.py verify --quick` | Skips the browser suite and the performance run |

The app works fully offline after bootstrap. The browser suite runs Chromium with every host except 127.0.0.1 unresolvable and fails on any outside request.

## How and why Relate is used

**Mode: embedded, one Relate file per case** (`workspace/cases/<case-id>.rl`), opened in-process with `relate.connect(path)`. There is no database server.

Why this mode:

- **A case is an audit artifact.** One file holds the scope, every release, every recorded row, the constraint graph and every approval decision. You can copy it, archive it, or open it read-only with `python tasks.py inspect` while nothing else is running.
- **Private imports stay isolated.** A case imported from someone's own data never shares a store with the demo cases or with another import.
- **One writer is the right model.** Relate locks a file to a single writer. Tallytale gives each file one owner thread with a bounded queue, so two reviewer tabs are serialized safely and a stale approval is rejected instead of racing.
- **Transactions do real work.** Previews and sandbox checks stage the draft rows and their constraint edges inside a transaction, read them back through Cypher with everything else, and roll back. Approval writes the same rows and commits. A failed statement rolls the whole transaction back.

What the graph models (full schema in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):

- `(:Boundary {i})` nodes sit between bins. A published total over bins `[left, right)` becomes a `(:Row)` with `FROM` and `TO` relationships to its two boundaries and `RECORDED_IN` its `(:Release)`.
- Each row also compiles into two signed `[:LIMIT {w}]` relationships between its boundaries (upper limit forward, minus lower limit backward). Nonnegativity adds a zero-weight `LIMIT` back across every bin.
- What a reader can infer about a protected cell is a **shortest signed path** over `LIMIT` relationships. Every decision starts with a live Cypher read of those relationships (`MATCH (u:Boundary)-[r:LIMIT]->(v:Boundary) ...`); the shortest path itself is then computed in Python (Bellman–Ford, because weights can be negative) over exactly the edges read. The proof the UI animates is that path, edge by edge, with each edge linked back to its source row. Relate is the constraint store and history, not the path algorithm; `tests/test_persistence.py` shows that changing a stored `LIMIT` weight changes the answer.
- `(:Release)-[:FOLLOWS]->(:Release)` orders history; `(:Decision)-[:DECIDED]->(:Release)` records each approval with its request ID (a uniqueness constraint makes retries idempotent).

Query examples: [docs/QUERIES.md](docs/QUERIES.md).

## Truth labels

Every number in the UI carries one of these labels:

| Label | Meaning |
|---|---|
| Official observation | A value printed in a pinned official source, with its cell or page locator |
| Calculated from official observations | A sum of official values, with the cells used |
| Simulated review | The release order and policy are a scenario; the counts are real |
| Possible population | Built by the solver and rechecked by independent code; never an observation |
| Synthetic test | Invented data |

"Eligible under this demo rule" means only that at least the policy floor of integer values remains possible, given the history the case declares complete. It is not a privacy guarantee and does not model readers' other knowledge.

## Documentation

- [docs/METHODOLOGY.md](docs/METHODOLOGY.md): the model, the tightness proof, why every integer in a range is attainable, rounding, complexity, limits
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components, graph schema, request flow, concurrency
- [docs/QUERIES.md](docs/QUERIES.md): Cypher used by the app and examples to try
- [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md): what was run and what it showed, with performance numbers and hardware
- [docs/screenshots/](docs/screenshots/): real screenshots captured by the browser suite at 390×844, 768×1024, 1366×768, 1440×900 and 200% zoom
- [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md): two-minute demo script and shot list
- [docs/SUBMISSION.md](docs/SUBMISSION.md): Devpost draft, judging criteria mapped to evidence, GitHub topics checklist
- [docs/AI_DISCLOSURE.md](docs/AI_DISCLOSURE.md): how AI was used
- [schema/case.schema.json](schema/case.schema.json) and [examples/](examples/): the import format
- [NOTICES.md](NOTICES.md): data sources, acknowledgments and third-party software
- [STATUS.md](STATUS.md): build status and known gaps

## Repository layout

```
tallytale/        Python package: validation, solver, verifier, Relate store, service, API, CLI
web/              React + TypeScript UI (Vite) and Playwright browser tests (web/e2e)
tests/            pytest: unit, 600-case brute-force oracle, Relate persistence, API, schema
data/official/    pinned Census and NASA snapshots with SHA-256 manifest
schema/, examples/  import contract and sample cases
scripts/perf.py   performance measurement
demo/             seeded synthetic review store
tasks.py          bootstrap / start / verify / inspect / seed / refresh
```

## License

MIT. See [LICENSE](LICENSE). Data notices in [NOTICES.md](NOTICES.md). The U.S. Census Bureau and NASA do not endorse this project.
