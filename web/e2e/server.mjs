// Starts the real Tallytale service (FastAPI + embedded Relate) for browser tests.
import { spawn } from "node:child_process";
import { existsSync, rmSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const E2E_PORT = Number(process.env.TALLYTALE_E2E_PORT || 8799);
const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, "..", "..");

export function pythonPath() {
  if (process.env.TALLYTALE_PYTHON) return process.env.TALLYTALE_PYTHON;
  const win = resolve(ROOT, ".venv", "Scripts", "python.exe");
  return existsSync(win) ? win : resolve(ROOT, ".venv", "bin", "python");
}

export function serverCommand(port, workspace, fresh) {
  return `node "${resolve(here, "server.mjs")}" ${port} "${resolve(here, "..", workspace)}"${fresh ? " --fresh" : ""}`;
}

export function startServer(port, workspace, { fresh = false } = {}) {
  const ws = resolve(workspace);
  if (fresh && existsSync(ws)) rmSync(ws, { recursive: true, force: true });
  mkdirSync(ws, { recursive: true });
  return spawn(pythonPath(), ["-m", "tallytale", "serve", "--port", String(port), "--workspace", ws], { cwd: ROOT, stdio: "inherit" });
}

export async function waitHealthy(port, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(`http://127.0.0.1:${port}/v1/health`); if (r.ok) return await r.json(); } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`service on port ${port} did not become healthy`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [port, ws, flag] = process.argv.slice(2);
  const child = startServer(Number(port), ws, { fresh: flag === "--fresh" });
  const stop = () => { child.kill(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  child.on("exit", (code) => process.exit(code ?? 0));
}
