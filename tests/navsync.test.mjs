import { test } from 'node:test';
import assert from 'node:assert/strict';
import { microStepAfterNav, NAV_SETTLE_MS } from '../scripts/lib/compare/navsync.mjs';
import { runTimeline } from '../scripts/lib/compare/timeline.mjs';

test('microStepAfterNav advances exactly ms in 1 ms steps', async () => {
  const calls = [];
  const n = await microStepAfterNav(async (ms) => { calls.push(ms); }, 7);
  assert.equal(n, 7);
  assert.deepEqual(calls, [1, 1, 1, 1, 1, 1, 1]);
});

test('microStepAfterNav defaults to NAV_SETTLE_MS', async () => {
  let total = 0, n = 0;
  await microStepAfterNav(async (ms) => { total += ms; n++; });
  assert.equal(total, NAV_SETTLE_MS);
  assert.equal(n, NAV_SETTLE_MS);
});

// Drives runTimeline with a fake page that logs navigation actions and clock steps in order.
async function drive() {
  const log = []; // 'click' | 'back' | number (ms stepped) | 'shot'
  const page = {
    evaluate: async (fn) => (/getBoundingClientRect/.test(String(fn)) ? [] : 900),
    mouse: { move: async () => {} },
    goBack: async () => { log.push('back'); },
    locator: () => ({ first: () => ({ count: async () => 1, click: async () => { log.push('click'); } }) }),
  };
  const both = (fn) => Promise.all([page, page].map((p) => fn(p)));
  await runTimeline({
    both, settle: async () => {}, flush: async () => {}, shot: async () => { log.push('shot'); },
    step: async (ms) => { log.push(ms); }, width: 1440, height: 900, desktop: true,
  });
  return log;
}

const stepsAfter = (log, marker, upTo) => {
  const i = log.lastIndexOf(marker);
  const rest = log.slice(i + 1);
  const end = upTo ? rest.indexOf(upTo) : -1;
  return end < 0 ? rest : rest.slice(0, end);
};

test('after goBack the remount window is stepped 1 ms at a time, then the usual 50 ms steps, 500 ms total, one shot', async () => {
  const after = stepsAfter(await drive(), 'back');
  const steps = after.filter((x) => typeof x === 'number');
  assert.deepEqual(steps.slice(0, NAV_SETTLE_MS), Array(NAV_SETTLE_MS).fill(1));
  assert.ok(steps.slice(NAV_SETTLE_MS).every((s) => s === 50));
  assert.equal(steps.reduce((a, b) => a + b, 0), 500);
  assert.equal(after.filter((x) => x === 'shot').length, 1);
  assert.equal(after[after.length - 1], 'shot');
});

test('after the case-study click the remount window is stepped 1 ms at a time, 2000 ms total, one shot', async () => {
  const after = stepsAfter(await drive(), 'click', 'back');
  const steps = after.filter((x) => typeof x === 'number');
  assert.deepEqual(steps.slice(0, NAV_SETTLE_MS), Array(NAV_SETTLE_MS).fill(1));
  assert.ok(steps.slice(NAV_SETTLE_MS).every((s) => s === 50));
  assert.equal(steps.reduce((a, b) => a + b, 0), 2000);
  assert.equal(after.filter((x) => x === 'shot').length, 1);
});
