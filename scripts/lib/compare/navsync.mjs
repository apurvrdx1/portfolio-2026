// After a client-side navigation (click on a route link, history back) the route remounts and the
// page's real-time callbacks (ResizeObserver, MessageChannel/React scheduler, IntersectionObserver)
// run while Playwright's fake clock is inside a runFor(): runFor yields to the real event loop between
// fake timers, so a callback lands at whichever fake instant the race gives it. Measured on live
// after goBack, with one 50 ms step: the hero dot-grid's ResizeObserver fired at performance.now
// 18048 in one session and 18052 in its twin (18035/18034 in another run), which seeds the
// canvas's per-dot startTime and the Math.random stream draw count differently, and the restored
// page's appear animation starts a few ms apart (a ~1 px shift). Stepping the remount window in
// 1 ms steps (a frame, an IO flush and a real-time pause after each) pins those callbacks to a step
// boundary: the same RO instant (18016) and canvas pixels on every session.

export const NAV_SETTLE_MS = 100;

// Advance `ms` of fake time in 1 ms steps through `step`; returns the fake ms advanced.
export async function microStepAfterNav(step, ms = NAV_SETTLE_MS) {
  for (let t = 0; t < ms; t++) await step(1);
  return ms;
}
