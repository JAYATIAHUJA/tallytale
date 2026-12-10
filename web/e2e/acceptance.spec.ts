import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect, SHOTS, noHorizontalOverflow, watchContext, type Guard } from "./fixtures";
import { startServer, waitHealthy, ROOT } from "./server.mjs";

// Tests run in file order on one worker against one service; later layout checks reuse cases created by the scenes.

const decision = (p: import("@playwright/test").Page) => p.locator(".decision .big-decision");
const resultBig = (p: import("@playwright/test").Page) => p.locator(".decision .result-big");

test("fresh profile: scene 1 infers Puerto Rico, reveals B57, and the original row is already exposed", async ({ page }) => {
  await page.goto("/#/drills");
  expect(await page.evaluate(() => sessionStorage.length + localStorage.length)).toBe(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hiding a small number doesn't hide it.");
  await expect(page.locator(".facts")).toContainText("331,449,281");
  await expect(page.locator(".facts")).toContainText("334,735,155");
  await page.getByRole("button", { name: "Run the proof" }).click();
  const result = page.locator(".challenge-result .result-big");
  await expect(result).toHaveText("3,285,874");
  await expect(page.locator(".challenge-result")).toContainText("no upper limit from these reports");
  await page.getByRole("button", { name: "Skip animation" }).click();
  await expect(page.locator(".proof-table tbody tr")).toHaveCount(3);
  await page.getByRole("button", { name: "Reveal the official row" }).click();
  await expect(page.locator(".match.ok")).toContainText("B57");
  await expect(page.locator(".match.ok")).toContainText("3,285,874");
  await expect(page.locator(".match.ok")).toContainText("Equal to the inferred value");
  await page.getByLabel("Include the original row in what the reader knows").check();
  await expect(page.locator(".controls")).toContainText("ALREADY_EXPOSED");
  await page.screenshot({ path: `${SHOTS}/scene1-challenge.png`, fullPage: true });
});

test("sources show pinned official snapshots, hashes and the NASA acknowledgment", async ({ page }) => {
  await page.goto("/#/sources");
  await expect(page.locator("main")).toContainText("Eclipse Predictions by Fred Espenak (NASA's GSFC)");
  await expect(page.locator("main")).toContainText("3,285,874");
  await expect(page.locator("body")).not.toContainText(/privacy[- ]safe/i);
});

test("scene 2: two tabs, B recorded in one, C goes stale in the other, recheck is exact, sandbox remove/restore B", async ({ page, context }) => {
  await page.goto("/#/drills?scene=2");
  await page.getByRole("button", { name: "Start scene 2" }).click();
  await expect(page).toHaveURL(/#\/case\/pacific-/);
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(decision(page)).toHaveText("Eligible under this demo rule");
  await expect(resultBig(page)).toHaveText("0–43,775,479");

  const [second] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Open a second reviewer tab" }).click()]);
  await second.waitForLoadState();
  await expect(second.locator("input[aria-label='Row 1 ID']")).toHaveValue("B");
  await second.getByRole("button", { name: "Run the proof" }).click();
  await expect(decision(second)).toHaveText("Eligible under this demo rule");
  await second.getByRole("button", { name: "Record as revision 2" }).click();
  await expect(second.locator(".decision")).toContainText("Recorded as revision 2");

  await page.bringToFront();
  await expect(page.locator(".stale-banner")).toContainText("This preview has expired", { timeout: 10_000 });
  await expect(page.locator(".stale-banner")).toContainText("B");
  await expect(page.getByRole("button", { name: /^Record as revision/ })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/scene2-stale.png`, fullPage: true });
  await page.getByRole("button", { name: "Recheck against revision 2" }).click();
  await expect(decision(page)).toHaveText("Hold: a reader can work out the exact value");
  await expect(resultBig(page)).toHaveText("4,237,256");
  await page.getByRole("tab", { name: "Proof" }).click();
  await page.getByRole("button", { name: "Skip animation" }).click();
  await expect(page.locator(".proof-table tbody tr")).toHaveCount(4);
  for (const src of ["A", "B", "C"]) await expect(page.locator(".proof-table")).toContainText(src);

  await page.getByRole("tab", { name: "Sandbox" }).click();
  const removeB = page.locator("fieldset", { hasText: "Temporarily remove" }).getByRole("checkbox").nth(1);
  await removeB.check();
  await page.getByRole("button", { name: "Run sandbox check" }).click();
  await expect(page.locator(".sandbox-result")).toContainText("Eligible under this demo rule");
  await expect(page.locator(".sandbox-result .target-list")).toContainText("0 – 43,775,479");
  await page.screenshot({ path: `${SHOTS}/scene2-sandbox.png`, fullPage: true });
  await page.getByRole("button", { name: "Reset sandbox" }).click();
  await expect(removeB).not.toBeChecked();
  await expect(page.locator(".sandbox-result")).toHaveCount(0);
  await expect(page.locator(".chips")).toContainText("revision 2");
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.locator(".panel")).toContainText("Revision 2");
  await second.close();
});

test("scene 3: nearest 5 and nearest 10 print 43,775,480 but leave 5 versus 10 values; witnesses recompute on the server", async ({ page }) => {
  await page.goto("/#/drills?scene=3");
  await page.getByRole("button", { name: "Start scene 3" }).click();
  await expect(page).toHaveURL(/tab=compare/);
  await page.getByRole("button", { name: "Compare permitted reporting rules" }).click();
  const n5 = page.locator(".ctable tr", { has: page.getByRole("rowheader", { name: /^nearest 5/ }) });
  const n10 = page.locator(".ctable tr", { has: page.getByRole("rowheader", { name: /^nearest 10/ }) });
  await expect(n5).toContainText("43,775,480");
  await expect(n10).toContainText("43,775,480");
  await expect(n5).toContainText("4,237,255 – 4,237,259");
  await expect(n5).toContainText("5 possible values");
  await expect(n5).toContainText("Hold: a reader can narrow it to too few values");
  await expect(n10).toContainText("4,237,252 – 4,237,261");
  await expect(n10).toContainText("10 possible values");
  await expect(n10).toContainText("Eligible under this demo rule");
  await page.screenshot({ path: `${SHOTS}/scene3-compare.png`, fullPage: true });
  await n10.getByRole("button", { name: "Use in draft" }).click();
  await expect(page.getByLabel("Row C publication mode")).toHaveValue("nearest10");
  await expect(decision(page)).toHaveText("Eligible under this demo rule");
  await expect(resultBig(page)).toHaveText("4,237,252–4,237,261");

  await page.getByRole("tab", { name: "Possible populations" }).click();
  await expect(page.locator(".wtable thead")).toContainText("Lowest: Oregon = 4,237,252");
  await expect(page.locator(".wtable thead")).toContainText("Highest: Oregon = 4,237,261");
  const witnessReq = page.waitForResponse((r) => r.url().endsWith("/witness") && r.status() === 200);
  await page.locator("#wv-Oregon").fill("4237257");
  const body = await (await witnessReq).json();
  expect(body.feasible).toBe(true);
  expect(body.verified).toBe(true);
  await expect(page.locator(".wtable thead")).toContainText("Your value: 4,237,257");
  await expect(page.locator(".wtable tbody")).toContainText("4,237,257");
  await page.screenshot({ path: `${SHOTS}/scene3-witnesses.png`, fullPage: true });
  await page.locator("#wv-Oregon").fill("4237262");
  await expect(page.locator(".witness-control .hold-text")).toBeVisible();
  // The slider drives the same server recomputation.
  const slider = page.getByLabel("Oregon value slider");
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(page.locator(".wtable thead")).toContainText("Your value: 4,237,252");
});

test("scene 4: NASA five-edge path, second target forced by B alone", async ({ page }) => {
  await page.goto("/#/drills?scene=4");
  await page.getByRole("button", { name: "Start scene 4" }).click();
  await expect(page).toHaveURL(/#\/case\/nasa-/);
  await expect(page.getByText("Eclipse Predictions by Fred Espenak (NASA's GSFC)").first()).toBeAttached();
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(decision(page)).toHaveText("Hold: a reader can work out the exact value");
  await expect(resultBig(page)).toHaveText("251");
  await page.getByRole("button", { name: "Skip animation" }).click();
  const rows = page.locator(".proof-table tbody tr:not(.total)");
  await expect(rows).toHaveCount(5);
  const srcs = await rows.locator("td:nth-child(2)").allInnerTexts();
  expect(srcs).toEqual(["R", "T", "F", "B", "C"]);
  await page.screenshot({ path: `${SHOTS}/scene4-nasa-proof.png`, fullPage: true });
  await page.getByRole("tab", { name: "Graph" }).click();
  await expect(page.locator(".gtable")).toContainText("LIMIT relationships");

  await page.getByRole("button", { name: "Remove row C" }).click();
  await expect(decision(page)).toHaveText("Eligible under this demo rule");
  await page.getByRole("tab", { name: "Sandbox" }).click();
  await page.getByLabel(/Also protect C1601 1700/).check();
  await page.getByRole("button", { name: "Run sandbox check" }).click();
  const list = page.locator(".sandbox-result .target-list");
  await expect(list.locator("li", { hasText: "C1601 1700" })).toContainText("exactly 248");
  await expect(list.locator("li", { hasText: "C1701 1800" })).not.toContainText("exactly");
  await expect(page.locator(".sandbox-result")).toContainText("Hold: a reader can work out the exact value");
  await page.screenshot({ path: `${SHOTS}/scene4-second-target.png`, fullPage: true });
});

test("48 sliding windows: run all, drill down, cached result is labelled", async ({ page }) => {
  await page.goto("/#/benchmarks");
  await page.getByRole("button", { name: /Run all 48|Rerun all 48/ }).click();
  await expect(page.locator(".bench-block").first()).toContainText("48/48 passed", { timeout: 60_000 });
  await expect(page.locator(".win.pass")).toHaveCount(48);
  await page.locator(".win").nth(4).click();
  await expect(page.locator(".win-detail")).toContainText("match");
  await page.screenshot({ path: `${SHOTS}/benchmarks-48.png`, fullPage: true });
  await page.reload();
  await expect(page.locator(".bench-block").first()).toContainText("Showing the cached result");
  await expect(page.locator(".bench-block").first()).toContainText("tallytale-engine/");
  await expect(page.locator(".bench-block").first()).toContainText("input digest");
});

function twoBinCase(total: number, first: number, mode = "exact") {
  return {
    version: 1, title: `Unseen two-bin case ${total}/${first}`,
    scope: { id: "two-bin", snapshot: "X01", universe: "all", measure: "count", unit: "items", bins: ["First", "Second"] },
    revision: 1, history_complete: true,
    policy: { id: "demo-v1", min_values: 6, allowed_modes: ["exact", "nearest5", "nearest10"] },
    targets: [{ id: "Second", left: 1, right: 2 }],
    history: [{ id: "TOTAL", scope: "two-bin", left: 0, right: 2, mode: "exact", display: total }],
    draft: [{ id: "FIRST", scope: "two-bin", left: 0, right: 1, mode, exact_value: first }],
  };
}

async function importJson(page: import("@playwright/test").Page, doc: unknown, name = "unseen.json") {
  await page.goto("/#/import");
  await page.locator("input[type=file]").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(typeof doc === "string" ? doc : JSON.stringify(doc)) });
}

test("import unseen JSON: total 11 with first 5 forces 6; rounding modes; a random case; invalid file shows field errors", async ({ page }) => {
  await importJson(page, twoBinCase(11, 5));
  await expect(page).toHaveURL(/#\/case\/two-bin-/);
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(decision(page)).toHaveText("Hold: a reader can work out the exact value");
  await expect(resultBig(page)).toHaveText("6");
  const mode = page.getByLabel("Row FIRST publication mode");
  await mode.selectOption("nearest5");
  await expect(resultBig(page)).toHaveText("4–8");
  await expect(decision(page)).toHaveText("Hold: a reader can narrow it to too few values");
  await mode.selectOption("nearest10");
  await expect(resultBig(page)).toHaveText("0–6");
  await expect(decision(page)).toHaveText("Eligible under this demo rule");
  await page.screenshot({ path: `${SHOTS}/import-two-bin.png`, fullPage: true });

  const total = 20 + Math.floor(Math.random() * 1_000_000);
  const first = Math.floor(Math.random() * (total + 1));
  test.info().annotations.push({ type: "random-case", description: `total=${total} first=${first}` });
  await importJson(page, twoBinCase(total, first), "random.json");
  await expect(page).toHaveURL(/#\/case\/two-bin-/);
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(resultBig(page)).toHaveText((total - first).toLocaleString("en-US"));

  await page.goto("/#/drills");
  await expect(page.getByLabel("Group 2 count", { exact: true })).toHaveValue("3");
  await page.getByRole("button", { name: "Check what a reader could work out" }).click();
  await expect(page).toHaveURL(/#\/case\/my-table-/);
  await expect(resultBig(page)).toHaveText("3");
  await expect(decision(page)).toHaveText("Hold: a reader can work out the exact value");
  await expect(page.locator(".decision .equation")).toContainText("82");
  await expect(page.locator(".decision .equation")).toContainText("= 3");
  await expect(page.locator(".decision .dots-revealed")).toBeVisible();

  await page.goto("/#/drills");
  await page.getByLabel("Hide group 3 count").check();
  await page.getByRole("button", { name: "Check what a reader could work out" }).click();
  await expect(page).toHaveURL(/#\/case\/my-table-/);
  await expect(decision(page)).toHaveText("Eligible under this demo rule");
  await expect(resultBig(page)).toHaveText("0–41");
  await expect(page.locator(".decision .dots-open")).toBeVisible();

  await importJson(page, { version: 1, scope: { id: "x" } }, "broken.json");
  await expect(page.locator(".errorbox")).toContainText("Input does not match the contract");
  await expect(page.locator(".errlist")).toContainText("/scope");
  await importJson(page, "{not json", "garbage.json");
  await expect(page.locator(".errorbox")).toBeVisible();
  await expect(page).toHaveURL(/#\/import/);
});

test("check your own table: one-row suggestion and a two-way table with loops and suggested extra cells", async ({ page }) => {
  await page.goto("/#/drills");
  await page.getByRole("button", { name: "Suggest what else to hide" }).click();
  await expect(page.locator(".tablecheck")).toContainText("Also hide Grade 5 (38)");
  await expect(page.getByLabel("Hide group 3 count")).toBeChecked();

  await page.getByRole("button", { name: "Two-way table (rows × columns)" }).click();
  await page.getByRole("button", { name: "Check this table", exact: true }).click();
  const big = page.locator(".tw-result .big-decision");
  await expect(big).toContainText("Hold:");
  await expect(page.locator(".tw-detail")).toContainText("Revealed exactly");
  await expect(page.locator(".tw-suggest")).toContainText("also hide 3 more cells");
  await page.getByRole("button", { name: "Apply suggestion and recheck" }).click();
  await expect(big).toHaveText("Eligible under this demo rule");
  await expect(page.locator(".tw-detail")).toContainText("loop of");
  await expect(page.locator(".tw-result")).toContainText("table-");
});
test("survey guard: Paris is shown, Paris minus newcomers is blocked with the subtraction that names Marie", async ({ page }) => {
  await page.goto("/#/drills");
  await page.getByRole("link", { name: "See the survey guard" }).click();
  await expect(page).toHaveURL(/#\/guard/);
  await page.getByRole("button", { name: "Reset the ledger" }).click();
  await page.getByLabel("Office").selectOption("Paris");
  await page.getByRole("button", { name: "Show results" }).click();
  const res = page.locator(".guard-result");
  await expect(res).toContainText("Average");
  await expect(res).toContainText("12 people");
  await page.getByLabel("Tenure").selectOption("1 year or more");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(res).toContainText("Blocked: this would reveal one person's answer");
  await expect(res).toContainText("Marie");
  await expect(res).toContainText('A plain "at least 5 people" check would have shown this');
  await expect(res).not.toContainText("Average");
  await expect(page.locator(".guard-log li")).toHaveCount(2);
  await page.getByRole("button", { name: "Try the Marie attack" }).click();
  await expect(res).toContainText("Marie");
  await expect(page.locator(".guard-log li")).toHaveCount(2);
});
test("keyboard only: skip link, run the proof, reveal, and switch inspector tabs with arrow keys", async ({ page }) => {
  await page.goto("/#/drills");
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveText("Skip to content");
  async function tabTo(name: string) {
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      // Read the focused element directly: a ":focus" locator waits forever while focus wraps through <body>.
      const focused = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.innerText?.trim() ?? "");
      if (focused === name) return;
    }
    throw new Error(`could not reach ${name} with Tab`);
  }
  await tabTo("Run the proof");
  await page.keyboard.press("Enter");
  await expect(page.locator(".challenge-result .result-big")).toHaveText("3,285,874");
  await tabTo("Reveal the official row");
  await page.keyboard.press("Enter");
  await expect(page.locator(".match.ok")).toBeVisible();

  const lib = await (await page.request.get("/v1/library")).json();
  const nasaId = lib.templates.find((t: { name: string }) => t.name === "nasa").live_case;
  await page.goto(`/#/case/${nasaId}`);
  await expect(page.getByRole("button", { name: "Run the proof" })).toBeVisible();
  await tabTo("Run the proof");
  await page.keyboard.press("Enter");
  await expect(decision(page)).toBeVisible();
  await page.getByRole("tab", { name: "Proof" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Compare rules" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Compare rules" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Proof" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "About this case" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("approve, download and parse the public export, then restart the service and find the release persisted", async ({ browser }) => {
  const port = 8800;
  const ws = resolve(ROOT, ".e2e", "ws-restart");
  let srv = startServer(port, ws, { fresh: true });
  const g: Guard = { errors: [], external: [] };
  const ctx = await browser.newContext({ acceptDownloads: true });
  watchContext(ctx, g);
  try {
    await waitHealthy(port);
    const page = await ctx.newPage();
    const base = `http://127.0.0.1:${port}`;
    await page.goto(`${base}/#/cases`);
    await page.locator("tr", { hasText: "Synthetic teaching case" }).getByRole("button", { name: "Open" }).click();
    await page.getByRole("button", { name: "Run the proof" }).click();
    await expect(decision(page)).toHaveText("Eligible under this demo rule");
    await page.getByRole("button", { name: "Record as revision 2" }).click();
    await expect(page.locator(".decision")).toContainText("Recorded as revision 2");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download public file" }).click()]);
    const text = readFileSync(await dl.path(), "utf8");
    const exp = JSON.parse(text);
    expect(text).not.toContain("exact_value");
    // The public file for a revision holds exactly the rows that release published, with allowlisted fields only.
    expect(exp).toEqual({ scope: "survey-3", rows: [{ left: 0, right: 2, mode: "exact", display: 19 }] });
    const url = page.url();
    const before = g.errors.length;
    srv.kill();
    await new Promise((r) => srv.once("exit", r));
    srv = startServer(port, ws);
    await waitHealthy(port);
    // Requests the open page makes while the service is deliberately stopped are expected to fail.
    g.errors.splice(before);
    await page.goto(url);
    await page.reload();
    await expect(page.locator(".chips")).toContainText("revision 2");
    await page.getByRole("tab", { name: "History" }).click();
    await expect(page.locator(".panel")).toContainText("Revision 2");
    const rep = await page.request.post(`${base}/v1/cases/${url.split("/case/")[1].split("?")[0]}/reproduce`, { data: { revision: 2, export: exp } });
    expect((await rep.json()).reproduced).toBe(true);
  } finally {
    await ctx.close();
    srv.kill();
  }
  expect(g.errors).toEqual([]);
  expect(g.external).toEqual([]);
});

const LAYOUTS = [
  { label: "390x844", width: 390, height: 844, dpr: 3 },
  { label: "768x1024", width: 768, height: 1024, dpr: 2 },
  { label: "1366x768", width: 1366, height: 768, dpr: 1 },
  { label: "1440x900", width: 1440, height: 900, dpr: 1 },
  // A 1366x768 window at 200% browser zoom lays out at 683x384 CSS pixels.
  { label: "1366x768-zoom200", width: 683, height: 384, dpr: 2 },
];

for (const L of LAYOUTS) {
  test(`layout ${L.label}: no horizontal overflow on main pages`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: L.width, height: L.height }, deviceScaleFactor: L.dpr });
    const g: Guard = { errors: [], external: [] };
    watchContext(ctx, g);
    const page = await ctx.newPage();
    const lib = await (await page.request.get("/v1/library")).json();
    const pac = lib.cases.filter((c: { template: string; revision: number }) => c.template === "pacific" && c.revision >= 2).pop();
    const pages: [string, string, (() => Promise<void>)?][] = [
      ["guard", "/#/", async () => {
        await page.getByRole("button", { name: "Try the Marie attack" }).click();
        await expect(page.locator(".guard-result")).toContainText("Marie");
      }],
      ["challenge", "/#/drills", async () => {
        await page.getByRole("button", { name: "Run the proof" }).click();
        await expect(page.locator(".challenge-result .result-big")).toHaveText("3,285,874");
        await page.getByRole("button", { name: "Skip animation" }).click();
      }],
      ["workspace", `/#/case/${pac.id}`, async () => {
        await page.getByRole("button", { name: /Run the proof|Recheck/ }).first().click();
        await expect(decision(page)).toBeVisible();
        await page.getByRole("button", { name: "Skip animation" }).click();
      }],
      ["cases", "/#/cases"],
      ["import", "/#/import"],
      ["benchmarks", "/#/benchmarks"],
      ["sources", "/#/sources"],
    ];
    const problems: string[] = [];
    for (const [name, url, act] of pages) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      if (act) await act();
      const o = await noHorizontalOverflow(page);
      if (o.scrollWidth > o.clientWidth + 1 || o.offenders.length) problems.push(`${name}: scrollWidth ${o.scrollWidth} > ${o.clientWidth}; ${o.offenders.join(", ")}`);
      await page.screenshot({ path: `${SHOTS}/${L.label}-${name}.png`, fullPage: true });
    }
    await ctx.close();
    expect(problems).toEqual([]);
    expect(g.errors).toEqual([]);
    expect(g.external).toEqual([]);
  });
}

test("no request ever leaves the machine even when the internet is blocked", async ({ page }) => {
  const external: string[] = [];
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "127.0.0.1") return route.continue();
    external.push(u.href);
    return route.abort("internetdisconnected");
  });
  await page.goto("/#/drills");
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(page.locator(".challenge-result .result-big")).toHaveText("3,285,874");
  for (const r of ["/#/", "/#/sources", "/#/benchmarks", "/#/cases", "/#/import"]) { await page.goto(r); await page.waitForLoadState("networkidle"); }
  // Fonts are bundled with the UI; any attempt to fetch one from elsewhere would land in `external`.
  const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].map((f) => `${f.family}:${f.status}`); });
  expect(fonts.filter((f) => f.endsWith(":error"))).toEqual([]);
  expect(external).toEqual([]);
});
