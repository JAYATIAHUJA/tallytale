# Methodology

This document states exactly what Tallytale computes, proves that its ranges are tight and that every integer inside a range is possible, and lists what the model does not cover.

## 1. The model

A case has `n` ordered, non-overlapping bins (states, centuries, regions) with unknown nonnegative integer counts `x_0 … x_{n-1}`. Define prefix sums over boundaries `0 … n`:

$$P_0 = 0,\qquad P_k = x_0 + \dots + x_{k-1}.$$

A total over the half-open interval `[l, r)` equals $P_r - P_l$. Every published value becomes an inclusive band $L \le P_r - P_l \le U$:

| Published as | Band for the true total `s` |
|---|---|
| exact `d` | $d \le s \le d$ |
| nearest 5, shown `d` (half-up) | $\max(0, d-2) \le s \le d+2$ |
| nearest 10, shown `d` (half-up) | $\max(0, d-5) \le s \le d+4$ |
| fewer than `d` | $0 \le s \le d-1$ |

Half-up rounding is integer-only: shown $= k\lfloor (2s+k)/(2k) \rfloor$ for step `k`. The band is exactly the set of integers that print as `d` (tested for 0–100 and against an independent Fraction reference up to $10^9$).

Nonnegativity of each bin is $P_{k+1} - P_k \ge 0$.

## 2. Difference constraints as a graph

Each inequality $P_v - P_u \le w$ is a directed edge `u → v` with weight `w` (stored in Relate as `(:Boundary {i:u})-[:LIMIT {w}]->(:Boundary {i:v})`):

- a band $L \le P_r - P_l \le U$ gives `l → r` with weight `U` and `r → l` with weight `−L`;
- nonnegativity gives `k+1 → k` with weight `0`.

Write $d(a, b)$ for the shortest path weight from `a` to `b` ($+\infty$ if none).

**Feasibility.** The system has a real solution if and only if the graph has no negative cycle (standard result for difference constraints). Tallytale runs Bellman–Ford from a virtual source connected to every boundary with weight 0, so a negative cycle anywhere is found. If one exists, its edges are returned as the contradiction proof: their weights sum to a negative number, while the left-hand sides telescope to 0. This separates `INCONSISTENT_HISTORY` (recorded rows alone) from `INCONSISTENT_DRAFT` (the private exact values contradict history).

## 3. Tight bounds for a protected interval

Let the target be `[a, b)`, so its count is $T = P_b - P_a$.

**Claim.** In a feasible system,

$$-d(b, a) \;\le\; T \;\le\; d(a, b),$$

and both limits are attained by integer solutions (the upper one only when $d(a,b)$ is finite).

*Validity.* Along any path $a = v_0 \to v_1 \to \dots \to v_m = b$, adding the edge inequalities $P_{v_{i+1}} - P_{v_i} \le w_i$ telescopes to $P_b - P_a \le \sum w_i$. The shortest path gives the smallest such bound. The lower limit is the same argument from `b` to `a`.

*Attainment of the upper limit.* Add an auxiliary node `s` with an edge `s → a` of weight 0 and an edge `s → v` of weight `W` to every other boundary, where `W` is a large integer. Since the system has no negative cycle, neither does the extended graph (`s` has no incoming edges). Let $y_v$ be the shortest distance from `s`. Shortest-path distances satisfy $y_v \le y_u + w$ for every edge `u → v`, so $P = y$ satisfies every constraint. Every path weight in the original graph is at least $-S$, where `S` is the sum of the absolute values of the negative weights, so for $W \ge S$ any path through an edge `s → v` with $v \ne a$ costs at least 0: hence $y_a = 0$. For `W` also at least $d(a,b) + S$, the cheapest route to `b` goes through `a`, so $y_b = d(a, b)$ and $T = y_b - y_a = d(a, b)$. All weights are integers, so the solution is integral; nonnegativity holds because it is one of the constraints. The lower limit is symmetric with `s → b` of weight 0.

*Unbounded case.* If `b` is not reachable from `a`, no chain of reports caps the target from above. Tallytale reports "no upper limit from these reports" and the demo policy holds it (`UNBOUNDED`). The lower limit is always finite because nonnegativity edges give a path from any boundary back to any earlier one.

## 4. Every integer in the range is attainable

