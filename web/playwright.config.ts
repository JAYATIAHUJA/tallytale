import { defineConfig } from "@playwright/test";
import { E2E_PORT, serverCommand } from "./e2e/server.mjs";

// Every browser resolves only loopback addresses, so any attempt to reach the internet fails loudly.
const OFFLINE_ARGS = ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"];

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: "../test-results/e2e.json" }]],
  outputDir: "../test-results/e2e-artifacts",
  use: {
    baseURL: `http://127.0.0.1:${E2E_PORT}`,
    launchOptions: { args: OFFLINE_ARGS },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: serverCommand(E2E_PORT, "../.e2e/ws", true),
    url: `http://127.0.0.1:${E2E_PORT}/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "pipe",
  },
});
