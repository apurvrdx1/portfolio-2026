// Safety guards for the mirror build: refuse to mirror a mirror, refuse empty output, swap the output in atomically.
import { rename, rm } from 'node:fs/promises'

const MIRROR_MARKERS = [/\/_ext\/shims\/fetch-shim\.js/, /<script\b[^>]*\btype=["']importmap["']/i]

export function assertSourceIsNotMirror(htmls) {
  const hits = [...htmls].filter(([, html]) => MIRROR_MARKERS.some((re) => re.test(html))).map(([path]) => path)
  if (hits.length) {
    throw new Error(`source is already a mirror (fetch shim or importmap found in: ${hits.join(', ')}). `
      + 'Re-mirroring only works while the live Framer site is still the origin. Refusing to mirror a mirror.')
  }
}

export function assertNonEmpty(counts) {
  const empty = Object.entries(counts).filter(([, n]) => !(n > 0)).map(([k, n]) => `${k}=${n}`)
  if (empty.length) throw new Error(`mirror produced nothing for: ${empty.join(', ')}. Refusing to replace site/.`)
}

// Replaces `finalDir` with `tmpDir`. The old tree is moved aside first and put back if the swap fails.
export async function swapIntoPlace(tmpDir, finalDir) {
  const old = `${finalDir}.old`
  await rm(old, { recursive: true, force: true })
  let movedOld = false
  try {
    await rename(finalDir, old)
    movedOld = true
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  try {
    await rename(tmpDir, finalDir)
  } catch (e) {
    if (movedOld) await rename(old, finalDir)
    throw e
  }
  await rm(old, { recursive: true, force: true })
}
