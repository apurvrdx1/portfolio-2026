#!/usr/bin/env node
import { parseArgs } from './lib/compare/args.mjs';
import { run } from './lib/compare/run.mjs';

const args = parseArgs(process.argv.slice(2));
const t0 = Date.now();
const report = await run(args);
for (const p of report.pages) {
  console.log(`${p.path} @${p.width}: frames=${p.frames} maxRatio=${p.maxRatio} failing=${p.failingFrames.length} noiseFrames=${p.noiseFrames.length}`);
}
for (const [k, h] of Object.entries(report.hydration)) {
  if (h.failures.length) console.log(`HYDRATION FAIL ${k}: ${JSON.stringify(h.failures)}`);
}
console.log(`runtime ${((Date.now() - t0) / 1000).toFixed(1)}s, ${report.failed ? 'FAILED' : 'OK'}`);
process.exit(report.failed ? 1 : 0);
