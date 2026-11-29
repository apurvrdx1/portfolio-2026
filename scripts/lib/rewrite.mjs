// Maps Framer asset URLs to local paths and rewrites HTML/JS accordingly.

const LOCAL_ROOT = '/_ext'
const ORIGIN = 'https://www.apurvray.com'
// A URL runs until whitespace, a quote, a backtick, a closing paren, a backslash or an angle bracket.
const URL_TAIL = '[^\\s"\'`)\\\\<>]*'
const FUC_URL_RE = new RegExp(`https://framerusercontent\\.com/${URL_TAIL}`, 'g')
const JS_URL_RE = new RegExp(`https://framerusercontent\\.com/(?:images|assets)/${URL_TAIL}`, 'g')

export function localPathFor(url) {
  let u
  try {
    u = new URL(url.replace(/&amp;/g, '&'))
  } catch {
    return null
  }
  if (u.hostname === 'framerusercontent.com') return `${LOCAL_ROOT}/${u.hostname}${u.pathname}`
  if (u.hostname === 'framer.com' && u.pathname.startsWith('/m/')) {
    // House.js@0.0.57 -> House@0.0.57.mjs (a ".js@x" suffix gets a non-JS MIME type on Pages)
    const p = u.pathname.replace(/\.js(@[^/]*)?$/, (_, v = '') => `${v}.mjs`)
    return `${LOCAL_ROOT}/${u.hostname}${p}`
  }
  return null
}

const mapUrls = (text, re, prefix = '') => text.replace(re, (m) => {
  const p = localPathFor(m)
  return p ? prefix + p : m
})

export const rewriteJs = (js) => mapUrls(js, JS_URL_RE)

const STRIP_PATTERNS = [
  /<script\b[^>]*\bsrc="https:\/\/events\.framer\.com\/[^"]*"[^>]*>\s*<\/script>/g,
  /<script>(?:(?!<\/script>)[\s\S])*framer\.com\/edit\/init\.mjs(?:(?!<\/script>)[\s\S])*<\/script>/g,
]
const SCRIPT_RE = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g
const SOCIAL_META_RE = /<meta\b[^>]*\b(?:property="og:image"|name="twitter:image")[^>]*>/g
const CHARSET = '<meta charset="utf-8">'

export function rewriteHtml(html, { importMap, shimSrc }) {
  const stripped = STRIP_PATTERNS.reduce((out, re) => out.replace(re, ''), html)
  const social = stripped.replace(SOCIAL_META_RE, (tag) => mapUrls(tag, FUC_URL_RE, ORIGIN))
  // Script bodies follow the JS rule; everything else (attributes, srcset, style) the attribute rule.
  const parts = []
  let last = 0
  for (const m of social.matchAll(SCRIPT_RE)) {
    parts.push(mapUrls(social.slice(last, m.index), FUC_URL_RE))
    parts.push(mapUrls(m[1], FUC_URL_RE) + rewriteJs(m[2]) + m[3])
    last = m.index + m[0].length
  }
  parts.push(mapUrls(social.slice(last), FUC_URL_RE))
  const out = parts.join('')
  const inject = `<script type="importmap">${JSON.stringify(importMap)}</script><script src="${shimSrc}"></script>`
  return out.replace(CHARSET, CHARSET + inject)
}
