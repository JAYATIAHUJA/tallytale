"""FastAPI application: same-origin JSON API under /v1 plus the built frontend."""
from __future__ import annotations

import json
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

import relate
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from . import ENGINE_VERSION
from . import benchmark as bm
from . import crosstab
from . import guard, guard_demo
from . import templates as tpl
from .graphstore import GraphError, Unavailable
from .service import Conflict, NotFound, Workspace
from .sources import NASA_ACK, SourceError, load_snapshot
from .validate import MAX_BYTES, ValidationFailure, parse_json_bytes

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "web" / "dist"
LANDING = ROOT / "landing" / "dist"


def _err(status: int, code: str, message: str, **extra) -> JSONResponse:
    return JSONResponse({"error": code, "message": message, **extra}, status_code=status)


def create_app(workspace_dir: Path | None = None, *, seed: bool = True, fault=None) -> FastAPI:
    wdir = Path(workspace_dir or os.environ.get("TALLYTALE_HOME") or ROOT / "workspace")
    ws = Workspace(wdir, fault=fault)
    @asynccontextmanager
    async def lifespan(_app):
        yield
        ws.close()

    app = FastAPI(title="Tallytale", version=ENGINE_VERSION, docs_url="/v1/docs", openapi_url="/v1/openapi.json", redoc_url=None,
                  lifespan=lifespan)
    app.state.ws = ws
    bench_lock = threading.Lock()
    cache_path = wdir / "bench" / "windows-last.json"

    if seed:
        ws.ensure_templates()

    hosted = os.environ.get("TALLYTALE_HOSTED") == "1"
    allowed_hosts = {"127.0.0.1", "localhost", "[::1]", "testserver"} | {
        h.strip().lower() for h in os.environ.get("TALLYTALE_ALLOWED_HOSTS", "").split(",") if h.strip()}

    def _hostname(value: str) -> str:
        v = value.strip().lower()
        if v.startswith("["):
            return v[: v.find("]") + 1]
        return v.rsplit(":", 1)[0] if ":" in v else v

    @app.middleware("http")
    async def headers(request: Request, call_next):
        # The service only answers to local host names, which blocks DNS-rebinding pages, and refuses
        # state-changing requests sent by pages from another origin (cross-site request forgery).
        host = request.headers.get("host", "")
        name = _hostname(host)
        # A hosted demo (TALLYTALE_HOSTED=1) is reached through its public *.vercel.app name; DNS
        # rebinding only matters for the local service, which keeps the strict list.
        if name not in allowed_hosts and not (hosted and name.endswith(".vercel.app")):
            return _err(403, "HOST_NOT_ALLOWED", "This service only answers on localhost.")
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            if origin is not None and origin.split("://", 1)[-1].lower() != host.lower():
                return _err(403, "CROSS_ORIGIN", "Requests from other web pages are refused.")
            if request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
                return _err(403, "CROSS_ORIGIN", "Requests from other web pages are refused.")
        resp = await call_next(request)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Content-Security-Policy"] = ("default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
                                                   "script-src 'self'; connect-src 'self'; frame-ancestors 'none'")
        if request.url.path.startswith("/v1/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.exception_handler(ValidationFailure)
    async def _vf(_, e: ValidationFailure):
        return _err(422, e.code, str(e), decision=e.code, errors=e.errors)

    @app.exception_handler(NotFound)
    async def _nf(_, e):
        return _err(404, "NOT_FOUND", str(e))

    @app.exception_handler(Conflict)
    async def _cf(_, e: Conflict):
        return _err(409, e.code, str(e), **e.detail)

    @app.exception_handler(Unavailable)
    async def _un(_, e):
        return _err(503, "UNAVAILABLE", str(e))

    @app.exception_handler(GraphError)
    async def _ge(_, e):
        return _err(500, "GRAPH_QUERY_FAILED", f"{e}. Nothing was recorded.")

    @app.exception_handler(SourceError)
    async def _se(_, e):
        return _err(500, "SOURCE_SNAPSHOT_INVALID", str(e))

    async def body(request: Request):
        if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
            raise ValidationFailure("UNSUPPORTED_MEDIA_TYPE", [{"path": "/", "message": "send the body as application/json"}])
        cl = request.headers.get("content-length")
        if cl and cl.isdigit() and int(cl) > MAX_BYTES:
            raise _TooLarge()
        raw = await request.body()
        if len(raw) > MAX_BYTES:
            raise _TooLarge()
        return parse_json_bytes(raw)

    class _TooLarge(Exception):
        pass

    @app.exception_handler(_TooLarge)
    async def _tl(_, e):
        return _err(413, "TOO_LARGE", f"request body exceeds {MAX_BYTES} bytes")

    def call(fn, *a):
        return run_in_threadpool(fn, *a)

    @app.post("/v1/tables/check")
    async def table_check(request: Request):
        doc = await body(request)
        return await call(crosstab.run_check, wdir, doc)

    @app.post("/v1/guard/ledgers", status_code=201)
    async def guard_create(request: Request):
        doc = await body(request)
        return await call(guard.create_ledger, wdir, doc)

    @app.get("/v1/guard/ledgers/{lid}")
    async def guard_get(lid: str):
        return await call(guard.get_ledger, wdir, lid)

    @app.get("/v1/guard/ledgers/{lid}/graph")
    async def guard_graph(lid: str):
        return await call(guard.graph, wdir, lid)

    @app.post("/v1/guard/ledgers/{lid}/check")
    async def guard_check(lid: str, request: Request):
        doc = await body(request)
        return await call(guard.check, wdir, lid, doc)

    @app.get("/v1/guard/demo")
    async def guard_demo_info():
        return guard_demo.info()

    @app.post("/v1/guard/demo/reset")
    async def guard_demo_reset():
        return await call(guard_demo.reset, wdir)

    @app.post("/v1/guard/demo/ask")
    async def guard_demo_ask(request: Request):
        doc = await body(request)
        return await call(guard_demo.ask, wdir, doc)

    @app.get("/v1/health")
    async def health():
        return {"ok": True, "hosted": hosted, "engine": ENGINE_VERSION, "relate": getattr(relate, "__version__", "1.6.0"), "workspace": wdir.name}

    @app.get("/v1/library")
    async def library():
        return await call(ws.library)

    @app.post("/v1/library/{name}/fresh", status_code=201)
    async def fresh(name: str):
        return await call(ws.fresh_from_template, name)

    @app.post("/v1/cases", status_code=201)
    async def create(request: Request):
        doc = await body(request)
        return await call(ws.create_case, doc, {"kind": "import", "data_label": "Private import"})

    @app.get("/v1/cases/{cid}")
    async def get_case(cid: str):
        return await call(ws.get_case, cid)

    for name in ("preview", "compare", "sandbox", "witness", "approve", "reproduce"):
        def make(op):
            async def handler(cid: str, request: Request):
                b = await body(request)
                return await call(getattr(ws, op), cid, b)
            handler.__name__ = f"post_{op}"
            return handler
        app.post(f"/v1/cases/{{cid}}/{name}")(make(name))

    @app.put("/v1/cases/{cid}/settings")
    async def settings(cid: str, request: Request):
        b = await body(request)
        return await call(ws.update_settings, cid, b)

    @app.get("/v1/cases/{cid}/history")
    async def history(cid: str):
        return await call(ws.history, cid)

    @app.get("/v1/cases/{cid}/proof/{rev}")
    async def proof(cid: str, rev: int):
        return await call(ws.proof, cid, rev)

    @app.get("/v1/cases/{cid}/graph")
    async def graph(cid: str, revision: int | None = None):
        return await call(ws.graph, cid, revision)

    @app.get("/v1/cases/{cid}/public-scope")
    async def public_scope(cid: str):
        return await call(ws.public_scope, cid)

    @app.get("/v1/cases/{cid}/export/{rev}")
    async def export(cid: str, rev: int):
        try:
            data = await call(ws.export, cid, rev)
        except (NotFound, ValidationFailure, Conflict):
            raise
        except Exception as e:  # noqa: BLE001
            return _err(500, "EXPORT_FAILED", f"export failed ({type(e).__name__}); the approval is unaffected, retry the download")
        return Response(json.dumps(data, separators=(",", ":")), media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="{cid}-r{rev}-public.json"'})

    @app.get("/v1/samples/{name}")
    async def sample(name: str):
        if name == "survey-3":
            doc = tpl.survey_fixture()
        else:
            try:
                doc, meta = tpl.build(name)
            except KeyError:
                raise NotFound(f"no sample {name!r}") from None
            if meta.get("drafts", {}).get("default"):
                doc = {**doc, "draft": meta["drafts"]["default"]}
        return Response(json.dumps(doc, indent=2), media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="tallytale-{name}.json"'})

    @app.get("/v1/sources")
    async def sources():
        snap = await call(load_snapshot)
        return {"manifest": snap["manifest"], "hash_ok": snap["hash_ok"], "cross_check": bm.cross_check_supplied(snap),
                "census": snap["census"], "nasa": snap["nasa"], "nasa_acknowledgment": NASA_ACK,
                "remote_verification": "Run `python tasks.py refresh` to re-download and compare; never automatic."}

    @app.get("/v1/benchmarks")
    async def benchmarks():
        cached = None
        if cache_path.exists():
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
        return {"available": ["census-pr", "pacific", "nasa", "windows"], "windows_cached": cached}

    @app.post("/v1/benchmarks/{name}/run")
    async def run_bench(name: str):
        fns = {"census-pr": bm.census_pr, "pacific": bm.pacific, "nasa": bm.nasa, "windows": bm.windows}
        if name not in fns:
            raise NotFound(f"no benchmark {name!r}")

        def go():
            with bench_lock:
                snap = load_snapshot()
                s = bm.Scratch(wdir / "bench")
                try:
                    out = fns[name](s, snap)
                finally:
                    s.close()
                    try:
                        s.path.unlink(missing_ok=True)
                    except OSError:
                        pass
                if name == "windows":
                    bm.save_cache(cache_path, out)
                return out
        return await call(go)

    if LANDING.exists():
        app.mount("/landing", StaticFiles(directory=LANDING, html=True), name="landing")
    if DIST.exists():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

        @app.get("/{path:path}")
        async def spa(path: str):
            if path.startswith("v1/"):
                return _err(404, "NOT_FOUND", "unknown API route")
            if hosted and path == "" and (LANDING / "index.html").exists():
                return FileResponse(LANDING / "index.html")
            f = (DIST / path).resolve()
            if path and f.is_file() and DIST.resolve() in f.parents:
                return FileResponse(f)
            return FileResponse(DIST / "index.html")
    else:
        @app.get("/")
        async def nobuild():
            return _err(503, "FRONTEND_NOT_BUILT", "Run `python tasks.py bootstrap` to build the web interface.")

    return app
