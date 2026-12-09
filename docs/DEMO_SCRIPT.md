# Demo script and shot list (target 1:55)

Status: **narrated video not yet recorded.** A real silent screen capture of this flow (71 s, 1366×768, recorded from the running app by Playwright on 2026-12-09) is in [demo-capture-silent.webm](demo-capture-silent.webm). It has no narration or captions; a narrated video under two minutes still has to be recorded and uploaded by the entrant.

Setup: `python tasks.py start`, browser at http://127.0.0.1:8765 at 1366×768 or larger, press "Reset demo" on the Challenge page first.

| Time | Screen | Action | Narration (spoken) |
|---|---|---|---|
| 0:00 | Challenge page | Hold on the headline | "Statistical agencies publish totals, not individuals. But totals combine. Tallytale shows what a reader can work out from everything already published." |
| 0:10 | Three cards | Point at the two totals | "These are two real numbers from the Census Bureau's 2020 Table 2: the 50 states plus DC, and the same plus Puerto Rico. Puerto Rico's own row is held out." |
| 0:20 | Run the proof | Click; let the two-step proof animate | "Tallytale stores both rows in an embedded Relate graph and finds the shortest signed path between boundaries: 3,285,874." |
| 0:32 | Reveal | Click "Reveal the official row" | "A separate checker opens cell B57: equal. Including the row itself says already exposed: the source publishes it." |
| 0:42 | Scene 2 | Start scene 2, run the proof | "Two reviewers, one ledger. My draft, California plus Oregon, is eligible on its own." |
| 0:50 | Second tab | Open second reviewer tab, run, record | "A colleague records Oregon plus Washington." |
| 0:58 | First tab | Expired banner appears; click Recheck | "My preview has expired. Rechecked against the new revision, B minus A plus C pins Oregon exactly." |
| 1:08 | Sandbox | Remove B, run, reset | "The sandbox removes B inside a rolled-back transaction to show the dependency. Nothing is written." |
| 1:15 | Scene 3, Compare rules | Click compare | "Rounding: nearest 5 and nearest 10 print the same 43,775,480. With B on record, nearest 5 leaves five possible values, under the floor; nearest 10 leaves ten." |
| 1:28 | Possible populations | Drag the slider | "Pick any value in the range and the server rebuilds a full population and checks it against every report." |
| 1:36 | Scene 4 | Run the proof on NASA eclipses | "Same solver, different domain: five centuries of eclipse counts, a five-step path through four reports." |
| 1:45 | Benchmarks | Run all 48 | "And a 48-window regression check against official rows: 48 of 48." |
| 1:50 | Graph tab or README | Show the LIMIT table | "One Relate file per case: every release, every decision, every proof. Local, checkable, open source." |

Rules for the recording: show only the real app; no mock screens; no claims that a release is "safe"; keep the NASA acknowledgment visible when scene 4 is on screen; mention that results are "eligible under this demo rule".

## Recording

A silent capture of this flow can be produced by the browser suite's recorder (Chromium screen video, no narration): set `DEMO_VIDEO=1` and run `npx playwright test e2e/demo-video.spec.ts` in `web/` (spec: `web/e2e/demo-video.spec.ts`). Output goes to `test-results/demo-video/`. Use it as a guide track or as b-roll; add narration in any editor. The submitted video must be under two minutes.
