# Demo script and shot list (target 1:55)

Status: **narrated video not yet recorded.** A real silent screen capture of this flow (67 s, 1366×768, recorded from the running app by Playwright on 2026-12-10) is in [demo-capture-silent.webm](demo-capture-silent.webm). It follows the order below, from the typed numbers (8,413 and 2,977) to the NASA proof, and has no narration or captions; a narrated video under two minutes still has to be recorded and uploaded by the entrant. The script below opens on numbers typed live, so viewers see a case that could not have been prepared.

Setup: `python tasks.py start`, browser at http://127.0.0.1:8765 at 1366×768 or larger, press "Reset demo" on the Challenge page first.

| Time | Screen | Action | Narration (spoken) |
|---|---|---|---|
| 0:00 | Challenge page | Hold on the headline | "Agencies publish totals, not individuals. But totals combine. Before you publish a number, Tallytale shows what a reader can work out from everything already out there." |
| 0:08 | "Try numbers nobody prepared" box | Type a total (for example 8,413) and a first part (for example 2,977); click Check my numbers | "Pick any numbers. A total over two parts is already public; I'm about to publish the first part." |
| 0:16 | New case workspace | Click Run the proof | "Tallytale builds a fresh case in its own Relate file and says hold: the second part is forced to exactly 5,436. Here is the proof: total minus first part." |
| 0:26 | Same case, draft row rule | Switch FIRST to nearest 10 | "Round the first part to the nearest 10 and the range widens enough to pass the demo rule. Eligible under this demo rule, not 'safe'." |
| 0:34 | Challenge page, scene 1 | Run the proof, then Reveal | "Same check on real Census data, as a drill with a known answer: given only the 50-state total and the total with Puerto Rico, it derives 3,285,874. The checker opens Puerto Rico's own cell: equal. That cell is in the same spreadsheet, so this tests the pipeline; it is not a discovery." |
| 0:46 | Scene 2 | Start scene 2, run the proof | "Two reviewers, one ledger. My draft, California plus Oregon, is eligible on its own." |
| 0:52 | Second tab | Open second reviewer tab, run, record | "A colleague records Oregon plus Washington." |
| 0:58 | First tab | Expired banner appears; click Recheck | "My preview has expired. Rechecked against the new revision, B minus A plus C pins Oregon exactly." |
| 1:08 | Sandbox | Remove B, run, reset | "The sandbox removes B inside a rolled-back Relate transaction to show the dependency. Nothing is written." |
| 1:15 | Scene 3, Compare rules | Click compare | "Rounding: nearest 5 and nearest 10 print the same 43,775,480. With B on record, nearest 5 leaves five possible values, under the floor; nearest 10 leaves ten." |
| 1:27 | Possible populations | Drag the slider | "Pick any value in the range and the server rebuilds a full population and checks it against every report." |
| 1:35 | Graph tab | Show the LIMIT table and the Cypher | "Every published total is a pair of signed LIMIT edges in the Relate graph. Each decision reads them live, then a shortest-path search finds the proof. Change an edge and the answer changes." |
| 1:45 | Scene 4 | Run the proof on NASA eclipses | "Same solver, different domain: five centuries of eclipse counts, a five-step path through four reports. Eclipse Predictions by Fred Espenak, NASA's GSFC." |
| 1:52 | README | Hold | "One Relate file per case: every release, every decision, every proof. Local and open source." |
Rules for the recording: show only the real app; no mock screens; no claims that a release is "safe"; keep the NASA acknowledgment visible when scene 4 is on screen; mention that results are "eligible under this demo rule"; call the Census scene a known-answer drill, and do not present the 48-window check as a discovery (it is an arithmetic identity used as a pipeline regression test).

## Recording

A silent capture of this flow can be produced by the browser suite's recorder (Chromium screen video, no narration): set `DEMO_VIDEO=1` and run `npx playwright test e2e/demo-video.spec.ts` in `web/` (spec: `web/e2e/demo-video.spec.ts`). Output goes to `test-results/demo-video/`. Use it as a guide track or as b-roll; add narration in any editor. The submitted video must be under two minutes.
