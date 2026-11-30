import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { resolveFfmpeg } from './ffmpeg.mjs';
import { outDirFor } from './args.mjs';
import { execFileSync } from 'node:child_process';
import { diffFrame } from './diff.mjs';
import { finalize } from './verdict.mjs';
import { openSide, load, settle, hydration } from './session.mjs';
import { runTimeline } from './timeline.mjs';
import { alignStartClocks } from './clocksync.mjs';

const slug = (p) => (p === '/' ? 'home' : p.replace(/^\/|\/$/g, '').replace(/\//g, '_'));
const SETTLE_MS = 60;
const FLUSH_MS = 300;
const PRE_STEP_MS = 1500;
const HEIGHTS = { 1440: 900, 810: 1080, 390: 844 };

async function comparePage(browser, args, path, width) {
  const height = HEIGHTS[width] ?? 900;
  const dir = join(outDirFor(args), slug(path), String(width));
  mkdirSync(dir, { recursive: true });
  const vdir = (s) => join(dir, `video-${s}`);
  const A = await openSide(browser, { width, height, dpr: args.dpr, video: args.video, videoDir: vdir('a') });
  const B = await openSide(browser, { width, height, dpr: args.dpr, video: args.video, videoDir: vdir('b'), injectCss: args.injectCssB });
  // A' = a second, identical session of A: its difference from A is the site's own noise floor.
  const A2 = args.baseline ? await openSide(browser, { width, height, dpr: args.dpr }) : null;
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
    // Masks are only needed when the frame is over the threshold; dropping them keeps memory flat.
    const keep = ab.ratio > args.maxRatio;
    const i = frames.push({
      ratioAB: ab.ratio, ratioAA: aa ? aa.ratio : null,
      maskAB: keep ? ab.mask : null, maskAA: keep && aa ? aa.mask : null,
    }) - 1;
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
  await alignStartClocks(sides.map((s) => s.page)); // equal performance.now at document start
  await Promise.all([load(A, args.a + path), load(B, args.b + path), ...(A2 ? [load(A2, args.a + path)] : [])]);
  // Let hydration/lazy imports finish in real time (clock is paused) before the first step.
  await new Promise((r) => setTimeout(r, PRE_STEP_MS));
  await flush();
  await runTimeline({ both, settle, flush, shot, step, width, height, desktop: width >= 1000 });
  const hyd = { a: await hydration(A), b: await hydration(B), a2: A2 ? await hydration(A2) : null };
  await Promise.all(sides.map((s) => s.context.close()));
  if (args.video) makeVideo(dir, args.ffmpeg);
  return { path, width, frames, hyd };
}

function makeVideo(dir, ffmpeg) {
  const webm = (s) => {
    const d = join(dir, `video-${s}`);
    const f = readdirSync(d).find((x) => x.endsWith('.webm'));
    const dest = join(dir, `${s}.webm`);
    renameSync(join(d, f), dest);
    rmSync(d, { recursive: true, force: true });
    return dest;
  };
  const a = webm('a'), b = webm('b');
  execFileSync(ffmpeg, ['-y', '-i', a, '-i', b, '-filter_complex', 'hstack', join(dir, 'side-by-side.mp4')], { stdio: 'ignore' });
}

export async function run(rawArgs) {
  // Fail fast, before capturing anything, if --video needs an ffmpeg we cannot find.
  const args = { ...rawArgs };
  if (args.video) {
    args.ffmpeg = resolveFfmpeg();
    if (!args.ffmpeg) throw new Error('--video needs ffmpeg: set FFMPEG=/path/to/ffmpeg or put ffmpeg on PATH');
  }
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const path of args.pages) for (const width of args.widths) {
      results.push(await comparePage(browser, args, path, width));
    }
  } finally { await browser.close(); }
  const pairs = results.map((r) => ({ key: `${r.path}@${r.width}`, ...r.hyd }));
  const verdict = finalize(results, pairs, args);
  mkdirSync(outDirFor(args), { recursive: true });
  writeFileSync(join(outDirFor(args), 'report.json'), JSON.stringify(verdict.report, null, 2));
  return verdict;
}
