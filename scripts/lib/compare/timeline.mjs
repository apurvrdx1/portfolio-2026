// Drives both sides in lockstep. `both(fn)` runs fn(page) on A and B; `shot(label)` diffs.
import { microStepAfterNav, NAV_SETTLE_MS } from './navsync.mjs';

const STEP = 50;

export async function runTimeline({ both, settle, flush, shot, step, width, height, desktop }) {
  const stepFor = async (total, every) => {
    for (let t = STEP; t <= total; t += STEP) {
      await step(STEP);
      if (t % every === 0) await shot();
    }
  };
  // 2. entrance animations
  await stepFor(3000, 100);
  // User actions are delivered in real time; flush lets the page's handlers/React scheduler run
  // before the next clock step so the resulting animation starts at the same fake instant.
  const act = async (fn) => { const r = await both(fn); await flush(); return r; };
  const reseed = () => act((p) => p.evaluate(() => window.__seedRandom(1)));
  // 3. scroll viewport by viewport
  const total = await both((p) => p.evaluate(() => document.documentElement.scrollHeight));
  const scrollH = Math.min(total[0], total[1]);
  for (let y = height; y < scrollH + height; y += height) {
    await act((p) => p.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), Math.min(y, scrollH - height)));
    await stepFor(1500, 250);
  }
  await act((p) => p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })));
  await stepFor(500, 500);
  // 4. hover
  const boxes = await both((p) => p.evaluate(({ w, h }) =>
    [...document.querySelectorAll('a, button, [data-framer-name*="Card" i]')].flatMap((e) => {
      const r = e.getBoundingClientRect();
      const inView = r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= w && r.bottom <= h;
      return inView ? [[Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]] : [];
    }), { w: width, h: height }));
  for (const [x, y] of boxes[0]) {
    await act((p) => p.mouse.move(x, y));
    await stepFor(400, 400);
  }
  await act((p) => p.mouse.move(0, 0));
  // 5. desktop only: click first case-study link, then back
  if (desktop) {
    const sel = 'a[href*="portfolio/"]';
    const found = await both((p) => p.locator(sel).first().count());
    if (found[0] && found[1]) {
      await reseed();
      await act((p) => p.locator(sel).first().click({ force: true }));
      await both(settle);
      await flush();
      // Remount window in 1 ms steps (see navsync.mjs); the rest in the usual steps.
      await microStepAfterNav(step);
      await stepFor(2000 - NAV_SETTLE_MS, 2000 - NAV_SETTLE_MS);
      // Park the pointer: otherwise the restored page puts a card under it and Chromium's
      // synthetic (real-time) mouse move starts the hover animation at a racy instant.
      await act((p) => p.mouse.move(0, 0));
      await reseed();
      await act((p) => p.goBack());
      await both(settle);
      await flush();
      await microStepAfterNav(step);
      await stepFor(500 - NAV_SETTLE_MS, 500 - NAV_SETTLE_MS);
    }
  }
}
