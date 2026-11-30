// Decides which image URLs (queries included) the downloader must fetch, from every place they can appear.
import { extractImageUrls } from './closure.mjs'

const stripQuery = (u) => u.split(/[?#]/)[0]
const IMAGE_PATH = /^https:\/\/framerusercontent\.com\/images\//

export function collectImageUrls({ html, modules, cmsBlobs, runtimeUrls, assetUrls }) {
  const images = new Set()
  for (const text of [...html, ...modules, ...cmsBlobs]) for (const u of extractImageUrls(text)) images.add(u)
  for (const u of runtimeUrls) if (IMAGE_PATH.test(u)) images.add(u)
  // A path seen only in an unrecognised form still gets its bare file.
  const covered = new Set([...images].map(stripQuery))
  for (const u of assetUrls) if (IMAGE_PATH.test(u) && !covered.has(stripQuery(u))) images.add(stripQuery(u))
  return images
}
