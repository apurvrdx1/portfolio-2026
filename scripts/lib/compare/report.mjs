// results: [{ path, width, frames: [{ ratioAB, ratioAA|null, fail, noise }] }]
export function buildReport(results) {
  const pages = results.map(({ path, width, frames }) => {
    const idx = (pred) => frames.flatMap((f, i) => (pred(f) ? [i] : []));
    return {
      path, width, frames: frames.length,
      maxRatio: frames.reduce((m, f) => Math.max(m, f.ratioAB), 0),
      failingFrames: idx((f) => f.fail),
      failingDetail: frames.flatMap((f, i) => (f.fail ? [{ frame: i, ratioAB: f.ratioAB, ratioAA: f.ratioAA }] : [])),
      noiseFrames: idx((f) => f.noise),
      maxNoiseRatio: frames.reduce((m, f) => Math.max(m, f.ratioAA ?? 0), 0),
    };
  });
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
