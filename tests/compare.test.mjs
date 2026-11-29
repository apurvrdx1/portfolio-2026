import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { mulberry32, prngInitScript } from '../scripts/lib/compare/prng.mjs';
import { diffRatio } from '../scripts/lib/compare/diff.mjs';
import { buildReport, compareHydration } from '../scripts/lib/compare/report.mjs';
import { parseArgs, ALL_PAGES } from '../scripts/lib/compare/args.mjs';

const png = (w, h, px = []) => {
  const p = new PNG({ width: w, height: h });
  p.data.fill(255);
  for (const [x, y] of px) { const i = (y * w + x) * 4; p.data[i] = 0; p.data[i + 1] = 0; p.data[i + 2] = 0; }
  return PNG.sync.write(p);
};

test('mulberry32 is deterministic and in [0,1)', () => {
  const a = mulberry32(1), b = mulberry32(1);
  const sa = Array.from({ length: 5 }, a), sb = Array.from({ length: 5 }, b);
  assert.deepEqual(sa, sb);
  assert.ok(sa.every((v) => v >= 0 && v < 1));
  assert.notDeepEqual(sa, Array.from({ length: 5 }, mulberry32(2)));
  assert.equal(new Set(sa).size, 5);
});

test('init script reproduces the same sequence as mulberry32', () => {
  const fn = new Function(`const window = {}; ${prngInitScript(1)}; return [Math.random(), Math.random()];`);
  const ref = mulberry32(1);
  assert.deepEqual(fn(), [ref(), ref()]);
});

test('diffRatio is 0 for identical buffers', () => {
  assert.equal(diffRatio(png(10, 10), png(10, 10)), 0);
});

test('diffRatio > 0 when one pixel differs, and is the fraction', () => {
  const r = diffRatio(png(10, 10), png(10, 10, [[3, 3]]));
  assert.equal(r, 1 / 100);
});

test('diffRatio treats a size mismatch as fully different', () => {
  assert.equal(diffRatio(png(10, 10), png(10, 12)), 1);
});

test('compareHydration flags icon count, pageerror, canvas, forbidden hosts', () => {
  const ok = { icons: 5, pageErrors: 0, canvases: 1, forbidden: [] };
  assert.deepEqual(compareHydration(ok, { ...ok }), []);
  assert.deepEqual(compareHydration(ok, { ...ok, icons: 0 }).map((f) => f.check), ['icons']);
  assert.deepEqual(compareHydration(ok, { ...ok, pageErrors: 1 }).map((f) => f.check), ['pageErrors']);
  assert.deepEqual(compareHydration(ok, { ...ok, canvases: 0 }).map((f) => f.check), ['canvases']);
  assert.deepEqual(compareHydration(ok, { ...ok, forbidden: ['https://framer.com/x'] }).map((f) => f.check), ['forbidden']);
  // pageErrors on A do not matter; only B must be 0
  assert.deepEqual(compareHydration({ ...ok, pageErrors: 2 }, ok), []);
});

test('parseArgs applies defaults', () => {
  const a = parseArgs(['--b', 'http://localhost:8080']);
  assert.equal(a.a, 'https://www.apurvray.com');
  assert.equal(a.b, 'http://localhost:8080');
  assert.deepEqual(a.widths, [1440, 810, 390]);
  assert.equal(a.pages.length, 6);
  assert.deepEqual(a.pages, ALL_PAGES);
  assert.equal(a.out, 'compare-out');
  assert.equal(a.maxRatio, 0.001);
  assert.equal(a.video, false);
  assert.equal(a.injectCssB, false);
});

test('parseArgs overrides and requires --b', () => {
  const a = parseArgs(['--b', 'x', '--pages', '/,/portfolio/zipline', '--widths', '1440', '--max-ratio', '0.5', '--video', '--inject-css-b']);
  assert.deepEqual(a.pages, ['/', '/portfolio/zipline']);
  assert.deepEqual(a.widths, [1440]);
  assert.equal(a.maxRatio, 0.5);
  assert.equal(a.video, true);
  assert.equal(a.injectCssB, true);
  assert.throws(() => parseArgs([]), /--b/);
});

