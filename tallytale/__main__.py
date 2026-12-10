"""Command line: python -m tallytale <command>."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import relate

from . import ENGINE_VERSION
from .canonical import digest

ROOT = Path(__file__).resolve().parent.parent


def cmd_serve(a):
    import uvicorn
    from .api import create_app
    app = create_app(Path(a.workspace) if a.workspace else None)
    print(f"Tallytale {ENGINE_VERSION} on http://{a.host}:{a.port}  (Ctrl+C to stop)", flush=True)
    uvicorn.run(app, host=a.host, port=a.port, workers=1, log_level="warning")


def inspect_store(path: Path, query: str | None = None) -> dict:
    with relate.connect(str(path), read_only=True) as db:
        run = lambda s, p=None: db.execute(s, p or {}).fetchall()  # noqa: E731
        if query:
            return {"query": query, "rows": run(query)}
        case = run("MATCH (c:Case)-[:HAS_SCOPE]->(s:Scope) RETURN c.id AS id, c.title AS title, c.revision AS revision, "
                   "s.id AS scope, s.bins AS bins")
        return {
            "file": str(path),
            "case": case[0] if case else None,
            "node_counts": run("MATCH (n) RETURN labels(n)[0] AS label, count(n) AS n ORDER BY label"),
            "relationship_counts": run("MATCH ()-[r]->() RETURN type(r) AS type, count(r) AS n ORDER BY type"),
            "releases": run("MATCH (r:Release) RETURN r.rev AS rev, r.kind AS kind, r.note AS note ORDER BY rev"),
            "rows": run("MATCH (row:Row)-[:RECORDED_IN]->(r:Release) RETURN row.id AS id, row.left AS left, row.right AS right, "
                        "row.mode AS mode, row.display AS display, r.rev AS rev, row.label AS label ORDER BY row.seq"),
            "limit_edges": run("MATCH (u:Boundary)-[r:LIMIT]->(v:Boundary) RETURN r.id AS id, u.i AS u, v.i AS v, r.w AS w, "
                               "r.src AS src, r.rev AS rev ORDER BY r.seq"),
            "decisions": run("MATCH (d:Decision)-[:DECIDED]->(r:Release) RETURN d.request_id AS request_id, d.kind AS kind, r.rev AS rev ORDER BY rev"),
            "staged_or_private_edges_left": run("MATCH ()-[r:LIMIT]->() WHERE r.staged = true OR r.priv = true RETURN count(r) AS n")[0]["n"],
        }


def graph_content_digest(info: dict) -> str:
    keep = {k: info[k] for k in ("node_counts", "relationship_counts", "rows", "limit_edges", "decisions")}
    keep["releases"] = [{k: r[k] for k in ("rev", "kind")} for r in info["releases"]]
    return digest(keep)


def cmd_inspect(a):
    info = inspect_store(Path(a.path), a.query)
    print(json.dumps(info, indent=1, default=str))


def seed_demo(out: Path) -> dict:
    """Deterministic synthetic review store for judges (synthetic data only)."""
    import tempfile
    from .service import Workspace
    from . import templates as tpl
    out = Path(out)
    with tempfile.TemporaryDirectory(prefix="tallytale-seed-") as tmp:
        # Fixed key so the synthetic demo store is reproducible; real workspaces get a random key.
        ws = Workspace(Path(tmp), key=b"tallytale-synthetic-seed")
        doc, meta = tpl.survey_tutorial()
        meta["case_id"] = "review"
        c = ws.create_case(doc, meta)
        B = c["drafts"]["second_reviewer"]
        C = c["drafts"]["default"]
        steps = []
        pb = ws.preview("review", {"base_revision": 1, "draft": B})
        steps.append({"step": "preview B (exact 25)", "decision": pb["result"]["decision"]})
        ab = ws.approve("review", {"base_revision": 1, "digest": pb["fingerprint"], "engine_version": ENGINE_VERSION,
                                   "request_id": "seed-approve-B", "draft": B})
        steps.append({"step": "approve B", "revision": ab["recorded_revision"]})
        pc = ws.preview("review", {"base_revision": 2, "draft": C})
        steps.append({"step": "preview C exact (19)", "decision": pc["result"]["decision"],
                      "proposed": pc["result"]["targets"][0]["proposed"]["text"]})
        C10 = [{**C[0], "mode": "nearest10"}]
        p10 = ws.preview("review", {"base_revision": 2, "draft": C10})
        steps.append({"step": "preview C nearest10", "decision": p10["result"]["decision"],
                      "proposed": p10["result"]["targets"][0]["proposed"]["text"]})
        a10 = ws.approve("review", {"base_revision": 2, "digest": p10["fingerprint"], "engine_version": ENGINE_VERSION,
                                    "request_id": "seed-approve-C10", "draft": C10})
        steps.append({"step": "approve C nearest10", "revision": a10["recorded_revision"]})
        export = ws.export("review", a10["recorded_revision"])
        ws.close()
        out.parent.mkdir(parents=True, exist_ok=True)
        if out.exists():
            out.unlink()
        (Path(tmp) / "cases" / "review.rl").replace(out)
    info = inspect_store(out)
    manifest = {"store": out.name, "engine": ENGINE_VERSION, "relate_db": "1.6.0", "data": "Synthetic test (survey-3)",
                "steps": steps, "export_r3": export, "graph_content_sha256": graph_content_digest(info),
                "regenerate": "python tasks.py seed", "note": "Timestamps differ between runs; the graph content digest excludes them."}
    out.with_suffix(".seed.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def cmd_seed(a):
    print(json.dumps(seed_demo(Path(a.out)), indent=2))


def cmd_refresh(a):
    from .sources import refresh_sources
    r = refresh_sources()
    print(json.dumps({"folder": r["folder"], "drift": r["drift"]}, indent=2))
    print("Pinned snapshot left unchanged. Review the new folder before adopting a new vintage.")


def cmd_verify_sources(a):
    from .benchmark import cross_check_supplied
    from .sources import load_snapshot
    s = load_snapshot()
    out = {"hash_ok": s["hash_ok"], "cross_check": cross_check_supplied(s), "snapshot": s["manifest"]["snapshot_version"]}
    print(json.dumps(out, indent=2))
    ok = all(s["hash_ok"].values()) and all(v for k, v in out["cross_check"].items() if isinstance(v, bool))
    sys.exit(0 if ok else 1)


def cmd_bench(a):
    from .benchmark import run_all
    r = run_all()
    w = r["windows"]
    print(json.dumps({"cross_check": r["cross_check"], "census_pr_match": r["census_pr"]["match"], "pacific_match": r["pacific"]["match"],
                      "nasa_match": [r["nasa"]["match_target"], r["nasa"]["match_second_target"]],
                      "windows": f"{w['passed']}/{w['count']} in {w['total_ms']} ms"}, indent=2))


def main(argv=None):
    p = argparse.ArgumentParser(prog="tallytale")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve"); s.add_argument("--host", default="127.0.0.1"); s.add_argument("--port", type=int, default=8765)
    s.add_argument("--workspace"); s.set_defaults(fn=cmd_serve)
    s = sub.add_parser("inspect"); s.add_argument("path"); s.add_argument("--query"); s.set_defaults(fn=cmd_inspect)
    s = sub.add_parser("seed-demo"); s.add_argument("--out", default=str(ROOT / "demo" / "review.rl")); s.set_defaults(fn=cmd_seed)
    sub.add_parser("refresh-sources").set_defaults(fn=cmd_refresh)
    sub.add_parser("verify-sources").set_defaults(fn=cmd_verify_sources)
    sub.add_parser("bench").set_defaults(fn=cmd_bench)
    a = p.parse_args(argv)
    a.fn(a)


if __name__ == "__main__":
    main()
