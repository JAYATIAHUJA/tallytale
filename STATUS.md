# Tallytale build status

Last updated: 2026-12-10 (build complete; audit fixes applied; submission steps outstanding)

## Done (verified by running)

- Backend: validation, integer rounding, difference-constraint solver, witnesses, independent verifier, decision engine; one embedded Relate file per case with an owner thread, staged previews, idempotent approvals, export and reproduce; FastAPI service and CLI.
- Official sources fetched 2026-12-09T07:20Z, pinned with SHA-256 in `data/official/`.
- UI: Challenge (scene 1 and guided scenes 2–4), Cases, workspace (decision panel, coverage, draft editor, Proof, Compare rules, Possible populations, Sandbox, History, Graph), Import, Benchmarks, Sources.
- `tasks.py` bootstrap / start / verify / inspect / seed / refresh; `pyproject.toml`; hash-locked `requirements.lock`; `web/package-lock.json`; `.gitignore`.
- JSON Schema `schema/case.schema.json`, examples in `examples/`, schema tests.
- Docs: README, METHODOLOGY, ARCHITECTURE, QUERIES, TEST_RESULTS, DEMO_SCRIPT, SUBMISSION (Devpost draft, criteria table, topics checklist), AI_DISCLOSURE, NOTICES, LICENSE (MIT).
- Temporary spike files removed.

## Evidence (2026-12-09, details in docs/TEST_RESULTS.md)

- `python tasks.py verify`: all 6 steps pass. pytest 919 passed; sources true; benchmarks match, 48/48 windows; UI build; Playwright 15 passed (offline, 5 layouts incl. 200% zoom, keyboard, two tabs, restart, export); perf median 97.2 ms, p95 118.9 ms (targets 250 ms / 1 s).
- Clean-room copy: bootstrap from locks + verify, all 6 steps pass (perf median 101.4 ms, p95 128.7 ms).
- 2026-12-10 rerun after audit fixes ("Check my numbers" box, honest Census/48-window/graph wording, scrubbed log paths): all 6 steps pass; pytest 919, Playwright 15, perf median 94.3 ms, p95 117.2 ms.
- 2026-12-10 second rerun: app opens on "Check your own table" (hidden counts checked automatically, dots and one-line equation), plain-language labels, landing page served at /landing/ and linked both ways. All 6 steps pass; pytest 919, Playwright 15, perf median 89.5 ms, p95 157.1 ms.
- 2026-12-10 third rerun after adding two-way tables (max-flow bounds, loops, Relate file per check) and "suggest what else to hide": all 6 steps pass; pytest 1263 (344 new two-way tests incl. 300 brute-force cases), Playwright 16, perf median 83.2 ms, p95 153.6 ms.
- 2026-12-11 survey guard (differencing guard for minimum-group-size dashboards: Relate ledger of shown groups, exact elimination, proof, /#/guard demo, guard API): all 6 steps pass; pytest 1571 (308 new guard tests incl. 300 brute-force), Playwright 17, perf median 70.7 ms, p95 106.1 ms.
- Silent 67 s screen capture of the demo flow in the current script order (re-recorded 2026-12-10): `docs/demo-capture-silent.webm`.

## Known gaps / defects

- No narrated demo video yet. The pitch now leads with the survey guard; docs/DEMO_SCRIPT.md predates it.
- No Devpost entry found publicly as of 2026-12-10 (https://devpost.com/software/tallytale returned 404): submit before 2026-12-11 6 pm PST.
- 2026-12-11 audit fixes: keyed (HMAC) fingerprints and approval digests, import drafts kept in memory only, Host/Origin/Sec-Fetch-Site and JSON-only checks; guard is the home screen, table drills at /#/drills; two-way suggestion wording no longer claims a minimum. Verify: all 6 steps pass, pytest 1574, Playwright 17, perf median 75.5 ms, p95 140.4 ms.
- GitHub repository https://github.com/JAYATIAHUJA/tallytale is public with the required topics; the Devpost submission is the entrant's action.
- The silent capture predates the "Check your own table" entry and two-way tables.
- Tested on Windows 11 and macOS (Apple silicon), Chromium only; Linux, Firefox and WebKit were not run.
- `npm ci` reports audit advisories for dev-only tooling at the pinned versions; not reviewed in detail. The shipped bundle contains only React and React DOM.
- Starlette's TestClient prints a deprecation warning about httpx; filtered in pytest config, no functional effect.

## Next command

```
python tasks.py start        # then open http://127.0.0.1:8765
python tasks.py verify       # re-run every check
```
