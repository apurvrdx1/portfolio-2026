// Noise-aware frame decision. A mask is { width, height, data: Uint8Array(0|1), count }.
export function maskFromRects(width, height, rects) {
  const data = new Uint8Array(width * height);
  for (const { x, y, w, h } of rects) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data[j * width + i] = 1;
  }
  return { width, height, data, count: data.reduce((n, v) => n + v, 0) };
}

// Chebyshev dilation by `radius` (separable: horizontal then vertical window).
export function dilateMask(mask, radius) {
  const { width, height } = mask;
  const grow = (src, len, stride, lines, lineStride) => {
    const out = new Uint8Array(src.length);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStride;
      const pre = new Int32Array(len + 1);
      for (let i = 0; i < len; i++) pre[i + 1] = pre[i] + src[base + i * stride];
      for (let i = 0; i < len; i++) {
        const lo = Math.max(0, i - radius), hi = Math.min(len, i + radius + 1);
        out[base + i * stride] = pre[hi] - pre[lo] > 0 ? 1 : 0;
      }
    }
    return out;
  };
  const h = grow(mask.data, width, 1, height, width);
  const v = grow(h, height, width, width, 1);
  return { width, height, data: v, count: v.reduce((n, x) => n + x, 0) };
}

const contained = (inner, outer) => {
  for (let i = 0; i < inner.data.length; i++) if (inner.data[i] && !outer.data[i]) return false;
  return true;
};

// A frame fails when ratio(A,B) exceeds maxRatio AND the difference is not explainable by the
// A vs A' noise: either it is more than 2x the noise ratio, or it spills outside the noise
// region (dilated by `radius` px). Without a baseline (maskAA null) only maxRatio applies.
export const MAX_BASELINE_RATIO = 0.05;

export function decideFrame({ maskAB, ratioAB, maskAA, ratioAA, maxRatio, radius = 4 }) {
  const hasBaseline = ratioAA !== null && ratioAA !== undefined;
  const noise = hasBaseline && ratioAA > 0;
  // A' that differs from A by more than 5% is not "noise" (e.g. a blank A'): it must not be able to
  // excuse anything, so the frame fails outright.
  if (hasBaseline && ratioAA > MAX_BASELINE_RATIO) return { fail: true, noise, reason: 'baseline unstable' };
  if (ratioAB <= maxRatio) return { fail: false, noise };
  if (!hasBaseline) return { fail: true, noise: false };
  const overNoise = ratioAB > 2 * ratioAA;
  // A missing mask cannot excuse anything: treat it as "outside the noise region".
  const outsideNoise = !maskAA || !maskAB || !contained(maskAB, dilateMask(maskAA, radius));
  const fail = overNoise || outsideNoise;
  // excused: over maxRatio and passed only because of the A vs A' noise baseline.
  return { fail, noise, ...(fail ? {} : { excused: true }) };
}
