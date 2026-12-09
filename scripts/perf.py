"""Preview latency on the brief's performance fixture: 64 bins, 256 recorded rows, 16 protected targets.

Starts the real service (FastAPI + embedded Relate) in a fresh process with an empty workspace, imports the
fixture over HTTP, then times 100 preview requests end to end (HTTP round trip, graph read, solve, verify).
The first request is reported separately as the cold call. Results go to docs/perf-results.json.

Usage: python scripts/perf.py [--n 100] [--out docs/perf-results.json]
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import random
import socket
import statistics
import subprocess
import sys
import tempfile
import time
from importlib.metadata import version
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
SEED = 20261209
MODES = ["exact", "nearest5", "nearest10"]


def rounded(x: int, mode: str) -> int:
    if mode == "exact":
        return x
    k = 5 if mode == "nearest5" else 10
    return (x + k // 2) // k * k


def fixture(rng: random.Random):
    nb = 64
    truth = [rng.randint(100, 5000) for _ in range(nb)]
    bins = [f"Zone_{i:02d}" for i in range(nb)]
    rows = []
    for i in range(256):
        l = rng.randrange(nb)
        r = min(nb, l + rng.choice([4, 6, 8, 16, 32, 64]))
        s = sum(truth[l:r])
        # Rounded and "fewer than" rows keep most targets genuinely uncertain, so every preview solves to a range.
        mode = rng.choice(["nearest10", "nearest10", "below"])
        disp = s + rng.randint(1, 50) if mode == "below" else rounded(s, mode)
        rows.append({"id": f"H{i:03d}", "scope": "perf-64", "left": l, "right": r, "mode": mode, "display": disp})
    targets = [{"id": f"T{k:02d}", "left": 4 * k + 1, "right": 4 * k + 2} for k in range(16)]
    doc = {
        "version": 1, "title": "Performance fixture (synthetic)",
        "scope": {"id": "perf-64", "snapshot": "P01", "universe": "all", "measure": "count", "unit": "items", "bins": bins},
        "revision": 1, "history_complete": True,
        "policy": {"id": "demo-v1", "min_values": 6, "allowed_modes": MODES},
        "targets": targets, "history": rows,
    }
    return doc, truth


def drafts(rng: random.Random, truth, n):
    nb = len(truth)
    out = []
    for j in range(n):
        d = []
        for k in range(rng.randint(1, 3)):
            l = rng.randrange(nb)
            r = rng.randint(l + 1, min(nb, l + 12))
            d.append({"id": f"D{j}_{k}", "scope": "perf-64", "left": l, "right": r, "mode": rng.choice(MODES), "exact_value": sum(truth[l:r])})
        out.append(d)
    return out


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def pct(xs, p):
    xs = sorted(xs)
    k = (len(xs) - 1) * p / 100
    f = int(k)
    return xs[f] if f + 1 >= len(xs) else xs[f] + (xs[f + 1] - xs[f]) * (k - f)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=100)
    ap.add_argument("--out", default=str(ROOT / "docs" / "perf-results.json"))
    a = ap.parse_args(argv)
    rng = random.Random(SEED)
    doc, truth = fixture(rng)
    ds = drafts(rng, truth, a.n)
    port = free_port()
    with tempfile.TemporaryDirectory(prefix="tallytale-perf-") as tmp:
        t_start = time.perf_counter()
        proc = subprocess.Popen([sys.executable, "-m", "tallytale", "serve", "--port", str(port), "--workspace", tmp], cwd=ROOT,
                                stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
        try:
            base = f"http://127.0.0.1:{port}"
            with httpx.Client(base_url=base, timeout=60) as c:
                for _ in range(400):
                    try:
                        if c.get("/v1/health").status_code == 200:
                            break
                    except httpx.HTTPError:
                        time.sleep(0.1)
                else:
                    raise SystemExit("service did not start")
                startup_s = time.perf_counter() - t_start
                t0 = time.perf_counter()
                r = c.post("/v1/cases", content=json.dumps(doc), headers={"Content-Type": "application/json"})
                r.raise_for_status()
                import_ms = (time.perf_counter() - t0) * 1000
                case = r.json()
                times, read_ms, solve_ms, decisions = [], [], [], {}
                for d in ds:
                    t0 = time.perf_counter()
                    p = c.post(f"/v1/cases/{case['id']}/preview", json={"base_revision": case["revision"], "draft": d})
                    dt = (time.perf_counter() - t0) * 1000
                    p.raise_for_status()
                    body = p.json()
                    times.append(dt)
                    g = body["result"].get("graph") or {}
                    read_ms.append(g.get("read_ms", 0))
                    solve_ms.append(g.get("solve_ms", 0))
                    decisions[body["result"]["decision"]] = decisions.get(body["result"]["decision"], 0) + 1
                edges = body["result"]["graph"]["edge_rows_read"]
        finally:
            proc.terminate()
            proc.wait(timeout=20)
    warm = times[1:]
    res = {
        "fixture": {"bins": 64, "recorded_rows": 256, "recorded_modes": "nearest10 or fewer-than, spans of 4-64 bins", "targets": 16, "previews": a.n, "seed": SEED, "limit_edges_read_per_preview": edges,
                    "draft_rows_per_preview": "1-3", "data": "Synthetic test"},
        "measured": "HTTP round trip per POST /v1/cases/{id}/preview from a fresh service process (graph read in Relate + solve + independent verify + receipt)",
        "all_ms": {"median": round(statistics.median(times), 1), "p95": round(pct(times, 95), 1), "max": round(max(times), 1), "min": round(min(times), 1)},
        "cold_first_ms": round(times[0], 1),
        "warm_ms": {"median": round(statistics.median(warm), 1), "p95": round(pct(warm, 95), 1), "max": round(max(warm), 1)},
        "server_reported_median_ms": {"graph_read": round(statistics.median(read_ms), 1), "solve": round(statistics.median(solve_ms), 1)},
        "service_startup_s": round(startup_s, 2), "fixture_import_ms": round(import_ms, 1), "decisions": decisions,
        "targets": {"median_ms_lt": 250, "p95_ms_lt": 1000},
        "environment": {"os": platform.platform(), "machine": platform.machine(), "processor": platform.processor(), "cpu_count": os.cpu_count(),
                        "python": platform.python_version(), "relate_db": version("relate-db"), "fastapi": version("fastapi"),
                        "uvicorn": version("uvicorn"), "httpx": version("httpx")},
        "run_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    res["pass"] = res["all_ms"]["median"] < 250 and res["all_ms"]["p95"] < 1000
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(res, indent=2))
    return 0 if res["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
