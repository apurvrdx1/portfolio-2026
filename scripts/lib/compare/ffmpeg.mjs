import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

// FFMPEG (explicit path) wins and must exist; otherwise search PATH. Returns null when not found.
export function resolveFfmpeg({ env = process.env, exists = existsSync } = {}) {
  if (env.FFMPEG) return exists(env.FFMPEG) ? env.FFMPEG : null;
  for (const dir of (env.PATH || '').split(delimiter).filter(Boolean)) {
    const p = join(dir, 'ffmpeg');
    if (exists(p)) return p;
  }
  return null;
}
