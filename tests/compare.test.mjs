import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { mulberry32, prngInitScript, callerKey, streamSeed } from '../scripts/lib/compare/prng.mjs';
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

// Run `body` with a freshly installed init script; Math.random is always restored.
const withPrng = (seed, body, win = {}) => {
  const real = Math.random;
  try {
    new Function('window', `${prngInitScript(seed)}`)(win);
    return body(win);
  } finally { Math.random = real; }
};
// A function whose stack frame reports `url`, i.e. "a call made from the script at url".
const fromScript = (url) => new Function(`return function drawFrom() { return Math.random(); }\n//# sourceURL=${url}`)();
const LIVE = 'https://framerusercontent.com/sites/s1/Canvas.abc.mjs';
const MIRROR = 'http://localhost:4176/_ext/framerusercontent.com/sites/s1/Canvas.abc.mjs';

test('each calling script draws mulberry32 seeded by (seed, its normalized URL)', () => {
  withPrng(1, () => {
    const draw = fromScript(LIVE);
    const ref = mulberry32(streamSeed(1, '/sites/s1/Canvas.abc.mjs'));
    assert.deepEqual([draw(), draw(), draw()], [ref(), ref(), ref()]);
  });
});

test('another script drawing in between does not shift a script\'s sequence', () => {
  const alone = withPrng(1, () => { const a = fromScript(LIVE); return [a(), a(), a()]; });
  const interleaved = withPrng(1, () => {
    const a = fromScript(LIVE), other = fromScript('https://events.framer.com/script');
    other(); const x = a(); other(); other(); const y = a(); other(); return [x, y, a()];
  });
  assert.deepEqual(interleaved, alone);
});

test('the same script gets the same sequence on live and on the mirror origin', () => {
  const live = withPrng(1, () => { const a = fromScript(LIVE); return [a(), a()]; });
  const mirror = withPrng(1, () => { const a = fromScript(MIRROR); return [a(), a()]; });
  assert.deepEqual(mirror, live);
});

test('different scripts get different sequences', () => {
  withPrng(1, () => {
    assert.notEqual(fromScript(LIVE)(), fromScript('https://framerusercontent.com/sites/s1/Canvas.abd.mjs')());
  });
});

test('__seedRandom restarts every script\'s stream', () => {
  withPrng(1, (w) => {
    const a = fromScript(LIVE), b = fromScript('https://framerusercontent.com/sites/s1/Other.mjs');
    const first = [a(), b()];
    a(); b(); a();
    w.__seedRandom(1);
    assert.deepEqual([a(), b()], first);
    w.__seedRandom(2);
    assert.notEqual(a(), first[0]);
  });
});

test('callerKey normalizes origin, /_ext/<host>, query and line numbers; inline scripts key on the document path', () => {
  const f = (u) => callerKey(`    at fn (${u}:1:985)`);
  assert.equal(f(LIVE), '/sites/s1/Canvas.abc.mjs');
  assert.equal(f(MIRROR), '/sites/s1/Canvas.abc.mjs');
  assert.equal(f('https://events.framer.com/script?v=2'), '/script');
  assert.equal(callerKey('    at https://framerusercontent.com/sites/s1/Canvas.abc.mjs?x=1:8:59947'), '/sites/s1/Canvas.abc.mjs');
  assert.equal(f('https://www.apurvray.com/'), '/');
  assert.equal(f('http://localhost:4176/portfolio/zipline'), '/portfolio/zipline');
  assert.equal(callerKey(undefined), 'unknown');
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
  const a = parseArgs(['--a', 'https://live.example', '--b', 'http://localhost:8080']);
  assert.equal(a.a, 'https://live.example');
  assert.equal(a.dpr, 1);
  assert.equal(a.maxNoiseFrames, 0.25);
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
  const a = parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', '--pages', '/,/portfolio/zipline', '--widths', '1440', '--max-ratio', '0.5', '--video', '--inject-css-b']);
  assert.deepEqual(a.pages, ['/', '/portfolio/zipline']);
  assert.deepEqual(a.widths, [1440]);
  assert.equal(a.maxRatio, 0.5);
  assert.equal(a.video, true);
  assert.equal(a.injectCssB, true);
  assert.throws(() => parseArgs(['--a', 'https://live.example']), /--b/);
});

