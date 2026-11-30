import { join } from 'node:path';

export const ALL_PAGES = [
  '/',
  '/portfolio/my-telus-redesign',
  '/portfolio/service-lane-platform-design-system',
  '/portfolio/starbucks-careers-redesign',
  '/portfolio/zipline',
  '/404',
];

export const DEFAULT_MAX_NOISE_FRAMES = 0.25;

// Number('') is 0, which would silently pass a range check: an empty value is not a number.
const num = (v) => (String(v).trim() === '' ? NaN : Number(v));

const parseUrl = (flag, v) => {
  try { return new URL(v); } catch { throw new Error(`${flag} must be an absolute URL, got "${v}"`); }
};

// Same site = same origin, or the www/apex pair of the same host (after the DNS cutover both are the mirror).
export function sameSite(a, b) {
  const ua = new URL(a), ub = new URL(b);
  const host = (u) => u.hostname.replace(/^www\./, '');
  return host(ua) === host(ub) && ua.port === ub.port;
}

// DPR is part of the output path so runs at different densities never overwrite each other.
export const outDirFor = (args) => join(args.out, `dpr${args.dpr}`);

export function parseArgs(argv) {
  const o = {
    a: undefined, b: undefined, pages: ALL_PAGES.slice(),
    widths: [1440, 810, 390], out: 'compare-out', maxRatio: 0.001,
    dpr: 1, maxNoiseFrames: DEFAULT_MAX_NOISE_FRAMES, video: false, injectCssB: false, allowForbiddenB: false, baseline: true,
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
    else if (k === '--dpr') o.dpr = num(next());
    else if (k === '--max-noise-frames') o.maxNoiseFrames = num(next());
    else if (k === '--video') o.video = true;
    else if (k === '--inject-css-b') o.injectCssB = true;
    else if (k === '--allow-forbidden-b') o.allowForbiddenB = true;
    else if (k === '--baseline') o.baseline = true;
    else if (k === '--no-baseline') o.baseline = false;
    else throw new Error(`unknown argument ${k}`);
  }
  if (!o.a) throw new Error('--a <baseUrlA> is required (the live site; there is no default, so the mirror cannot be compared with itself)');
  if (!o.b) throw new Error('--b <baseUrlB> is required');
  parseUrl('--a', o.a); parseUrl('--b', o.b);
  if (sameSite(o.a, o.b)) throw new Error(`--a and --b are the same site (${o.a} vs ${o.b}); that would compare the mirror with itself`);
  if (!Number.isFinite(o.dpr) || o.dpr <= 0) throw new Error('--dpr must be a positive number');
  if (!Number.isFinite(o.maxNoiseFrames) || o.maxNoiseFrames < 0 || o.maxNoiseFrames > 1) throw new Error('--max-noise-frames must be a fraction between 0 and 1');
  if (!Number.isFinite(o.maxRatio) || o.maxRatio < 0) throw new Error('--max-ratio must be a finite number >= 0');
  if (o.pages.length === 0) throw new Error('--pages must list at least one path');
  if (o.widths.length === 0 || o.widths.some((w) => !Number.isInteger(w) || w <= 0)) throw new Error('--widths must be positive integers, e.g. 1440,810,390');
  return o;
}
