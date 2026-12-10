// Silent screen capture of the demo flow (docs/DEMO_SCRIPT.md). Not part of the acceptance suite.
// Run: set DEMO_VIDEO=1, then npx playwright test e2e/demo-video.spec.ts  (output: ../test-results/demo-video/*.webm)
import { test, expect } from "@playwright/test";

test.skip(!process.env.DEMO_VIDEO, "set DEMO_VIDEO=1 to record the demo capture");
test.setTimeout(240_000);

test("demo capture", async ({ browser }) => {
  const size = { width: 1366, height: 768 };
  const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: "../test-results/demo-video", size } });
  const page = await ctx.newPage();
  const pause = (ms: number) => page.waitForTimeout(ms);
  const decision = page.locator(".decision .big-decision");
  const result = page.locator(".decision .result-big");
  const t0 = Date.now();

  // 0:00 headline
  await page.goto("/#/drills");
  await page.getByRole("button", { name: /Reset demo/ }).click();
  await expect(page.getByRole("button", { name: /Reset demo/ })).toBeEnabled({ timeout: 30_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await pause(4000);

  // 0:08 your own table: the hidden Grade 4 count
  await page.locator("#check").scrollIntoViewIfNeeded();
  await pause(2500);
  await page.getByRole("button", { name: "Check what a reader could work out" }).click();
  await expect(page).toHaveURL(/#\/case\/my-table-/);
  await expect(result).toHaveText("3");
  await expect(decision).toHaveText("Hold: a reader can work out the exact value");
  await pause(5000);

  // 0:34 Census known-answer drill
  await page.goto("/#/drills");
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(page.locator(".challenge-result .result-big")).toHaveText("3,285,874");
  await page.locator(".challenge-result").scrollIntoViewIfNeeded();
  await pause(4500);
  await page.getByRole("button", { name: "Reveal the official row" }).click();
  await expect(page.locator(".match.ok")).toBeVisible();
  await pause(3000);

  // 0:46 two reviewers, one ledger
  await page.goto("/#/drills?scene=2");
  await page.getByRole("button", { name: "Start scene 2" }).click();
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(decision).toHaveText("Eligible under this demo rule");
  await pause(3000);
  const [second] = await Promise.all([ctx.waitForEvent("page"), page.getByRole("button", { name: "Open a second reviewer tab" }).click()]);
  await second.getByRole("button", { name: "Run the proof" }).click();
  await second.getByRole("button", { name: "Record as revision 2" }).click();
  await expect(second.locator(".decision")).toContainText("Recorded as revision 2");
  await second.close();
  await page.bringToFront();
  await expect(page.locator(".stale-banner")).toBeVisible({ timeout: 10_000 });
  await pause(3000);
  await page.getByRole("button", { name: "Recheck against revision 2" }).click();
  await expect(result).toHaveText("4,237,256");
  await pause(3000);

  // 1:08 sandbox: remove B inside a rolled-back transaction
  await page.getByRole("tab", { name: "Sandbox" }).click();
  await page.locator("fieldset", { hasText: "Temporarily remove" }).getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "Run sandbox check" }).click();
  await page.locator(".sandbox-result").scrollIntoViewIfNeeded();
  await pause(3500);
  await page.getByRole("button", { name: "Reset sandbox" }).click();

  // 1:15 same printed answer, different information
  await page.goto("/#/drills?scene=3");
  await page.getByRole("button", { name: "Start scene 3" }).click();
  await page.getByRole("button", { name: "Compare permitted reporting rules" }).click();
  await page.locator(".compare").scrollIntoViewIfNeeded();
  await pause(6000);
  await page.locator(".ctable tr", { has: page.getByRole("rowheader", { name: /^nearest 10/ }) }).getByRole("button", { name: "Use in draft" }).click();
  await expect(decision).toHaveText("Eligible under this demo rule");

  // 1:27 possible populations
  await page.getByRole("tab", { name: "Possible populations" }).click();
  await page.locator(".witnesses").scrollIntoViewIfNeeded();
  const slider = page.getByLabel("Oregon value slider");
  await slider.focus();
  for (let i = 0; i < 5; i++) { await page.keyboard.press("ArrowRight"); await pause(600); }
  await pause(2000);

  // 1:35 the LIMIT edges in the Relate graph
  await page.getByRole("tab", { name: "Graph" }).click();
  await page.locator(".inspector").scrollIntoViewIfNeeded();
  await pause(5000);

  // 1:45 NASA eclipses
  await page.goto("/#/drills?scene=4");
  await page.getByRole("button", { name: "Start scene 4" }).click();
  await page.getByRole("button", { name: "Run the proof" }).click();
  await expect(result).toHaveText("251");
  await page.locator(".inspector").scrollIntoViewIfNeeded();
  await pause(6000);

  const seconds = (Date.now() - t0) / 1000;
  test.info().annotations.push({ type: "capture-seconds", description: seconds.toFixed(1) });
  console.log(`capture length ~${seconds.toFixed(1)} s`);
  await ctx.close();
  expect(seconds).toBeLessThan(120);
});