test('compareHydration ignores forbidden hosts only when allowForbidden is set', () => {
  const ok = { icons: 5, pageErrors: 0, canvases: 1, forbidden: [] };
  const bad = { ...ok, forbidden: ['https://framer.com/x'] };
  assert.deepEqual(compareHydration(ok, bad, { allowForbidden: true }), []);
  assert.deepEqual(compareHydration(ok, { ...bad, icons: 0 }, { allowForbidden: true }).map((f) => f.check), ['icons']);
});

test('parseArgs reads --allow-forbidden-b (calibration only)', () => {
  assert.equal(parseArgs(['--b', 'x']).allowForbiddenB, false);
  assert.equal(parseArgs(['--b', 'x', '--allow-forbidden-b']).allowForbiddenB, true);
});

test('init script exposes window.__seedRandom to restart the sequence', () => {
  const real = Math.random;
  try {
    const fn = new Function('window', `${prngInitScript(1)}; return window;`);
    const w = {};
    fn(w);
    const first = [Math.random(), Math.random()];
    Math.random();
    w.__seedRandom(1);
    assert.deepEqual([Math.random(), Math.random()], first);
    w.__seedRandom(2);
    assert.notDeepEqual([Math.random()], [first[0]]);
  } finally { Math.random = real; }
});

test('init script reseeds on popstate so back-navigation remounts draw the same sequence', () => {
  const real = Math.random;
  try {
    const fn = new Function('window', `${prngInitScript(7)}; return window;`);
    const handlers = {};
    const w = { addEventListener: (type, h) => { handlers[type] = h; } };
    fn(w);
    const first = [Math.random(), Math.random()];
    Math.random();
    assert.equal(typeof handlers.popstate, 'function');
    handlers.popstate();
    assert.deepEqual([Math.random(), Math.random()], first);
  } finally { Math.random = real; }
});

// ---- noise-aware decision ----
import { decideFrame, dilateMask, maskFromRects } from '../scripts/lib/compare/decide.mjs';
import { diffFrame } from '../scripts/lib/compare/diff.mjs';

const W = 200, H = 100;
const rect = (x, y, w, h) => ({ x, y, w, h });
const mk = (...rs) => maskFromRects(W, H, rs);
const dec = (ab, aa, maxRatio = 0.001) => decideFrame({
  maskAB: ab, maskAA: aa,
  ratioAB: ab ? ab.count / (W * H) : 0, ratioAA: aa ? aa.count / (W * H) : 0, maxRatio,
});

test('decideFrame: noise-only diff passes and is flagged noise', () => {
  const noise = mk(rect(50, 40, 20, 10));
  const r = dec(mk(rect(52, 41, 10, 5)), noise);
  assert.equal(r.fail, false);
  assert.equal(r.noise, true);
});

test('decideFrame: mirror-only diff (A vs A-prime identical) fails', () => {
  const r = dec(mk(rect(50, 40, 20, 10)), mk());
  assert.equal(r.fail, true);
  assert.equal(r.noise, false);
});

test('decideFrame: noise plus an extra diff outside the noise region fails', () => {
  const noise = mk(rect(50, 40, 20, 10));
  const r = dec(mk(rect(50, 40, 20, 10), rect(150, 80, 20, 10)), noise);
  assert.equal(r.fail, true);
});

test('decideFrame: same region but more than 2x the noise ratio fails', () => {
  const noise = mk(rect(50, 40, 10, 10));
  // inside the 4px dilation of the noise box, but 5x the area of the noise
  const ab = mk(rect(46, 36, 18, 18));
  assert.ok(ab.count > 2 * noise.count);
  assert.equal(dec(ab, noise).fail, true);
});

test('decideFrame: a diff just beyond the 4px dilation counts as outside noise', () => {
  const noise = mk(rect(50, 40, 10, 10));
  assert.equal(dec(mk(rect(50, 40, 10, 10), rect(65, 40, 3, 3)), noise).fail, true);
  assert.equal(dec(mk(rect(50, 40, 10, 10), rect(63, 40, 1, 1)), noise, 0).fail, false);
});

test('decideFrame: ratio at or under maxRatio passes with no noise', () => {
  assert.equal(dec(mk(rect(0, 0, 4, 5)), mk(), 0.001).fail, false); // 20/20000 = 0.001
  assert.equal(dec(mk(rect(0, 0, 4, 6)), mk(), 0.001).fail, true);
});

test('decideFrame: identical frames are not noise and do not fail', () => {
  const r = dec(mk(), mk());
  assert.deepEqual(r, { fail: false, noise: false });
});

