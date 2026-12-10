# Submission kit

Nothing here has been published or submitted. Publishing the repository, changing its visibility, uploading a video and submitting on Devpost are left to the entrant.

## Devpost draft

**Name:** Tallytale

**Tagline:** When numbers reveal more than they should.

**Opener.** "Only show groups of 5 or more" is how survey tools and HR dashboards promise anonymity. Two allowed views, "Paris" and "Paris, 1 year or more", subtract to one person. Tallytale remembers every group already shown in a Relate graph and blocks the view that completes the subtraction, showing the exact arithmetic. It never sees the answers, only who is in each group.

**Inspiration.** Agencies, schools and companies publish totals so no individual is exposed. But totals combine. Two honest tables can subtract to a number nobody meant to publish, and the person approving the second table usually cannot see the first. We wanted a tool that answers, before release: given everything already out there, what can a reader now work out?

**What it does.** Survey guard: a ledger of shown groups, `(:Answer)-[:INCLUDES]->(:Member)` in a Relate file, checked with exact elimination before every new view (`/#/guard`, `POST /v1/guard/ledgers/{id}/check`). For published tables: Tallytale keeps a ledger of every published total for a dataset and checks each new draft against it. For every protected cell it reports the exact range a reader could infer, how many integer values remain, and a signed arithmetic proof (add this report, subtract that one) that anyone can verify by hand. It builds full example populations at both ends of the range and at any value you choose, and an independent checker rechecks each one against every report. Two reviewers can work at once: when one records a release, the other's preview expires and must be rechecked. A sandbox shows "what if this had not been published" without touching the record.

It is demonstrated on real data, honestly labelled. A known-answer drill: given only two genuine Census totals, the solver derives Puerto Rico's 2020 population (3,285,874), and a separate checker confirms it against cell B57, which sits in the same public spreadsheet. The app opens on "Check your own table": type counts, tick the ones you would hide, and see for each hidden count how many values a reader cannot rule out (one dot per value) and the one line of arithmetic that reveals it. It also handles two-way tables (such as area × age) and suggests which extra cells to hide. The same solver handles NASA eclipse counts, and a 48-window pipeline regression check (an arithmetic identity, so 48/48 is expected) runs end to end on official state rows.

**How we built it.** Each case is one embedded Relate file. Bin boundaries are nodes; each published total is a `Row` connected to its two boundaries and compiled into two signed `LIMIT` relationships; nonnegativity adds zero-weight `LIMIT`s. The tightest inference is a shortest signed path over `LIMIT` relationships: every decision starts with a live Cypher read of those edges, then Bellman–Ford (in Python, since weights are negative) finds the path, and the proof in the UI is that path. Relate is the constraint store and the release history; change a stored edge weight and the answer changes (tested). Previews stage the draft inside a Relate transaction and roll back; approvals commit with an idempotent `Decision` node. Backend: Python 3.12, FastAPI, relate-db 1.6.0. Frontend: React and TypeScript. Tested with pytest (including a 600-case brute-force oracle) and a Playwright browser suite that runs offline.

**Challenges.** Making "eligible" honest: we prove the range is tight and that every integer in it is achievable, and we label results "eligible under this demo rule" rather than "safe". Getting concurrency right with a single-writer embedded store: one owner thread per file, stale-preview detection on both client and server, and retry-safe approvals.

**Accomplishments.** Exact reconstruction of a real official value from two real totals, checked against the official cell; a "Check your own table" entry for numbers nobody prepared; proofs short enough to read; independent verification of every witness; one portable file per case that can be inspected read-only.

**What we learned.** Rounding to the nearest 5 or 10 can print the same number while leaving very different amounts of information. A graph is the natural shape for "which reports chain together".

**What's next.** Three-way tables and links between several tables, other rounding schemes, and import from common statistical table formats.

**Built with:** relate-db, python, fastapi, react, typescript, vite, playwright, pytest.

**How Relate is used (required answer).** Embedded mode, one `.rl` file per case. Boundaries, rows, releases and decisions are nodes; `LIMIT` relationships carry the signed constraints the solver reads with Cypher for every decision; transactions isolate previews and sandboxes; uniqueness constraints make approvals idempotent. Details: README "How and why Relate is used".

**AI disclosure:** see [AI_DISCLOSURE.md](AI_DISCLOSURE.md).

## Judging criteria mapped to evidence

| Criterion (weight) | Evidence in this repository |
|---|---|
| Use of Relate and connected context (30) | One embedded `.rl` per case (`tallytale/graphstore.py`); boundary/row/release/decision graph with `LIMIT`, `FROM`, `TO`, `RECORDED_IN`, `FOLLOWS`, `DECIDED`; every decision reads `LIMIT` relationships live (`EDGE_READ`); proof = graph path, shown in the Graph tab with the Cypher used; staged previews and sandboxes via transaction rollback; uniqueness constraints for idempotent approvals; read-only `inspect`; [QUERIES.md](QUERIES.md); persistence tests in `tests/test_persistence.py`; restart test in the browser suite |
| Functionality (25) | Four guided scenes, a "Check your own table" entry and a 48-window pipeline check working end to end in the browser (`web/e2e/acceptance.spec.ts`, 16 tests); two-way tables with max-flow bounds, loop explanations and suggested extra cells to hide; import with field-level errors; approve, export, reproduce; restart persistence; [TEST_RESULTS.md](TEST_RESULTS.md) |
| Usefulness (20) | Pre-release disclosure review for anyone publishing aggregate tables; JSON import with schema; rounding comparison shows the finest passing option; two-reviewer stale detection; public export contains only allowlisted fields |
| Documentation and reproducibility (15) | README quick start; `tasks.py bootstrap/start/verify`; hash-locked `requirements.lock` and `package-lock.json`; pinned official snapshots with SHA-256; [METHODOLOGY.md](METHODOLOGY.md) with proofs; clean-room verification recorded in [TEST_RESULTS.md](TEST_RESULTS.md); screenshots at five layouts |
| Creativity (10) | Disclosure review as shortest signed paths in a graph; animated signed proofs; "possible populations" rebuilt live by the server; same-printed-answer rounding scene; official row revealed only after solving; "Check your own table" entry for values nobody prepared |

## Checklist before submitting (entrant actions)

- [x] GitHub repository created and pushed: https://github.com/JAYATIAHUJA/tallytale (currently **private**).
- [ ] Make the repository public (needs your authorization).
- [ ] Add GitHub topics: `relate`, `relate-neo4j-hackathon` (required), optionally `neo4j`, `graph`, `disclosure-control`, `python`, `react`.
- [ ] Confirm the README answers how and why Relate is used and which mode (it does: "How and why Relate is used").
- [ ] Record a narrated video under 2 minutes from [DEMO_SCRIPT.md](DEMO_SCRIPT.md) and upload it (not done; a silent capture exists, see that file).
- [ ] Paste the Devpost draft above; attach screenshots from `docs/screenshots/`.
- [ ] Keep the AI disclosure in the submission.
- [ ] Deadline: December 11, 2026, 6:00 pm PST (as checked on 2026-12-09).
