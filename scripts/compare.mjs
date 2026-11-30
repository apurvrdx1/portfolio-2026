#!/usr/bin/env node
import { parseArgs } from './lib/compare/args.mjs';
import { run } from './lib/compare/run.mjs';

const args = parseArgs(process.argv.slice(2));
const t0 = Date.now();
const { report, exitCode } = await run(args);
for (const p of report.pages) {
  console.log(`${p.path} @${p.width}: frames=${p.frames} maxRatio=${p.maxRatio} failing=${p.failingFrames.length} noiseFrames=${p.noiseFrames.length}`);
}
for (const [k, h] of Object.entries(report.hydration)) {
  if (h.failures.length) console.log(`HYDRATION FAIL ${k}: ${JSON.stringify(h.failures)}`);
  if (h.baselineFailures.length) console.log(`BASELINE HYDRATION MISMATCH ${k}: ${JSON.stringify(h.baselineFailures)}`);
}
console.log(`runtime ${((Date.now() - t0) / 1000).toFixed(1)}s, ${exitCode ? 'FAILED' : 'OK'}`);
process.exit(exitCode);
