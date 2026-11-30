// Pure helpers behind the hydration checks (the page only gathers raw numbers).
export const FORBIDDEN_HOSTS = ['framer.com', 'framerusercontent.com', 'events.framer.com', 'framer.website', 'framerstatic.com'];

export function isForbidden(url) {
  try {
    const host = new URL(url).hostname;
    return FORBIDDEN_HOSTS.some((f) => host === f || host.endsWith('.' + f));
  } catch { return false; }
}

// Icons live in elements whose data-framer-component-type contains "Icon"; fall back to all svgs.
export function pickIconCount({ scoped, all }) {
  return scoped > 0 ? scoped : all;
}

// A canvas counts as painted when its data URL differs in length from a blank canvas of the same
// size. A tainted canvas (toDataURL throws) cannot be read, so it is treated as painted.
export function canvasHasContent({ len, blankLen, tainted }) {
  return tainted || len !== blankLen;
}