test('decideFrame without a baseline falls back to the plain threshold', () => {
  const r = decideFrame({ maskAB: mk(rect(0, 0, 10, 10)), ratioAB: 100 / (W * H), maskAA: null, ratioAA: null, maxRatio: 0.001 });
  assert.equal(r.fail, true);
  assert.equal(r.noise, false);
});

test('dilateMask grows by exactly the radius (Chebyshev)', () => {
  const d = dilateMask(mk(rect(100, 50, 1, 1)), 4);
  const at = (x, y) => d.data[y * W + x];
  assert.equal(at(104, 54), 1);
  assert.equal(at(96, 46), 1);
  assert.equal(at(105, 50), 0);
  assert.equal(at(100, 45), 0);
});

test('diffFrame returns a mask whose count matches the ratio', () => {
  const f = diffFrame(png(10, 10), png(10, 10, [[3, 3], [4, 4]]));
  assert.equal(f.mask.count, 2);
  assert.equal(f.ratio, 2 / 100);
  assert.equal(f.mask.data[3 * 10 + 3], 1);
  assert.equal(f.mask.data[0], 0);
  assert.ok(f.diffPng.length > 0);
});

test('diffFrame treats size mismatch as a full mask', () => {
  const f = diffFrame(png(10, 10), png(10, 12));
  assert.equal(f.ratio, 1);
  assert.equal(f.mask.count, 100);
});

test('buildReport records ratios, noise frames and both ratios for failing frames', () => {
  const rep = buildReport([{ path: '/', width: 390, frames: [
    { ratioAB: 0, ratioAA: 0, fail: false, noise: false },
    { ratioAB: 0.01, ratioAA: 0.01, fail: false, noise: true },
    { ratioAB: 0.02, ratioAA: 0, fail: true, noise: false },
  ] }]);
  const p = rep.pages[0];
  assert.equal(p.frames, 3);
  assert.equal(p.maxRatio, 0.02);
  assert.deepEqual(p.failingFrames, [2]);
  assert.deepEqual(p.noiseFrames, [1]);
  assert.deepEqual(p.failingDetail, [{ frame: 2, ratioAB: 0.02, ratioAA: 0 }]);
  assert.equal(rep.failed, true);
});

test('parseArgs: baseline defaults on and --no-baseline turns it off', () => {
  assert.equal(parseArgs(['--b', 'x']).baseline, true);
  assert.equal(parseArgs(['--b', 'x', '--no-baseline']).baseline, false);
  assert.equal(parseArgs(['--b', 'x', '--baseline']).baseline, true);
});

// ---- IntersectionObserver delivery is made deterministic ----
import { ioSyncInitScript } from '../scripts/lib/compare/iosync.mjs';

function ioHarness() {
  class RealIO {
    constructor(cb) { this.cb = cb; this.pending = []; RealIO.last = this; }
    observe() {} unobserve() {} disconnect() {}
    takeRecords() { const r = this.pending; this.pending = []; return r; }
    fire(entries) { this.cb(entries, this); } // what the browser does on its own, mid-step
  }
  const w = { IntersectionObserver: RealIO };
  new Function('window', ioSyncInitScript())(w);
  return { w, RealIO };
}

test('IO wrapper does not deliver entries until __flushIO is called', () => {
  const { w, RealIO } = ioHarness();
  const seen = [];
  new w.IntersectionObserver((e) => seen.push(...e));
  RealIO.last.fire(['mid-step']);          // browser delivers on its own schedule
  RealIO.last.pending.push('pending');     // recorded but not yet delivered
  assert.deepEqual(seen, []);
  w.__flushIO();
  assert.deepEqual(seen, ['mid-step', 'pending']);
  w.__flushIO();
  assert.deepEqual(seen, ['mid-step', 'pending']);
});

test('IO wrapper passes the observer as callback this/arg and supports takeRecords and disconnect', () => {
  const { w, RealIO } = ioHarness();
  let arg;
  const obs = new w.IntersectionObserver((e, o) => { arg = o; });
  RealIO.last.fire(['x']);
  assert.deepEqual(obs.takeRecords(), ['x']);
  RealIO.last.fire(['y']);
  w.__flushIO();
  assert.equal(arg, obs);
  obs.disconnect();
  RealIO.last.fire(['z']);
  arg = null;
  w.__flushIO();
  assert.equal(arg, null);
});
