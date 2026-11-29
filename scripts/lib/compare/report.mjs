export function buildReport(results, maxRatio) {
  const pages = results.map(({ path, width, ratios }) => ({
    path, width, frames: ratios.length,
    maxRatio: ratios.reduce((m, r) => Math.max(m, r), 0),
    failingFrames: ratios.flatMap((r, i) => (r > maxRatio ? [i] : [])),
  }));
  return { pages, failed: pages.some((p) => p.failingFrames.length > 0) };
}

// a, b: { icons, pageErrors, canvases, forbidden: string[] }. Returns failures.
export function compareHydration(a, b, { allowForbidden = false } = {}) {
  const f = [];
  if (a.icons !== b.icons) f.push({ check: 'icons', a: a.icons, b: b.icons });
  if (b.pageErrors !== 0) f.push({ check: 'pageErrors', a: a.pageErrors, b: b.pageErrors });
  if (a.canvases !== b.canvases) f.push({ check: 'canvases', a: a.canvases, b: b.canvases });
  if (!allowForbidden && b.forbidden.length !== 0) f.push({ check: 'forbidden', a: a.forbidden.length, b: { count: b.forbidden.length, sample: b.forbidden.slice(0, 5) } });
  return f;
}
