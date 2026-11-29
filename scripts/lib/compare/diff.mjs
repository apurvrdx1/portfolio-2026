import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

// Fraction of differing pixels (0..1). Size mismatch counts as fully different.
export function diffRatio(bufA, bufB, { threshold = 0.1, diffOut } = {}) {
  const a = PNG.sync.read(bufA);
  const b = PNG.sync.read(bufB);
  if (a.width !== b.width || a.height !== b.height) return 1;
  const diff = diffOut ? new PNG({ width: a.width, height: a.height }) : null;
  const n = pixelmatch(a.data, b.data, diff ? diff.data : null, a.width, a.height, { threshold });
  if (diffOut && n > 0) diffOut.buffer = PNG.sync.write(diff);
  return n / (a.width * a.height);
}
