import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { diffFrame } from './diff.mjs';
import { decideFrame } from './decide.mjs';
import { buildReport, compareHydration } from './report.mjs';
import { openSide, load, settle, hydration } from './session.mjs';
import { runTimeline } from './timeline.mjs';

const slug = (p) => (p === '/' ? 'home' : p.replace(/^\/|\/$/g, '').replace(/\//g, '_'));
const SETTLE_MS = 60;
const FLUSH_MS = 300;
const PRE_STEP_MS = 1500;
const HEIGHTS = { 1440: 900, 810: 1080, 390: 844 };

async function comparePage(browser, args, path, width) {
  const height = HEIGHTS[width] ?? 900;
  const dir = join(args.out, slug(path), String(width));
  mkdirSync(dir, { recursive: true });
  const vdir = (s) => join(dir, `video-${s}`);
  const A = await openSide(browser, { width, height, video: args.video, videoDir: vdir('a') });
  const B = await openSide(browser, { width, height, video: args.video, videoDir: vdir('b'), injectCss: args.injectCssB });
  // A' = a second, identical session of A: its difference from A is the site's own noise floor.
  const A2 = args.baseline ? await openSide(browser, { width, height }) : null;
  const sides = A2 ? [A, B, A2] : [A, B];
  const both = (fn) => Promise.all(sides.map((s) => fn(s.page)));
  const frames = [];
  // IntersectionObserver callbacks only run when a frame is produced, and with the clock paused
  // nothing else forces one. Force a frame (tiny screenshot) so IO-driven "appear" animations
  // start at the same fake instant on every side, then let the page react in real time.
  const forceFrame = () => both((p) => p.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 }, type: 'jpeg', quality: 1 }));
  const flushIO = () => both((p) => p.evaluate(() => window.__flushIO()));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const flush = async () => {
    for (let i = 0; i < 2; i++) { await forceFrame(); await flushIO(); await wait(FLUSH_MS); }
  };
  // After each fake-time step, give real-time async work (IntersectionObserver, MessageChannel,
  // React scheduler) a moment to flush so it lands in the same step on both sides.
  const step = async (ms) => {
    await Promise.all(sides.map((s) => s.page.clock.runFor(ms)));
    await forceFrame(); // IO entries are held back and delivered here, between steps
    await flushIO();
    await new Promise((r) => setTimeout(r, SETTLE_MS));
  };
  const shot = async () => {
    const [a, b, a2] = await both((p) => p.screenshot({ animations: 'allow', caret: 'hide' }));
    const ab = diffFrame(a, b);
    const aa = a2 ? diffFrame(a, a2) : null;
    const d = decideFrame({ maskAB: ab.mask, ratioAB: ab.ratio, maskAA: aa?.mask ?? null, ratioAA: aa?.ratio ?? null, maxRatio: args.maxRatio });
    const i = frames.push({ ratioAB: ab.ratio, ratioAA: aa ? aa.ratio : null, ...d }) - 1;
    const n = String(i).padStart(3, '0');
    if (ab.ratio > 0) {
      writeFileSync(join(dir, `frame-${n}-a.png`), a);
      writeFileSync(join(dir, `frame-${n}-b.png`), b);
      if (ab.diffPng) writeFileSync(join(dir, `frame-${n}-diff.png`), ab.diffPng);
    }
    if (aa && aa.ratio > 0) {
      writeFileSync(join(dir, `frame-${n}-a2.png`), a2);
      if (aa.diffPng) writeFileSync(join(dir, `frame-${n}-noise-diff.png`), aa.diffPng);
    }
  };
  await Promise.all([load(A, args.a + path), load(B, args.b + path), ...(A2 ? [load(A2, args.a + path)] : [])]);
  // Let hydration/lazy imports finish in real time (clock is paused) before the first step.
  await new Promise((r) => setTimeout(r, PRE_STEP_MS));
  await flush();
  const hydrationA = await hydration(A), hydrationB = await hydration(B);
  await runTimeline({ both, settle, flush, shot, step, width, height, desktop: width >= 1000 });
  const hydrationEnd = [await hydration(A), await hydration(B)];
  await Promise.all(sides.map((s) => s.context.close()));
  if (args.video) makeVideo(dir);
  return { path, width, frames, hydration: { start: [hydrationA, hydrationB], end: hydrationEnd } };
}

function makeVideo(dir) {
  const webm = (s) => {
    const d = join(dir, `video-${s}`);
    const f = readdirSync(d).find((x) => x.endsWith('.webm'));
    const dest = join(dir, `${s}.webm`);
    renameSync(join(d, f), dest);
    rmSync(d, { recursive: true, force: true });
    return dest;
  };
  const a = webm('a'), b = webm('b');
  execFileSync('/opt/homebrew/bin/ffmpeg', ['-y', '-i', a, '-i', b, '-filter_complex', 'hstack', join(dir, 'side-by-side.mp4')], { stdio: 'ignore' });
}

export async function run(args) {
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const path of args.pages) for (const width of args.widths) {
      results.push(await comparePage(browser, args, path, width));
    }
  } finally { await browser.close(); }
  const report = buildReport(results);
  const hyd = {};
  for (const r of results) {
    const key = `${r.path}@${r.width}`;
    const [a, b] = r.hydration.end;
    const failures = compareHydration(a, b, { allowForbidden: args.allowForbiddenB });
    hyd[key] = { a, b, failures };
    if (failures.length) report.failed = true;
  }
  report.hydration = hyd;
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, 'report.json'), JSON.stringify(report, null, 2));
  return report;
}