**Claim.** If $\ell = -d(b,a)$ and $u = d(a,b)$ are the limits, then for every integer `k` with $\ell \le k \le u$ there is a nonnegative integer population consistent with every report and with $T = k$.

*Proof.* Add the two "pin" edges `a → b` with weight `k` and `b → a` with weight `−k` (that is, $T = k$). Any new negative cycle must use a pin edge. A simple cycle using `a → b` closes with a path from `b` back to `a` of weight at least $d(b,a) = -\ell$, so its weight is at least $k - \ell \ge 0$. A simple cycle using `b → a` closes with a path from `a` to `b` of weight at least $u$, so its weight is at least $u - k \ge 0$. A closed walk using both pins splits into two such cycles. So no negative cycle appears, the pinned system is feasible, and Bellman–Ford from a virtual source returns integer potentials $P$; the population is $x_i = P_{i+1} - P_i \ge 0$.

This is exactly how the "Possible populations" view works: the server pins the chosen value, solves, and then `tallytale/verify.py`, which does not import the solver or the rounding module, recomputes every report's printed value from the population and checks nonnegativity and the target sum. A value outside the range is rejected by the solver (the pinned system has a negative cycle), not by the UI.

The decision count is therefore $u - \ell + 1$ possible values, and it is exact, not an estimate.

## 5. Decisions

For each protected target Tallytale computes the range twice: from recorded history alone (baseline) and with the draft added (proposed). The policy floor `min_values` (6 in the demo cases) applies to the number of possible values.

| Status | Condition | Effect |
|---|---|---|
| `ALREADY_EXPOSED` | baseline is a single value | hold; a sandbox removal cannot undo a real publication |
| `EXACT` | proposed is a single value, baseline was not | hold |
| `BASELINE_NARROW` | baseline already has fewer than the floor | hold |
| `NARROW` | proposed has fewer than the floor | hold |
| `UNBOUNDED` | no upper limit | hold (conservative demo rule) |
| `ELIGIBLE` | none of the above | "Eligible under this demo rule" |

Before any target is assessed, the batch must pass the contract (`INVALID`, `OUT_OF_SCOPE`), declare complete history (`INCOMPLETE`), and be consistent (`INCONSISTENT_HISTORY`, `INCONSISTENT_DRAFT`). If a proof path or witness fails independent verification the result is `INTERNAL_ERROR` and nothing can be recorded. The batch decision is the worst target status in the order above.

The proof shown in the UI is the shortest path itself. Each step is one `LIMIT` relationship: forward steps add a report's upper limit; backward steps subtract its lower limit (a reader who knows a big block and a smaller block inside it can subtract); nonnegativity steps cost 0. The running total of the steps equals the bound. Every path is re-walked against the edges read from Relate (`verify_path`) before it is shown.

## 6. Complexity

With `n` bins there are $V = n + 1$ boundaries and $E = 2R + n$ edges for `R` rows. Bellman–Ford is $O(VE)$, with early exit when a pass changes nothing. One preview with `T` targets runs one feasibility check and two bound searches per target for both baseline and proposal, plus two witness constructions per target: $O(T \cdot V \cdot E)$. The contract caps $n \le 64$, $R \le 256$, $T \le 16$, so the worst case is about $16 \times 4 \times 65 \times 640 \approx 2.7$ million edge relaxations. Measured on that fixture: median 94.5 ms per preview over HTTP, p95 120.8 ms (see [TEST_RESULTS.md](TEST_RESULTS.md)).

## 7. What this does not cover

- **Only linear sums over one ordered scope.** Cross-tabulations, overlapping geographies, means, medians and other statistics are out of scope. Rows from another scope are rejected (`OUT_OF_SCOPE`).
- **Declared history only.** "Complete" means complete within the case file. Real readers may know more (administrative data, other tables, news). The benchmark cases say this explicitly.
- **A count of possible values is not a privacy guarantee.** A range of 10 can still be sensitive; the floor is a demo policy. Tallytale never claims a release is safe.
- **Rounding models.** Half-up nearest 5 and nearest 10, and "fewer than". Banker's rounding, random rounding and noise are not modelled.
- **The 48-window check is an algebraic regression test by construction**, not a statistical accuracy study or evidence of 48 real disclosures.
