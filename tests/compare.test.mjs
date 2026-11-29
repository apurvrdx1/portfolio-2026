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

test('buildReport flags frames over threshold only', () => {
  const rep = buildReport(
    [{ path: '/', width: 1440, ratios: [0, 0.0005, 0.002, 0.01] }], 0.001);
  const p = rep.pages[0];
  assert.equal(p.frames, 4);
  assert.equal(p.maxRatio, 0.01);
  assert.deepEqual(p.failingFrames, [2, 3]);
  assert.equal(rep.failed, true);
});

test('buildReport passes when all at or below threshold', () => {
  const rep = buildReport([{ path: '/', width: 390, ratios: [0, 0.001] }], 0.001);
  assert.equal(rep.failed, false);
  assert.deepEqual(rep.pages[0].failingFrames, []);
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
