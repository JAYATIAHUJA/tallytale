import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";

export interface Guard { errors: string[]; external: string[] }

// 4xx responses are expected in negative tests (invalid import, stale approval); the browser logs them as console errors.
const EXPECTED_HTTP = /Failed to load resource: the server responded with a status of 4\d\d/;

export function watchContext(ctx: BrowserContext, g: Guard) {
  const watch = (p: Page) => {
    p.on("console", (m) => { if (m.type() === "error" && !EXPECTED_HTTP.test(m.text())) g.errors.push(`${p.url()}: ${m.text()}`); });
    p.on("pageerror", (e) => g.errors.push(`${p.url()}: ${String(e)}`));
  };
  ctx.pages().forEach(watch);
  ctx.on("page", watch);
  ctx.on("request", (r) => {
    const u = new URL(r.url());
    if (u.protocol === "data:" || u.protocol === "blob:") return;
    if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") g.external.push(r.url());
  });
}

export const test = base.extend<{ guard: Guard }>({
  guard: [async ({ context }, use) => {
    const g: Guard = { errors: [], external: [] };
    watchContext(context, g);
    await use(g);
    expect(g.errors, "browser console errors").toEqual([]);
    expect(g.external, "requests to non-local hosts").toEqual([]);
  }, { auto: true }],
});
export { expect };

export const SHOTS = "../docs/screenshots";

export async function noHorizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const d = document.documentElement;
    const over = [...document.querySelectorAll("body *")].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= d.clientWidth + 1) return false;
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (["auto", "scroll", "hidden"].includes(s.overflowX) && p !== document.body && p !== d) return false;
      }
      return true;
    }).slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${(el as HTMLElement).className}`);
    return { scrollWidth: d.scrollWidth, clientWidth: d.clientWidth, offenders: over };
  });
}
