// Playwright replays its clock log into every new document, and the real-time gap between the
// `install` and `pauseAt` calls of openSide becomes that document's starting performance.now():
// 1 ms on a quiet machine, up to ~14 ms under load, and different in every session. Framer's appear
// animations take their start time from performance.now() but are driven by rAF frames that fire on
// the absolute 16 ms grid, so a session that starts at d ms shows an animation (progress at step n)
// d ms behind another: a 1-2 px shift of a whole section at a fast part of the curve. A and A'
// usually agree only because both live sessions happen to lag alike.
// Fix: before the first real navigation, advance every session by (furthest - own) on a blank
// document. The runFor is logged, so it is replayed into each later document and every session
// then starts on the same performance.now().

// How far each side must be advanced so all of them stand on the furthest one.
export function skewAdvances(readings) {
  if (readings.some((r) => !Number.isFinite(r))) {
    throw new Error(`could not read performance.now from every session: ${JSON.stringify(readings)}`);
  }
  const target = Math.max(...readings);
  return readings.map((r) => target - r);
}

export async function syncClocks(pages) {
  const readings = await Promise.all(pages.map((p) => p.evaluate(() => performance.now())));
  const advances = skewAdvances(readings);
  await Promise.all(pages.map((p, i) => (advances[i] > 0 ? p.clock.runFor(advances[i]) : null)));
  return advances;
}

// Opens a fresh blank document on every page (that is when the replayed gap shows up in
// performance.now) and aligns them. Call once, before the first real navigation.
export async function alignStartClocks(pages) {
  await Promise.all(pages.map((p) => p.goto('about:blank')));
  return syncClocks(pages);
}
