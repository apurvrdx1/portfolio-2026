import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { diffRatio } from './diff.mjs';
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
  const sides = [A, B];
  const both = (fn) => Promise.all(sides.map((s) => fn(s.page)));
  const ratios = [];
  // After each fake-time step, give real-time async work (IntersectionObserver, MessageChannel,
// React scheduler) a moment to flush so it lands in the same step on both sides.
const step = async (ms) => {
    await Promise.all(sides.map((s) => s.page.clock.runFor(ms)));
    await new Promise((r) => setTimeout(r, SETTLE_MS));
  };
  const shot = async () => {
    const [a, b] = await both((p) => p.screenshot({ animations: 'allow', caret: 'hide' }));
    const out = {};
    const r = diffRatio(a, b, { diffOut: out });
    const i = ratios.push(r) - 1;
    if (r > 0) {
      const n = String(i).padStart(3, '0');
      writeFileSync(join(dir, `frame-${n}-a.png`), a);
      writeFileSync(join(dir, `frame-${n}-b.png`), b);
      if (out.buffer) writeFileSync(join(dir, `frame-${n}-diff.png`), out.buffer);
    }
  };
  await Promise.all([load(A, args.a + path), load(B, args.b + path)]);
  // Let hydration/lazy imports finish in real time (clock is paused) before the first step.
  await new Promise((r) => setTimeout(r, PRE_STEP_MS));
  const hydrationA = await hydration(A), hydrationB = await hydration(B);
  await runTimeline({ both, settle, flush: () => new Promise((r) => setTimeout(r, FLUSH_MS)), shot, step, width, height, desktop: width >= 1000 });
  const hydrationEnd = [await hydration(A), await hydration(B)];
  await Promise.all(sides.map((s) => s.context.close()));
  if (args.video) makeVideo(dir);
  return { path, width, ratios, hydration: { start: [hydrationA, hydrationB], end: hydrationEnd } };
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
  const report = buildReport(results, args.maxRatio);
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
