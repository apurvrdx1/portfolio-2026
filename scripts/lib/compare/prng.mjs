export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Math.random is a separate stream per CALLING SCRIPT, not one global sequence. The live site runs
// scripts the mirror strips (analytics, editor) that draw numbers of their own; on a single shared
// stream those draws shift every later consumer (e.g. the dot-grid canvas), so live and mirror
// diverge without any real difference. Keyed per script, each script sees the same sequence on both.

// Normalizes a V8 stack line ("at fn (url:line:col)" or "at url:line:col") to an origin-independent
// key: URL path, without query/hash, without the mirror's /_ext/<host> prefix.
export function callerKey(line) {
  const m = typeof line === 'string' && /(?:\(|at )((?:https?|file):\/\/[^\s()]+?):\d+:\d+\)?\s*$/.exec(line);
  if (!m) return 'unknown';
  let path = m[1].replace(/^[a-z]+:\/\/[^/]*/i, '').replace(/[?#].*$/, '');
  path = path.replace(/^\/_ext\/[^/]+/, '');
  return path || '/';
}

// FNV-1a over the key, mixed with the base seed.
export function streamSeed(base, key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return ((h >>> 0) + Math.imul(base >>> 0, 0x9e3779b1)) >>> 0;
}

// Browser-side init script: mulberry32 stream per calling script; seeds Math.random.
export function prngInitScript(seed) {
  return `(() => {
  const seed0 = ${seed >>> 0};
  const callerKey = ${callerKey.toString()};
  const streamSeed = ${streamSeed.toString()};
  let base = seed0;
  let streams = new Map();
  const reset = (s) => { base = s >>> 0; streams = new Map(); };
  window.__seedRandom = reset;
  // Back/forward navigation remounts components; restart every stream at that exact instant so
  // the remount's draws do not depend on how many draws happened beforehand.
  if (window.addEventListener) window.addEventListener('popstate', () => reset(seed0), true);
  const next = (a) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return [a, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
  };
  Math.random = function () {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 3;
    const line = new Error().stack.split('\\n')[2];
    Error.stackTraceLimit = limit;
    const key = callerKey(line);
    let state = streams.get(key);
    if (state === undefined) state = streamSeed(base, key);
    const [a, v] = next(state);
    streams.set(key, a);
    return v;
  };
})()`;
}
