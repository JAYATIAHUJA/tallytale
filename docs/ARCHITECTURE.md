# Architecture

```
Browser (React + TypeScript, served from web/dist by the same process)
   │  JSON over HTTP, 127.0.0.1 only, strict CSP, no third-party assets
   ▼
FastAPI app  tallytale/api.py         /v1/... routes, error mapping (404/409/413/422/503)
   ▼
Workspace    tallytale/service.py     validation, preview / compare / sandbox / witness / approve / export
   ▼
Owner thread tallytale/graphstore.py  one per case file, bounded queue (32), the only connection
   ▼
Relate       workspace/cases/<id>.rl  embedded graph file (relate-db 1.6.0)

Pure functions (no I/O): validate.py, transform.py, solver.py, witness.py, verify.py, engine.py
```

## Graph schema (per case file)

```
(:Case {id, title, revision, ...})-[:HAS_SCOPE]->(:Scope {id, bins, unit, ...})
(:Case)-[:HAS_RELEASE]->(:Release {rev, kind, policy_json, targets_json, history_complete, request_id})
(:Release)-[:FOLLOWS]->(:Release)                      newer release points to the one it was based on
(:Boundary {i, before, after})                         n + 1 nodes for n bins
(:Row {id, left, right, mode, display, lo, hi, rev, label, locator})
(:Row)-[:FROM]->(:Boundary)   (:Row)-[:TO]->(:Boundary)   (:Row)-[:RECORDED_IN]->(:Release)
(:Boundary)-[:LIMIT {id, src, kind, w, rev, staged, batch, priv}]->(:Boundary)
(:Decision {request_id, payload_digest, response_json})-[:DECIDED]->(:Release)
```

Uniqueness constraints: `Case.id`, `Row.id`, `Release.rev`, `Boundary.i`, `Decision.request_id`.

## Request flow

**Preview** (`POST /v1/cases/{id}/preview`): validate the draft against the contract; on the owner thread, open a transaction, write the draft rows and their `LIMIT` edges with `staged = true` and a batch tag, run the edge and row reads (`EDGE_READ`, `FACT_READ` in `graphstore.py`) once for the baseline and once including the batch, roll back. The engine then solves, builds proof terms and witnesses, and verifies them. The receipt carries a fingerprint over the base revision, draft, engine version and result. Private exact values are written only as `priv = true` edges inside the rolled-back transaction.

**Approve**: same staging, recompute, compare the fingerprint and base revision with what the client checked (`STALE` if the ledger moved, `HELD` if the result is not eligible), then convert the staged public rows to recorded rows, delete private edges, create the `Release` and `Decision`, and commit. The request ID is unique, so a retry returns the stored response (`replayed: true`) and a reused ID with a different payload is rejected.

**Sandbox / witness**: like preview, plus temporary removals (`exclude` list in the reads), extra public clues and extra targets. Always rolled back; sandbox results are never approvable.

**Export** (`GET /v1/cases/{id}/export/{rev}`): rows recorded in that approval, rebuilt from an allowlist (`left`, `right`, `mode`, `display`). `POST /reproduce` re-derives the bounds from an export alone and compares them with the recorded decision.

## Concurrency and failure handling

- One owner thread per file serializes all writes; the queue is bounded and a full queue returns `503` with a retry message.
- A failed statement rolls back the whole transaction (Relate marks the transaction failed).
- The UI polls the case every 3 s and on focus. If the shared ledger moves past the revision a preview was checked at, the preview is shown as expired and the record button is replaced by "Recheck". The server enforces the same rule.
- Each tab keeps its own draft in `sessionStorage`; the recorded ledger is shared.
- Out-of-order responses are ignored by sequence number in the UI.

## Sources

`tallytale/sources.py` parses the Census XLSX (sheet "Table 2", rows 5–58) and the NASA century pages, normalizes them to CSV and pins SHA-256 hashes in `data/official/manifest.json`. `load_snapshot()` refuses to load a file whose hash does not match. `refresh-sources` writes to a new dated folder and reports drift; adopting a new vintage is a manual step.
