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

// Browser-side init script: same algorithm, seeds Math.random.
export function prngInitScript(seed) {
  return `(() => {
  const seed0 = ${seed >>> 0};
  let a = seed0;
  window.__seedRandom = (s) => { a = s >>> 0; };
  // Back/forward navigation remounts components; restart the sequence at that exact instant so
  // the remount's draws do not depend on how many draws happened beforehand.
  if (window.addEventListener) window.addEventListener('popstate', () => { a = seed0; }, true);
  Math.random = function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})()`;
}
