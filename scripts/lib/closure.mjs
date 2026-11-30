import { imageMatches } from './rewrite.mjs'
// Extracts module references and asset URLs from Framer JS/HTML text.

const SPEC = '([^"\'`\\s${}()]+)'
const REFS = [
  new RegExp(String.raw`\bfrom\s*(["'])${SPEC}\1`, 'g'),
  new RegExp(String.raw`\bimport\s*(["'])${SPEC}\1`, 'g'),
  new RegExp('\\bimport\\s*\\(\\s*(["\'`])' + SPEC + '\\1\\s*\\)', 'g'),
]
const KEEP = [/^https:\/\/framerusercontent\.com\//, /^https:\/\/framer\.com\/m\//]

export function extractModuleRefs(js, baseUrl) {
  const out = new Set()
  for (const re of REFS) {
    for (const m of js.matchAll(re)) {
      const spec = m[2]
      let abs
      if (/^\.{0,2}\//.test(spec)) {
        try { abs = new URL(spec, baseUrl).href } catch { continue }
      } else if (KEEP.some((k) => k.test(spec))) abs = spec
      else continue
      out.add(abs)
    }
  }
  return [...out]
}

const ASSET_RE = /https:\/\/framerusercontent\.com\/(?:images|assets|cms|sites)\/[^\s"'`)\\<>?#]*/g

export function extractAssetUrls(text) {
  // No '&amp;' decoding: the match stops at '?', and '&amp;' only occurs after it.
  return [...new Set(text.match(ASSET_RE) ?? [])].filter((u) => !/\/sites\/[^/]+\/(?!searchIndex)/.test(u))
}

// Every image URL as Framer serves it: one entry per distinct (path, query), &amp;-decoded, bare URLs included.
export function extractImageUrls(text) {
  const decoded = text.replace(/&amp;/g, '&')
  return [...new Set([...imageMatches(decoded)].map(({ index, end }) => decoded.slice(index, end)))]
}
