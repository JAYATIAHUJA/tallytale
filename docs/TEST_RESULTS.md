# Test results

All numbers below come from runs on the machine described at the end. Nothing here is estimated. Raw logs: `test-results/verify.log`, `test-results/cleanroom-verify.log`, `test-results/cleanroom-bootstrap.log`, `test-results/e2e.json`, `docs/perf-results.json`. Local user paths in the committed logs are replaced with `<repo>` and `<cleanroom>`; nothing else is edited.

## `python tasks.py verify` (project folder, rerun 2026-12-11 after the security fixes and guard-first home)

| Step | Result | Time |
|---|---|---|
| pytest: unit, 600-case brute-force oracle, 150 contradiction cases, 300-case two-way brute-force oracle, 300-case survey-guard brute-force oracle, security attack replays, Relate persistence, API, schema | **1574 passed** | 20.2 s |
| Pinned source hashes and cross-check against the supplied extract | all true | 0.6 s |
| Public-data benchmarks | Census PR match, Pacific match, NASA match (both targets), **48/48 windows in 265.0 ms** (an arithmetic identity, so this is a pipeline regression check) | 1.0 s |
| UI typecheck (`tsc --noEmit`) and Vite production build | pass | 7.9 s |
| Playwright 1.65.2 browser acceptance suite (Chromium, internet blocked) | **17 passed** (1 skipped: the optional demo recorder) | 62.5 s |
| Performance: 100 previews on the 64-bin / 256-row / 16-target fixture | median 75.5 ms, p95 140.4 ms, max 164.2 ms | 11.0 s |

The run before the survey guard gave 1263 pytest and 16 browser tests, median 83.2 ms, p95 153.6 ms. The run before two-way tables gave 919 pytest and 15 browser tests, median 89.5 ms, p95 157.1 ms. The clean-room run below predates two-way tables.

## Clean-room run

The repository was copied without `.venv`, `node_modules`, `dist`, `workspace` or test output to a fresh folder under `%TEMP%`, then:

```
python tasks.py bootstrap   # uv venv (Python 3.12.13), hash-checked install of requirements.lock, npm ci (70 packages), UI build
python tasks.py verify
```

Bootstrap was started from a Python 3.13 interpreter on PATH; `tasks.py` created the Python 3.12 venv with uv. Result: **all six steps passed**: 919 pytest, sources true, 48/48 windows (234.0 ms), build, 15 browser tests, performance median 101.4 ms / p95 128.7 ms / max 190.9 ms / cold first call 65.1 ms. The copy was deleted afterwards to free disk space; its logs are kept in `test-results/`.

## What the browser suite covers (`web/e2e/acceptance.spec.ts`)

Each test runs against the real production build served by the real service with an empty workspace, in a fresh browser profile. Chromium starts with every host except 127.0.0.1 unresolvable, and a fixture fails any test that logs a console error or requests a non-local URL.

1. Scene 1: fresh profile (empty storage); headline "Hiding a small number doesn't hide it."; totals 331,449,281 and 334,735,155; proof gives 3,285,874; "no upper limit" with the first total alone; reveal shows cell B57 equal; including the original row gives `ALREADY_EXPOSED`.
2. Sources page shows the NASA acknowledgment verbatim and never says "privacy safe".
3. Scene 2 in two tabs: C eligible (0–43,775,479); second tab loads draft B, records revision 2; first tab shows the expired banner naming B, offers no record button; recheck gives `EXACT` 4,237,256 with a three-step proof (A, B, C); sandbox remove B → eligible 0–43,775,479; reset clears; ledger still revision 2; history lists revision 2.
4. Scene 3: nearest 5 and nearest 10 both print 43,775,480; 4,237,255–4,237,259 (5 values, held) versus 4,237,252–4,237,261 (10 values, eligible); "Use in draft" switches the mode and rechecks; witnesses at 4,237,252 and 4,237,261; typing 4,237,257 triggers a server witness call returning `feasible: true, verified: true`; 4,237,262 is rejected by the solver; the slider (Home key) recomputes at 4,237,252.
5. Scene 4 (NASA): `EXACT` 251; proof sources in order R, T, F, B, C (path 2→5→0→4→1→3); graph tab lists LIMIT relationships; with C removed and 1601–1700 also protected, the sandbox shows 1601–1700 exactly 248 and 1701–1800 not exact.
6. 48 windows: Run all → 48/48 and 48 passing tiles; drill-down shows a match; after reload the cached result is labelled with engine version and input digest.
7. Import of unseen JSON: total 11 with first bin 5 → `EXACT` 6; nearest 5 → 4–8 (held, too few values); nearest 10 → 0–6 (eligible); a random case (total and first value drawn at run time, recorded as a test annotation) gives total − first; the Challenge page's "Check your own table" with its example (41, hidden 3, 38, total published) opens a fresh case that is checked automatically and holds with exactly 3, showing the one-dot "revealed" picture and the equation "82 − 41 − 38 = 3"; hiding Grade 5 as well gives 0–41 for Grade 4, eligible under this demo rule; a structurally broken file lists `/scope` errors; malformed JSON shows an error and stays on Import.
7b. Check your own table, more: "Suggest what else to hide" on the one-row example suggests Grade 5 (38) and ticks it; the two-way example (clinic visits, area × age) holds with a revealed cell, suggests 3 more cells, and after "Apply suggestion and recheck" is eligible under this demo rule, with a loop of hidden cells explained and the Relate file named.
7c. Survey guard: from the home page link, reset the ledger, show "Paris" (12 people, average shown), then "Paris, 1 year or more" is blocked naming Marie with the note that a plain 5-person check would have shown it; no average is displayed; "Try the Marie attack" reproduces it with a fresh ledger.
8. Keyboard only: skip link is the first Tab stop; Run the proof and Reveal by Tab + Enter; inspector tabs move with arrow keys and keep focus; the About drawer opens with Enter and closes with Escape.
9. Approve on a separate service: record revision 2, download the public file, parse it: exactly `{"scope": "survey-3", "rows": [{"left": 0, "right": 2, "mode": "exact", "display": 19}]}` and no `exact_value`; stop the service, start it again on the same workspace, reload: revision 2 and its history are still there; `POST /reproduce` with the downloaded file returns `reproduced: true`.
10–14. Layouts 390×844, 768×1024, 1366×768, 1440×900 and 200% zoom (683×384 CSS px at 2× pixels): Challenge (after a proof), a workspace with a proof, Cases, Import, Benchmarks and Sources have no horizontal page overflow; full-page screenshots saved to `docs/screenshots/`.
15. With all non-local requests aborted by the test, the main pages work and the document loads no web fonts; zero outside requests.

