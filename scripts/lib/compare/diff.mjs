import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

// Full diff: ratio of differing pixels, a 0/1 mask of them, and a diff PNG buffer.
// A size mismatch counts as fully different.
export function diffFrame(bufA, bufB, { threshold = 0.1 } = {}) {
  const a = PNG.sync.read(bufA);
  const b = PNG.sync.read(bufB);
  const { width, height } = a;
  if (width !== b.width || height !== b.height) {
    const data = new Uint8Array(width * height).fill(1);
    return { ratio: 1, mask: { width, height, data, count: width * height }, diffPng: null };
  }
  const diff = new PNG({ width, height });
  pixelmatch(a.data, b.data, diff.data, width, height, { threshold, diffColor: [255, 0, 0], aaColor: [255, 255, 0] });
  const data = new Uint8Array(width * height);
  let count = 0;
  for (let i = 0; i < data.length; i++) {
    // pixelmatch paints counted (non-AA) differences with diffColor
    if (diff.data[i * 4] === 255 && diff.data[i * 4 + 1] === 0 && diff.data[i * 4 + 2] === 0) { data[i] = 1; count++; }
  }
  return { ratio: count / (width * height), mask: { width, height, data, count }, diffPng: count > 0 ? PNG.sync.write(diff) : null };
}

export function diffRatio(bufA, bufB, opts) {
  return diffFrame(bufA, bufB, opts).ratio;
}
