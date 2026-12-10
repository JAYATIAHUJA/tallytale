# Demo script (about 105 seconds)

Status: **narrated video not yet recorded.** The older silent capture (`demo-capture-silent.webm`) shows the previous home screen and is out of date.

Setup: `python tasks.py start`, then open http://127.0.0.1:8765 at 1366×768 or larger. The app opens on the survey guard. Press "Reset the ledger" before recording.

| Time | Screen | Action | Narration |
|---|---|---|---|
| 0:00 | Title card or the r/managers quote | Hold | "'If you stand out in your results, upper management will be chasing you down.' That's an employee talking about an anonymous survey." |
| 0:10 | Survey guard (home) | Office = Paris, press Show results | "Survey tools only show a group if at least five people are in it. Paris has twelve. Shown." |
| 0:20 | Same | Tenure = 1 year or more, press Show results | "Now Paris, people with a year or more. Eleven people, so a plain five-person rule shows it. Subtract the two, and you have the one person who joined this year: Marie." |
| 0:30 | Blocked card | Point at the equation and the note | "Tallytale blocks it and shows exactly why: Paris minus Paris-one-year-or-more equals Marie. A plain threshold would have shown it." |
| 0:42 | Ledger panel and score | Point at the counter | "Every view that is shown is stored in a Relate graph: an Answer node linked to its members. Before each new view, the guard reads those links with Cypher and checks, exactly, whether any combination pins down a group under five. It catches chains of three or more views, not only pairs." |
| 0:58 | Developer box | Scroll to the curl snippet | "Put it in front of your own endpoint. You send the member IDs of the group, never the answers. Serve the number only if allowed is true." |
| 1:10 | Table checks (nav) | Show the 82 − 41 − 38 = 3 example, then the two-way table with Apply suggestion | "The same idea for published tables: hidden counts that can be subtracted back, in one row or a two-way table, with suggestions for what else to hide." |
| 1:30 | Same | Hold | "The Census figure in the app is a drill with a known answer: the row is in the same public spreadsheet." |
| 1:37 | Guard page | Hold | "What it does not cover: free-text comments, timing, and averages pinned by their limits. 'At least five people' is not anonymity. Tallytale shows the subtraction before anyone else does." |

Unscripted judge challenge: choose any filters. Every view that would let you add and subtract down to fewer than 5 people is blocked; others are shown with their average.