test('compareHydration ignores forbidden hosts only when allowForbidden is set', () => {
  const ok = { icons: 5, pageErrors: 0, canvases: 1, forbidden: [] };
  const bad = { ...ok, forbidden: ['https://framer.com/x'] };
  assert.deepEqual(compareHydration(ok, bad, { allowForbidden: true }), []);
  assert.deepEqual(compareHydration(ok, { ...bad, icons: 0 }, { allowForbidden: true }).map((f) => f.check), ['icons']);
});

test('parseArgs reads --allow-forbidden-b (calibration only)', () => {
  assert.equal(parseArgs(['--a', 'https://live.example', '--b', 'http://b.example']).allowForbiddenB, false);
  assert.equal(parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', '--allow-forbidden-b']).allowForbiddenB, true);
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
  assert.equal(parseArgs(['--a', 'https://live.example', '--b', 'http://b.example']).baseline, true);
  assert.equal(parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', '--no-baseline']).baseline, false);
  assert.equal(parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', '--baseline']).baseline, true);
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

// ---- review fixes: pin the surviving mutations ----
const px = (w, h, color, pixels) => {
  const p = new PNG({ width: w, height: h });
  p.data.fill(255);
  for (const [x, y] of pixels) { const i = (y * w + x) * 4; p.data[i] = color; p.data[i + 1] = color; p.data[i + 2] = color; }
  return PNG.sync.write(p);
};

test('decideFrame: 2.5x the noise ratio inside the noise region fails (pins the 2x multiplier)', () => {
  const noise = mk(rect(50, 40, 10, 10));            // 100 px
  const ab = mk(rect(47, 37, 16, 16));               // 256 px = 2.56x, all within noise dilated by 4
  assert.ok(ab.count > 2 * noise.count && ab.count < 3 * noise.count);
  assert.equal(dec(ab, noise).fail, true);
});

test('decideFrame: exactly 2x noise inside the region passes (pins the 2x multiplier from below)', () => {
  const noise = mk(rect(50, 40, 10, 10));
  const ab = mk(rect(50, 40, 10, 10), rect(46, 40, 4, 10), rect(60, 40, 4, 10)); // 180 px <= 200
  assert.equal(dec(ab, noise).fail, false);
});

test('decideFrame: radius boundary is exactly 4 px (4 passes, 5 fails), horizontally and vertically', () => {
  const noise = mk(rect(50, 40, 10, 10)); // x 50..59, y 40..49
  const withPx = (x, y) => mk(rect(50, 40, 10, 10), rect(x, y, 1, 1));
  assert.equal(dec(withPx(63, 40), noise, 0).fail, false);
  assert.equal(dec(withPx(64, 40), noise, 0).fail, true);
  assert.equal(dec(withPx(46, 40), noise, 0).fail, false);
  assert.equal(dec(withPx(45, 40), noise, 0).fail, true);
  assert.equal(dec(withPx(50, 53), noise, 0).fail, false);
  assert.equal(dec(withPx(50, 54), noise, 0).fail, true);
  assert.equal(dec(withPx(50, 36), noise, 0).fail, false);
  assert.equal(dec(withPx(50, 35), noise, 0).fail, true);
});

test('decideFrame: an unstable baseline (A vs A-prime > 5%) fails with a reason, even if A vs B is clean', () => {
  const big = mk(rect(0, 0, 100, 20)); // 2000/20000 = 10%
  const r = decideFrame({ maskAB: mk(), ratioAB: 0, maskAA: big, ratioAA: big.count / (W * H), maxRatio: 0.001 });
  assert.equal(r.fail, true);
  assert.equal(r.reason, 'baseline unstable');
  const ok = mk(rect(0, 0, 100, 10)); // exactly 5%: still allowed
  assert.equal(decideFrame({ maskAB: mk(), ratioAB: 0, maskAA: ok, ratioAA: 0.05, maxRatio: 0.001 }).fail, false);
});

test('diffFrame: size mismatch yields an all-ones mask', () => {
  const f = diffFrame(png(10, 10), png(10, 12));
  assert.equal(f.mask.data.length, 100);
  assert.ok(f.mask.data.every((v) => v === 1));
});

test('diffFrame uses the real threshold: a 40/255 colour change is detected, a 10/255 one is not', () => {
  assert.ok(diffFrame(px(10, 10, 255, []), px(10, 10, 215, [[3, 3]])).ratio > 0);
  assert.equal(diffFrame(px(10, 10, 255, []), px(10, 10, 245, [[3, 3]])).ratio, 0);
});

test('parseArgs rejects unknown arguments such as a typo', () => {
  assert.throws(() => parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', '--no-basline']), /unknown argument --no-basline/);
});

test('parseArgs rejects bad --max-ratio, empty --pages / --widths and non-numeric widths', () => {
  const bad = (...a) => parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', ...a]);
  assert.throws(() => bad('--max-ratio', 'abc'), /max-ratio/);
  assert.throws(() => bad('--max-ratio', '-0.1'), /max-ratio/);
  assert.throws(() => bad('--max-ratio', 'Infinity'), /max-ratio/);
  assert.throws(() => bad('--pages', ''), /pages/);
  assert.throws(() => bad('--pages', ',,'), /pages/);
  assert.throws(() => bad('--widths', ''), /widths/);
  assert.throws(() => bad('--widths', '1440,abc'), /widths/);
  assert.throws(() => bad('--widths', '0'), /widths/);
  assert.equal(bad('--max-ratio', '0').maxRatio, 0);
});

// ---- pure page checks ----
import { isForbidden, FORBIDDEN_HOSTS, pickIconCount, canvasHasContent } from '../scripts/lib/compare/pagechecks.mjs';
import { finalize, judgeFrame } from '../scripts/lib/compare/verdict.mjs';

test('isForbidden matches every forbidden host and its subdomains', () => {
  assert.deepEqual(FORBIDDEN_HOSTS, ['framer.com', 'framerusercontent.com', 'events.framer.com', 'framer.website', 'framerstatic.com']);
  for (const h of FORBIDDEN_HOSTS) {
    assert.equal(isForbidden(`https://${h}/x?y=1`), true, h);
    assert.equal(isForbidden(`https://sub.${h}/x`), true, `sub.${h}`);
  }
  assert.equal(isForbidden('https://app.framerstatic.com/chunk.mjs'), true);
});

test('isForbidden does not match look-alikes, allowed hosts or garbage', () => {
  for (const u of ['https://notframer.com/', 'https://framer.com.evil.io/', 'https://fonts.gstatic.com/s/x.woff2',
    'https://www.apurvray.com/', 'http://localhost:4173/', 'not a url', '']) assert.equal(isForbidden(u), false, u);
});

test('pickIconCount prefers Icon-scoped svgs and falls back to all svgs', () => {
  assert.equal(pickIconCount({ scoped: 5, all: 20 }), 5);
  assert.equal(pickIconCount({ scoped: 0, all: 20 }), 20);
  assert.equal(pickIconCount({ scoped: 0, all: 0 }), 0);
});

test('canvasHasContent: differing data-url length means painted; tainted counts as painted', () => {
  assert.equal(canvasHasContent({ len: 5000, blankLen: 1200, tainted: false }), true);
  assert.equal(canvasHasContent({ len: 1200, blankLen: 1200, tainted: false }), false);
  assert.equal(canvasHasContent({ len: 0, blankLen: 0, tainted: true }), true);
});

// ---- verdict wiring ----
const okH = { icons: 5, pageErrors: 0, canvases: 1, forbidden: [] };
const cleanFrame = { ratioAB: 0, ratioAA: 0, maskAB: null, maskAA: null };
const page = (frames = [cleanFrame, cleanFrame]) => ({ path: '/', width: 1440, frames });
const pairs = (o = {}) => [{ key: '/@1440', a: okH, b: okH, a2: okH, ...o }];
const args0 = { maxRatio: 0.001, allowForbiddenB: false };

test('finalize: a clean run passes with exit code 0', () => {
  const v = finalize([page()], pairs(), args0);
  assert.equal(v.failed, false);
  assert.equal(v.exitCode, 0);
  assert.equal(v.report.failed, false);
});

test('finalize: a hydration failure fails the run and sets exit code 1', () => {
  const v = finalize([page()], pairs({ b: { ...okH, icons: 0 } }), args0);
  assert.equal(v.failed, true);
  assert.equal(v.exitCode, 1);
  assert.deepEqual(v.report.hydration['/@1440'].failures.map((f) => f.check), ['icons']);
});

test('finalize: hydration compares A to B, not A to A-prime', () => {
  // A-prime is broken but A and B agree: hydration against B is fine (baseline check flags A-prime separately)
  const v = finalize([page()], pairs({ a2: { ...okH, icons: 0 } }), args0);
  assert.deepEqual(v.report.hydration['/@1440'].failures, []);
  // B equals A-prime but differs from A: must still fail
  const w = finalize([page()], pairs({ b: { ...okH, icons: 0 }, a2: { ...okH, icons: 0 } }), args0);
  assert.deepEqual(w.report.hydration['/@1440'].failures.map((f) => f.check), ['icons']);
  assert.equal(w.failed, true);
});

test('finalize: A-prime hydration that differs from A is a harness failure', () => {
  for (const bad of [{ icons: 0 }, { canvases: 0 }]) {
    const v = finalize([page()], pairs({ a2: { ...okH, ...bad } }), args0);
    assert.equal(v.failed, true);
    assert.equal(v.report.hydration['/@1440'].baselineFailures.length, 1);
  }
  assert.equal(finalize([page()], pairs({ a2: null }), args0).failed, false);
});

test('finalize: allowForbidden comes from args.allowForbiddenB', () => {
  const dirty = { b: { ...okH, forbidden: ['https://framer.com/x'] } };
  assert.equal(finalize([page()], pairs(dirty), { ...args0, allowForbiddenB: false }).failed, true);
  assert.equal(finalize([page()], pairs(dirty), { ...args0, allowForbiddenB: true }).failed, false);
});

test('finalize: maxRatio from args reaches decideFrame', () => {
  const maskAB = mk(rect(0, 0, 10, 10)); // 100/20000 = 0.005
  const frame = { ratioAB: 0.005, ratioAA: null, maskAB, maskAA: null };
  assert.equal(finalize([page([frame])], pairs(), { ...args0, maxRatio: 0.001 }).failed, true);
  assert.equal(finalize([page([frame])], pairs(), { ...args0, maxRatio: 0.005 }).failed, false);
  assert.equal(judgeFrame(frame, { maxRatio: 0.01 }).fail, false);
});

test('finalize: noise-aware decision is applied per frame and an unstable baseline fails', () => {
  const noise = mk(rect(50, 40, 10, 10));
  const inside = { ratioAB: 50 / (W * H), ratioAA: noise.count / (W * H), maskAB: mk(rect(52, 42, 5, 10)), maskAA: noise };
  assert.equal(finalize([page([inside])], pairs(), { ...args0, maxRatio: 0.0001, maxNoiseFrames: 1 }).failed, false);
  const unstable = { ratioAB: 0, ratioAA: 0.2, maskAB: null, maskAA: null };
  const v = finalize([page([unstable])], pairs(), args0);
  assert.equal(v.failed, true);
  assert.equal(v.report.pages[0].failingDetail[0].reason, 'baseline unstable');
});

test('finalize: zero frames compared (or no pages) means failed', () => {
  assert.equal(finalize([page([])], pairs(), args0).failed, true);
  assert.equal(finalize([], [], args0).failed, true);
  assert.equal(finalize([page([]), page()], [...pairs(), ...pairs()], args0).exitCode, 1);
});

test('finalize: report.failed mirrors the verdict (zero frames, hydration)', () => {
  assert.equal(finalize([page([])], pairs(), args0).report.failed, true);
  assert.equal(finalize([page()], pairs({ b: { ...okH, icons: 0 } }), args0).report.failed, true);
  assert.equal(finalize([page()], pairs(), args0).report.failed, false);
});

test('decideFrame: an over-threshold frame whose masks are missing cannot be excused as noise', () => {
  const ab = mk(rect(50, 40, 10, 10));
  const base = { ratioAB: 0.005, ratioAA: 0.004, maxRatio: 0.001 };
  assert.equal(decideFrame({ ...base, maskAB: ab, maskAA: null }).fail, true);
  assert.equal(decideFrame({ ...base, maskAB: null, maskAA: ab }).fail, true);
});

test('parseArgs: an empty --widths value is rejected as empty, not as a zero width', () => {
  assert.throws(() => parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', '--widths', ',']), /widths/);
  assert.deepEqual(parseArgs(['--a', 'https://live.example', '--b', 'http://b.example', '--widths', '1440,']).widths, [1440]);
});

// ---- T10 harness guards ----
import { sameSite, outDirFor } from '../scripts/lib/compare/args.mjs';
import { isBenignFailure } from '../scripts/lib/compare/pagechecks.mjs';
import { resolveFfmpeg } from '../scripts/lib/compare/ffmpeg.mjs';
const AB = ['--a', 'https://live.example', '--b', 'http://localhost:4173'];

test('parseArgs: --a is required (no default that could be the mirror itself)', () => {
  assert.throws(() => parseArgs(['--b', 'http://localhost:4173']), /--a/);
});

test('parseArgs rejects --a and --b with the same origin', () => {
  assert.throws(() => parseArgs(['--a', 'https://x.example', '--b', 'https://x.example']), /same/i);
  assert.throws(() => parseArgs(['--a', 'https://x.example/', '--b', 'https://x.example/foo']), /same/i);
  assert.throws(() => parseArgs(['--a', 'http://localhost:4173', '--b', 'http://localhost:4173']), /same/i);
  // different port is a different origin
  assert.equal(parseArgs(['--a', 'http://localhost:4000', '--b', 'http://localhost:4173']).b, 'http://localhost:4173');
});

test('parseArgs rejects the www/apex pair in either order', () => {
  assert.throws(() => parseArgs(['--a', 'https://www.apurvray.com', '--b', 'https://apurvray.com']), /same/i);
  assert.throws(() => parseArgs(['--a', 'https://apurvray.com', '--b', 'https://www.apurvray.com']), /same/i);
  assert.equal(sameSite('https://www.apurvray.com', 'http://localhost:4173'), false);
  assert.equal(sameSite('https://www.a.example', 'https://www.b.example'), false);
});

test('parseArgs rejects non-URL --a / --b', () => {
  assert.throws(() => parseArgs(['--a', 'nope', '--b', 'http://localhost:4173']), /--a/);
  assert.throws(() => parseArgs(['--a', 'https://live.example', '--b', 'nope']), /--b/);
});

test('parseArgs: --dpr defaults to 1, accepts positive numbers, rejects the rest', () => {
  assert.equal(parseArgs(AB).dpr, 1);
  assert.equal(parseArgs([...AB, '--dpr', '2']).dpr, 2);
  assert.equal(parseArgs([...AB, '--dpr', '1.5']).dpr, 1.5);
  for (const bad of ['0', '-1', 'abc', 'Infinity', '']) {
    assert.throws(() => parseArgs([...AB, '--dpr', bad]), /--dpr/, bad);
  }
});

test('outDirFor puts the DPR in the output path', () => {
  assert.notEqual(outDirFor({ out: 'o', dpr: 1 }), outDirFor({ out: 'o', dpr: 2 }));
  assert.match(outDirFor({ out: 'o', dpr: 2 }), /dpr2/);
  assert.ok(outDirFor({ out: 'o', dpr: 2 }).startsWith('o'));
});

test('parseArgs: --max-noise-frames is a fraction in [0,1]', () => {
  assert.equal(parseArgs([...AB, '--max-noise-frames', '0.5']).maxNoiseFrames, 0.5);
  assert.equal(parseArgs([...AB, '--max-noise-frames', '0']).maxNoiseFrames, 0);
  for (const bad of ['-0.1', '1.1', 'x', '']) {
    assert.throws(() => parseArgs([...AB, '--max-noise-frames', bad]), /--max-noise-frames/, bad);
  }
});

// scrollHeight hydration check
const hh = (o = {}) => ({ ...okH, scrollHeight: 5000, failedResources: [], ...o });
const hp = (o = {}) => [{ key: '/@1440', a: hh(), b: hh(), a2: hh(), ...o }];

test('finalize: B shorter than A (truncated mirror) fails with reason page height differs', () => {
  const v = finalize([page()], hp({ b: hh({ scrollHeight: 4000 }) }), args0);
  assert.equal(v.failed, true);
  const f = v.report.hydration['/@1440'].failures.find((x) => x.check === 'scrollHeight');
  assert.deepEqual([f.a, f.b, f.reason], [5000, 4000, 'page height differs']);
});

test('finalize: B taller than A also fails', () => {
  assert.equal(finalize([page()], hp({ b: hh({ scrollHeight: 6000 }) }), args0).failed, true);
});

test('finalize: A-prime height differing from A fails with reason baseline unstable', () => {
  const v = finalize([page()], hp({ a2: hh({ scrollHeight: 4999 }) }), args0);
  assert.equal(v.failed, true);
  const f = v.report.hydration['/@1440'].baselineFailures.find((x) => x.check === 'baseline-scrollHeight');
  assert.equal(f.reason, 'baseline unstable');
});

test('finalize: equal heights pass; no baseline means no A-prime height check', () => {
  assert.equal(finalize([page()], hp(), args0).failed, false);
  assert.equal(finalize([page()], hp({ a2: null }), args0).failed, false);
});

// failed sub-resource check
test('isBenignFailure: aborted requests are ignored, hard failures are not', () => {
  assert.equal(isBenignFailure({ kind: 'requestfailed', resourceType: 'media', error: 'net::ERR_ABORTED' }), true);
  assert.equal(isBenignFailure({ kind: 'requestfailed', resourceType: 'image', error: 'net::ERR_ABORTED' }), true);
  assert.equal(isBenignFailure({ kind: 'requestfailed', resourceType: 'image', error: 'net::ERR_CONNECTION_REFUSED' }), false);
  assert.equal(isBenignFailure({ kind: 'requestfailed', resourceType: 'media', error: 'net::ERR_FAILED' }), false);
  assert.equal(isBenignFailure({ kind: 'http', resourceType: 'image', status: 404 }), false);
  assert.equal(isBenignFailure({ kind: 'http', resourceType: 'script', status: 500 }), false);
  // an HTTP error status on the page document itself is legitimate (the /404 page)
  assert.equal(isBenignFailure({ kind: 'http', resourceType: 'document', status: 404 }), true);
});

test('finalize: a failed sub-resource on B fails the run and is reported', () => {
  const bad = { kind: 'http', status: 404, url: 'http://localhost:4173/x.png', resourceType: 'image' };
  const v = finalize([page()], hp({ b: hh({ failedResources: [bad] }) }), args0);
  assert.equal(v.failed, true);
  assert.deepEqual(v.report.hydration['/@1440'].failures.map((f) => f.check), ['failedResources']);
});

test('finalize: failed sub-resources on A do not fail the run; benign ones on B do not either', () => {
  const bad = { kind: 'http', status: 404, url: 'https://live.example/x.png', resourceType: 'image' };
  assert.equal(finalize([page()], hp({ a: hh({ failedResources: [bad] }) }), args0).failed, false);
  const abort = { kind: 'requestfailed', resourceType: 'media', error: 'net::ERR_ABORTED', url: 'u' };
  assert.equal(finalize([page()], hp({ b: hh({ failedResources: [abort] }) }), args0).failed, false);
});

// noise cap
const excusedFrame = (() => {
  const noise = mk(rect(50, 40, 10, 10));
  return { ratioAB: 50 / (W * H), ratioAA: noise.count / (W * H), maskAB: mk(rect(52, 42, 5, 10)), maskAA: noise };
})();

test('finalize: too many frames passing only thanks to the noise baseline fails with "too noisy to trust"', () => {
  const frames = [excusedFrame, excusedFrame, cleanFrame, cleanFrame]; // 50% excused
  const a = { ...args0, maxRatio: 0.0001 };
  const v = finalize([page(frames)], hp(), { ...a, maxNoiseFrames: 0.25 });
  assert.equal(v.failed, true);
  assert.equal(v.report.pages[0].failReason, 'too noisy to trust');
  assert.deepEqual(v.report.pages[0].excusedFrames, [0, 1]);
  assert.equal(finalize([page(frames)], hp(), { ...a, maxNoiseFrames: 0.5 }).failed, false);
});

test('finalize: noise that never excused a frame is not counted toward the cap', () => {
  // ratioAA > 0 on every frame but A vs B is already under maxRatio: nothing was excused
  const quiet = { ratioAB: 0, ratioAA: 0.0004, maskAB: null, maskAA: null };
  const v = finalize([page([quiet, quiet, quiet])], hp(), { ...args0, maxNoiseFrames: 0 });
  assert.equal(v.failed, false);
  assert.deepEqual(v.report.pages[0].excusedFrames, []);
});

test('finalize: noise cap defaults to 0.25 when args omit it', () => {
  const frames = [excusedFrame, cleanFrame, cleanFrame]; // 33%
  assert.equal(finalize([page(frames)], hp(), { ...args0, maxRatio: 0.0001 }).failed, true);
});

test('finalize: report records the dpr', () => {
  assert.equal(finalize([page()], hp(), { ...args0, dpr: 2 }).report.dpr, 2);
});

// ffmpeg resolution
test('resolveFfmpeg: FFMPEG env wins, then PATH, else null', () => {
  const exists = (set) => (p) => set.includes(p);
  assert.equal(resolveFfmpeg({ env: { FFMPEG: '/x/ffmpeg' }, exists: exists(['/x/ffmpeg', '/bin/ffmpeg']) }), '/x/ffmpeg');
  assert.equal(resolveFfmpeg({ env: { PATH: '/a:/bin' }, exists: exists(['/bin/ffmpeg']) }), '/bin/ffmpeg');
  assert.equal(resolveFfmpeg({ env: { PATH: '/a:/bin' }, exists: exists([]) }), null);
  // a FFMPEG that does not exist is an error (null), not a silent fallback to PATH
  assert.equal(resolveFfmpeg({ env: { FFMPEG: '/nope', PATH: '/bin' }, exists: exists(['/bin/ffmpeg']) }), null);
});
