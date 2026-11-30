import { DEFAULT_MAX_NOISE_FRAMES } from './args.mjs';
import { decideFrame } from './decide.mjs';
import { buildReport, compareHydration, compareBaseline } from './report.mjs';

// raw frame: { ratioAB, ratioAA|null, maskAB, maskAA }
export function judgeFrame(f, args) {
  return decideFrame({ maskAB: f.maskAB, ratioAB: f.ratioAB, maskAA: f.maskAA, ratioAA: f.ratioAA, maxRatio: args.maxRatio });
}

// Single source of truth for the run verdict (and the CLI exit code).
// results: [{ path, width, frames: raw frames }]; hydrationPairs: [{ key, a, b, a2|null }] aligned to results.
export function finalize(results, hydrationPairs, args) {
  const judged = results.map((r) => ({
    path: r.path, width: r.width,
    frames: r.frames.map((f) => ({ ratioAB: f.ratioAB, ratioAA: f.ratioAA, ...judgeFrame(f, args) })),
  }));
  const report = buildReport(judged);
  // Too many frames excused by the noise baseline means the baseline is carrying the verdict.
  const cap = args.maxNoiseFrames ?? DEFAULT_MAX_NOISE_FRAMES;
  for (const p of report.pages) {
    p.noisyFraction = p.frames ? p.excusedFrames.length / p.frames : 0;
    if (p.noisyFraction > cap) p.failReason = 'too noisy to trust';
  }
  report.dpr = args.dpr ?? 1;
  report.maxNoiseFrames = cap;
  report.hydration = {};
  let failed = report.failed || report.pages.some((p) => p.failReason) || results.length === 0 || report.pages.some((p) => p.frames === 0);
  for (const { key, a, b, a2 } of hydrationPairs) {
    const failures = compareHydration(a, b, { allowForbidden: args.allowForbiddenB });
    const baselineFailures = a2 ? compareBaseline(a, a2) : [];
    report.hydration[key] = { a, b, a2: a2 ?? null, failures, baselineFailures };
    if (failures.length || baselineFailures.length) failed = true;
  }
  report.failed = failed;
  return { report, failed, exitCode: failed ? 1 : 0 };
}
