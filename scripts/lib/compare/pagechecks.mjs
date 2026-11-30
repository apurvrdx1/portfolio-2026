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

// Failed sub-resources on B (HTTP status >= 400, or a requestfailed event) fail the hydration check,
// except these benign cases, which are ignored:
//  - net::ERR_ABORTED on any request: the page or browser cancelled it itself (media range requests,
//    in-flight images when a click/back navigation tears the page down). Real failures (refused,
//    DNS, reset, ...) have other error texts and are NOT ignored.
//  - an HTTP error status on the document itself: the /404 page legitimately answers 404.
// failure: { kind: 'http'|'requestfailed', resourceType, status?, error? }
export function isBenignFailure(f) {
  if (f.kind === 'requestfailed') return /ERR_ABORTED/.test(f.error || '');
  if (f.kind === 'http') return f.resourceType === 'document';
  return false;
}
