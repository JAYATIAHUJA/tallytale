#!/usr/bin/env python3
"""Tallytale developer tasks. Standard library only, so it runs before the virtual environment exists.

  python tasks.py bootstrap   create .venv from requirements.lock, npm ci, install Playwright Chromium, build the UI
  python tasks.py start       build the UI if needed and serve http://127.0.0.1:8765 (local only)
  python tasks.py verify      every check: pytest, source hashes, benchmarks, typecheck+build, browser suite, performance
  python tasks.py inspect [file.rl]  read-only view of a Relate case file (default demo/review.rl)
  python tasks.py seed        regenerate demo/review.rl and demo/review.seed.json (synthetic data)
  python tasks.py refresh     OPT-IN: download current Census/NASA sources into a new folder and report drift
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
LANDING = ROOT / "landing"
VENV = ROOT / ".venv"
WIN = os.name == "nt"
PY = VENV / ("Scripts/python.exe" if WIN else "bin/python")
NPM = "npm.cmd" if WIN else "npm"
NPX = "npx.cmd" if WIN else "npx"


def run(cmd, cwd=ROOT, check=True, env=None):
    print(f"\n$ {' '.join(str(c) for c in cmd)}", flush=True)
    r = subprocess.run([str(c) for c in cmd], cwd=cwd, env={**os.environ, **(env or {})})
    if check and r.returncode != 0:
        sys.exit(f"command failed with exit code {r.returncode}")
    return r.returncode


def need_venv():
    if not PY.exists():
        sys.exit("No .venv found. Run: python tasks.py bootstrap")


def bootstrap(args):
    if sys.version_info[:2] != (3, 12):
        print(f"warning: tested with Python 3.12; this interpreter is {sys.version.split()[0]}")
    if not PY.exists():
        if shutil.which("uv"):
            run(["uv", "venv", "--python", "3.12", str(VENV)])
        else:
            run([sys.executable, "-m", "venv", str(VENV)])
    if shutil.which("uv"):
        run(["uv", "pip", "install", "--python", PY, "--require-hashes", "-r", "requirements.lock"])
    else:
        run([PY, "-m", "pip", "install", "--require-hashes", "-r", "requirements.lock"])
    run([NPM, "ci", "--no-audit", "--no-fund"], cwd=WEB)
    run([NPM, "ci", "--no-audit", "--no-fund"], cwd=LANDING)
    if "--no-browser" not in args:
        run([NPX, "playwright", "install", "chromium"], cwd=WEB)
    build_ui(force=True)
    print("\nBootstrap complete. Next: python tasks.py start")


def ui_stale(folder: Path = WEB) -> bool:
    dist = folder / "dist" / "index.html"
    if not dist.exists():
        return True
    built = dist.stat().st_mtime
    sources = [p for p in (folder / "src").rglob("*") if p.is_file()] + [folder / "index.html", folder / "package-lock.json"]
    return any(p.stat().st_mtime > built for p in sources)


def build_ui(force=False):
    if force or ui_stale(WEB):
        run([NPM, "run", "build"], cwd=WEB)
    if force or ui_stale(LANDING):
        if not (LANDING / "node_modules").exists():
            run([NPM, "ci", "--no-audit", "--no-fund"], cwd=LANDING)
        run([NPM, "run", "build"], cwd=LANDING)


def start(args):
    need_venv()
    build_ui()
    port = args[0] if args else "8765"
    print(f"\nOpen http://127.0.0.1:{port}/  (bound to 127.0.0.1 only; Ctrl+C to stop)")
    try:
        run([PY, "-m", "tallytale", "serve", "--port", port])
    except KeyboardInterrupt:
        pass


def verify(args):
    need_venv()
    quick = "--quick" in args
    steps = [
        ("python tests (unit, oracle, Relate persistence, API)", [PY, "-m", "pytest", "-q"], ROOT),
        ("pinned source hashes and supplied-extract cross-check", [PY, "-m", "tallytale", "verify-sources"], ROOT),
        ("public-data benchmarks (Census PR, Pacific, NASA, 48 windows)", [PY, "-m", "tallytale", "bench"], ROOT),
        ("UI typecheck and production build", [NPM, "run", "build"], WEB),
    ]
    if not quick:
        steps += [
            ("browser acceptance suite (Playwright, offline)", [NPX, "playwright", "test"], WEB),
            ("performance: 100 previews, 64 bins, 256 rows, 16 targets", [PY, "scripts/perf.py"], ROOT),
        ]
    results = []
    for name, cmd, cwd in steps:
        print(f"\n=== {name} ===", flush=True)
        t = time.perf_counter()
        code = run(cmd, cwd=cwd, check=False)
        results.append({"step": name, "exit_code": code, "seconds": round(time.perf_counter() - t, 1)})
    out = ROOT / "test-results" / "verify-summary.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"run_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "results": results}, indent=2) + "\n")
    print("\n=== summary ===")
    for r in results:
        print(f"{'PASS' if r['exit_code'] == 0 else 'FAIL'}  {r['seconds']:>6}s  {r['step']}")
    print(f"written to {out.relative_to(ROOT)}")
    sys.exit(0 if all(r["exit_code"] == 0 for r in results) else 1)


def inspect(args):
    need_venv()
    path = args[0] if args else str(ROOT / "demo" / "review.rl")
    run([PY, "-m", "tallytale", "inspect", path, *args[1:]])


def seed(args):
    need_venv()
    run([PY, "-m", "tallytale", "seed-demo"])


def refresh(args):
    need_venv()
    print("This contacts www2.census.gov and eclipse.gsfc.nasa.gov, writes a NEW dated folder under data/official/refresh/,\n"
          "and reports drift against the pinned snapshot. The pinned snapshot used by the app is not changed.")
    if "--yes" not in args:
        if input("Continue? [y/N] ").strip().lower() != "y":
            sys.exit("cancelled")
    run([PY, "-m", "tallytale", "refresh-sources"])


COMMANDS = {"bootstrap": bootstrap, "start": start, "verify": verify, "inspect": inspect, "seed": seed, "refresh": refresh}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in COMMANDS:
        print(__doc__)
        sys.exit(2)
    COMMANDS[sys.argv[1]](sys.argv[2:])
