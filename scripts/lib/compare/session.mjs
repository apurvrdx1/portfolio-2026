import { prngInitScript } from './prng.mjs';
import { ioSyncInitScript } from './iosync.mjs';
import { isForbidden, pickIconCount, canvasHasContent } from './pagechecks.mjs';

export const START = new Date('2026-01-01T00:00:00Z');

// One browser side (A or B): context + page with frozen clock and seeded PRNG.
export async function openSide(browser, { width, height, video, injectCss, videoDir, dpr = 1 }) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: dpr,
    ...(video ? { recordVideo: { dir: videoDir, size: { width, height } } } : {}),
  });
  await context.addInitScript(prngInitScript(1));
  await context.addInitScript(ioSyncInitScript());
  if (injectCss) {
    await context.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'document') return route.continue();
      const res = await route.fetch();
      const type = res.headers()['content-type'] || '';
      if (!type.includes('html')) return route.fulfill({ response: res });
      const body = (await res.text()).replace(/<head[^>]*>/i, (m) => `${m}<style>svg{display:none !important}</style>`);
      return route.fulfill({ response: res, body });
    });
  }
  const page = await context.newPage();
  const side = { context, page, pageErrors: 0, forbidden: [], failedResources: [], scrollHeight: null };
  page.on('pageerror', () => { side.pageErrors++; });
  page.on('request', (r) => { if (isForbidden(r.url())) side.forbidden.push(r.url()); });
  // Raw failed sub-resources; report.mjs drops the benign ones (see isBenignFailure).
  const record = (f) => side.failedResources.push(f);
  page.on('response', (r) => {
    if (r.status() >= 400) record({ kind: 'http', status: r.status(), url: r.url(), resourceType: r.request().resourceType() });
  });
  page.on('requestfailed', (r) => record({ kind: 'requestfailed', url: r.url(), resourceType: r.resourceType(), error: r.failure()?.errorText ?? '' }));
  // Frozen clock: installed before navigation and paused, so only our runFor() moves time.
  await page.clock.install({ time: START });
  // Framer calls setInterval(fn, undefined). Browsers clamp that to >= 1ms; Playwright's fake clock
  // treats it as 0ms, so runFor() never advances past it and hangs. Must run AFTER clock.install.
  await page.addInitScript(() => {
    const si = window.setInterval;
    window.setInterval = function (fn, d, ...r) { return si.call(this, fn, Math.max(1, Number(d) || 0), ...r); };
  });
  await page.clock.pauseAt(new Date(START.getTime() + 1000));
  return side;
}

// Real-time async work (fetches, image decodes) must settle BEFORE we step the fake clock, or
// it lands at a different fake-clock instant on each side.
export async function settle(page) {
  // IO entries are held back by iosync.mjs, and lazy content needs them to start loading, so
  // keep delivering them (with a frame forced so entries exist) until the network goes idle.
  for (let i = 0; i < 15; i++) {
    await page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 }, type: 'jpeg', quality: 1 });
    await page.evaluate(() => window.__flushIO());
    const idle = await page.waitForLoadState('networkidle', { timeout: 2000 }).then(() => true, () => false);
    if (idle) break;
  }
  await page.evaluate(() => Promise.all([
    document.fonts.ready,
    ...[...document.images].filter((i) => i.complete && i.currentSrc).map((i) => i.decode().catch(() => null)),
  ]).then(() => true));
}

export async function load(side, url) {
  await side.page.goto(url, { waitUntil: 'load' });
  await settle(side.page);
  // Recorded after settle, before any scrolling: the timeline scrolls to min(A, B) and must not hide a height gap.
  side.scrollHeight = await side.page.evaluate(() => document.documentElement.scrollHeight);
}

export async function hydration(side) {
  // The page only gathers raw numbers; the decisions live in pagechecks.mjs (unit-tested).
  const raw = await side.page.evaluate(() => {
    const visible = (e) => e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none';
    const scoped = [...document.querySelectorAll('[data-framer-component-type*="Icon" i] svg')].filter(visible).length;
    const all = [...document.querySelectorAll('svg')].filter(visible).length;
    const canvases = [...document.querySelectorAll('canvas')].map((c) => {
      try {
        const blank = document.createElement('canvas');
        blank.width = c.width; blank.height = c.height;
        return { len: c.toDataURL().length, blankLen: blank.toDataURL().length, tainted: false };
      } catch { return { len: 0, blankLen: 0, tainted: true }; }
    });
    return { scoped, all, canvases };
  });
  return {
    icons: pickIconCount(raw),
    canvases: raw.canvases.filter(canvasHasContent).length,
    pageErrors: side.pageErrors,
    forbidden: side.forbidden.slice(),
    scrollHeight: side.scrollHeight,
    failedResources: side.failedResources.slice(),
  };
}
