import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skewAdvances, syncClocks, alignStartClocks } from '../scripts/lib/compare/clocksync.mjs';

// A fake Playwright page: evaluate() reads its fake performance.now, clock.runFor() moves it.
// Date.now() starts `date` ms after its epoch; runFor moves both clocks, setSystemTime only the Date.
const fakePage = (now) => {
  const p = {
    now, ran: [], visited: [],
    goto: async (url) => { p.visited.push(url); },
    evaluate: async () => p.now,
    clock: { runFor: async (ms) => { p.ran.push(ms); p.now += ms; } },
  };
  return p;
};

test('skewAdvances: every side is advanced up to the furthest one', () => {
  assert.deepEqual(skewAdvances([5, 2, 2]), [0, 3, 3]);
  assert.deepEqual(skewAdvances([1, 1, 1]), [0, 0, 0]);
  assert.deepEqual(skewAdvances([0, 4]), [4, 0]);
});

test('skewAdvances: empty and non-finite readings are rejected, not silently zeroed', () => {
  assert.deepEqual(skewAdvances([]), []);
  assert.throws(() => skewAdvances([1, NaN]), /performance\.now/);
  assert.throws(() => skewAdvances([1, undefined]), /performance\.now/);
});

test('syncClocks: pages end on the same performance.now and only laggards are advanced', async () => {
  const [a, b, c] = [fakePage(5), fakePage(2), fakePage(2)];
  const adv = await syncClocks([a, b, c]);
  assert.deepEqual(adv, [0, 3, 3]);
  assert.deepEqual([a.now, b.now, c.now], [5, 5, 5]);
  assert.deepEqual(a.ran, []);        // the furthest page never has its clock touched
  assert.deepEqual(b.ran, [3]);
});

test('syncClocks: already-aligned pages are left alone', async () => {
  const [a, b] = [fakePage(7), fakePage(7)];
  await syncClocks([a, b]);
  assert.deepEqual([a.ran, b.ran], [[], []]);
});

test('alignStartClocks: aligns on a fresh blank document, not on the page it was handed', async () => {
  const [a, b] = [fakePage(4), fakePage(9)];
  const adv = await alignStartClocks([a, b]);
  assert.deepEqual(a.visited, ['about:blank']);
  assert.deepEqual(b.visited, ['about:blank']);
  assert.deepEqual(adv, [5, 0]);
  assert.equal(a.now, b.now);
});

test('run.mjs aligns the start clocks before the first real navigation', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../scripts/lib/compare/run.mjs', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('async function comparePage'), src.indexOf('function makeVideo'));
  const call = body.indexOf('alignStartClocks(');
  const firstLoad = body.indexOf('load(A, ');
  assert.ok(call > 0, 'comparePage must call alignStartClocks(');
  assert.ok(firstLoad > 0, 'comparePage must call load(A, ...)');
  assert.ok(call < firstLoad, 'alignStartClocks must run before the first load');
  assert.match(body.slice(call, call + 80), /sides\.map/, 'must align every side, including A-prime');
});

test('syncClocks: a 1 ms skew is corrected too (it is the common quiet-machine case)', async () => {
  const [a, b] = [fakePage(3), fakePage(2)];
  await syncClocks([a, b]);
  assert.deepEqual(b.ran, [1]);
  assert.equal(a.now, b.now);
});