Screenshots were inspected by eye. Defects found and fixed during this pass: tables overflowing on phones (wrapped in scroll containers; grid columns set to `minmax(0, 1fr)`), screen-reader-only text inside scrolled tables widening the page, benchmark tiles too narrow for their timing text, a stray history marker on graph badges, the Graph tab note rendered at an oversized font, and phone-width proof and coverage diagrams (now horizontally scrollable at a readable minimum width).

## Performance

`python scripts/perf.py` starts the service in a new process with an empty workspace, imports the fixture over HTTP, then times 100 `POST /v1/cases/{id}/preview` calls end to end (HTTP, Relate staging and reads, solve, independent verification, receipt). Fixture: 64 bins, 256 recorded rows (nearest 10 or "fewer than", spans of 4–64 bins), 16 protected targets, 1–3 draft rows per preview, seed 20261209; 588 LIMIT relationships read per preview. Decisions across the 100 previews: 79 eligible, 19 narrow, 2 exact.

| Run | Cold first call | Median | p95 | Max | Target |
|---|---|---|---|---|---|
| Project folder (2026-12-11, security fixes) | n/a | **75.5 ms** | **140.4 ms** | 164.2 ms | same |
| Project folder (2026-12-11, survey guard) | n/a | **70.7 ms** | **106.1 ms** | 140.9 ms | same |
| Project folder (2026-12-10, two-way tables) | n/a | **83.2 ms** | **153.6 ms** | 189.9 ms | same |
| Project folder (2026-12-10, earlier) | 137.9 ms | **89.5 ms** | **157.1 ms** | 194.5 ms | median < 250 ms, p95 < 1 s |
| Project folder (2026-12-10, earlier) | 68.7 ms | 94.3 ms | 117.2 ms | 142.0 ms | same |
| Project folder (2026-12-09) | 120.0 ms | 97.2 ms | 118.9 ms | 130.1 ms | same |
| Clean room | 65.1 ms | 101.4 ms | 128.7 ms | 190.9 ms | same |

Server-reported medians: Relate graph read about 15 ms, solve about 61 ms. Service start-up to healthy about 1–1.7 s.

Earlier in development the same fixture measured median 194.5 ms / p95 309 ms. Profiling showed half the time in `Fraction` arithmetic in the verifier and an 800 KB receipt (full per-fact check lists for every witness). The verifier now uses integer quotient/remainder rounding (still a different formulation from the transform module, and tested against a Fraction reference) and prefix sums; receipts carry only the check count and any failures, with full lists available from the witness endpoint.

## Environment

Windows 11 (10.0.26300), Intel64 Family 6 Model 183 (16 logical CPUs), 16 GB RAM. Python 3.12.13 (uv), relate-db 1.6.0, FastAPI 0.166.0, Starlette 1.10.0, Uvicorn 0.56.0, httpx 0.29.0, pytest 9.2.0. Node 22.18.0, npm 10.9.3, Playwright 1.49.1 with Chromium build 1148.

## Not covered

- Only Chromium was tested; Firefox and WebKit were not run.
- Windows 11 and macOS on Apple silicon were tested; Linux was not.
- Screen readers were not tested with real assistive technology; coverage is keyboard operation, ARIA roles and live regions.
- No narrated demo video has been recorded (see [DEMO_SCRIPT.md](DEMO_SCRIPT.md)).
