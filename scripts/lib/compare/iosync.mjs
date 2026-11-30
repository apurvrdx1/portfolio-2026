// Browser init script. IntersectionObserver callbacks normally arrive whenever Chromium produces
// a frame - in real time, in the MIDDLE of a fake-clock step - so IO-driven "appear" animations
// start at a different fake instant from run to run. This wrapper holds every entry back and
// delivers them only when the harness calls window.__flushIO() at a step boundary.
export function ioSyncInitScript() {
  return `(() => {
  const Real = window.IntersectionObserver;
  if (!Real) return;
  const live = new Set();
  class IntersectionObserver {
    constructor(cb, opts) {
      this._cb = cb; this._queue = [];
      this._io = new Real((entries) => { this._queue.push(...entries); }, opts);
      live.add(this);
    }
    observe(t) { this._io.observe(t); }
    unobserve(t) { this._io.unobserve(t); }
    disconnect() { this._io.disconnect(); this._queue = []; live.delete(this); }
    takeRecords() { const r = [...this._queue, ...this._io.takeRecords()]; this._queue = []; return r; }
    get root() { return this._io.root; }
    get rootMargin() { return this._io.rootMargin; }
    get thresholds() { return this._io.thresholds; }
    _flush() { const e = this.takeRecords(); if (e.length) this._cb.call(this, e, this); }
  }
  window.IntersectionObserver = IntersectionObserver;
  window.__flushIO = () => { for (const o of [...live]) o._flush(); };
})()`;
}
