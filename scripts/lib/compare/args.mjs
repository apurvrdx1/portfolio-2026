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
    const next = () => argv[++i];
    if (k === '--a') o.a = next();
    else if (k === '--b') o.b = next();
    else if (k === '--pages') o.pages = next().split(',').filter(Boolean);
    else if (k === '--widths') o.widths = next().split(',').map(Number);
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
  return o;
}
