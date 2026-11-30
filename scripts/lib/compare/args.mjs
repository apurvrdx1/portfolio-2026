export const ALL_PAGES = [
  '/',
  '/portfolio/my-telus-redesign',
  '/portfolio/service-lane-platform-design-system',
  '/portfolio/starbucks-careers-redesign',
  '/portfolio/zipline',
  '/404',
];

export function parseArgs(argv) {
  const o = {
    a: 'https://www.apurvray.com', b: undefined, pages: ALL_PAGES.slice(),
    widths: [1440, 810, 390], out: 'compare-out', maxRatio: 0.001,
    video: false, injectCssB: false, allowForbiddenB: false, baseline: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => { if (i + 1 >= argv.length) throw new Error(`${k} needs a value`); return argv[++i]; };
    if (k === '--a') o.a = next();
    else if (k === '--b') o.b = next();
    else if (k === '--pages') o.pages = next().split(',').filter(Boolean);
    else if (k === '--widths') o.widths = next().split(',').filter(Boolean).map(Number);
    else if (k === '--out') o.out = next();
    else if (k === '--max-ratio') o.maxRatio = Number(next());
    else if (k === '--video') o.video = true;
    else if (k === '--inject-css-b') o.injectCssB = true;
    else if (k === '--allow-forbidden-b') o.allowForbiddenB = true;
    else if (k === '--baseline') o.baseline = true;
    else if (k === '--no-baseline') o.baseline = false;
    else throw new Error(`unknown argument ${k}`);
  }
  if (!o.b) throw new Error('--b <baseUrlB> is required');
  if (!Number.isFinite(o.maxRatio) || o.maxRatio < 0) throw new Error('--max-ratio must be a finite number >= 0');
  if (o.pages.length === 0) throw new Error('--pages must list at least one path');
  if (o.widths.length === 0 || o.widths.some((w) => !Number.isInteger(w) || w <= 0)) throw new Error('--widths must be positive integers, e.g. 1440,810,390');
  return o;
}
