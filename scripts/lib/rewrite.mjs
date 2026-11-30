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

// Image variants: Framer serves a resized image for each query (?scale-down-to=512&width=..), so each
// (image, query) pair is its own local file. The query moves into the filename, ahead of the extension:
//   images/H.png?scale-down-to=512&width=9  ->  images/H~scale-down-to-512_width-9.png
// The transform preserves byte length, which the .framercms rewrite relies on (range offsets).
const QUERY_LITERAL = /^[A-Za-z0-9=&._-]+$/

export function variantFile(file, query) {
  if (/[%+, #]/.test(query)) throw new Error(`variantFile: unsafe query ${JSON.stringify(query)} for ${file}`)
  const [, stem, ext = ''] = /^(.*?)(\.[A-Za-z0-9]+)?$/.exec(file)
  return `${stem}~${query.replace(/=/g, '-').replace(/[^A-Za-z0-9._%-]/g, '_')}${ext}`
}

export function imagePathFor(url) {
  const base = localPathFor(url)
  if (!base || !base.startsWith(`${LOCAL_ROOT}/framerusercontent.com/images/`)) return base
  const query = new URL(url.replace(/&amp;/g, '&')).search.slice(1)
  if (!QUERY_LITERAL.test(query)) return base
  const cut = base.lastIndexOf('/') + 1
  return base.slice(0, cut) + variantFile(base.slice(cut), query)
}

const mapUrls = (text, re, prefix = '', pathFor = localPathFor) => text.replace(re, (m) => {
  const p = pathFor(m)
  return p ? prefix + p : m
})

export const rewriteJs = (js) => mapUrls(js, JS_URL_RE, '', imagePathFor)

// Every images/ URL in a text, as {index, end, stem, ext, query}. A query followed by "${", "%", "+", "#" or "," is not a literal.
const IMG_RE = /https:\/\/framerusercontent\.com\/images\/([A-Za-z0-9_-]+)(\.[A-Za-z0-9]+)(?:\?([A-Za-z0-9=&._-]+))?/g
export function* imageMatches(text) {
  for (const m of text.matchAll(IMG_RE)) {
    const after = m.index + m[0].length
    const hasQuery = m[3] !== undefined
    const literal = hasQuery && !/^(?:\$\{|[%+#,])/.test(text.slice(after, after + 2))
    yield { index: m.index, end: hasQuery && !literal ? after - m[3].length - 1 : after, stem: m[1], ext: m[2], query: literal ? m[3] : '' }
  }
}

const CMS_PREFIX = /https:\/\/framerusercontent\.com\/(?=(?:images|assets)\/)/g
const LOCAL_PREFIX = '/./_ext/framerusercontent.com/'
// CMS files are addressed by byte offsets, so image/asset URLs must be rewritten at identical length:
// "https://framerusercontent.com/" (30 bytes) -> "/./_ext/framerusercontent.com/" (30 bytes; browsers drop the "/./").
export function rewriteCms(buf, { variant = variantFile } = {}) {
  const text = buf.toString('latin1')
  let out = ''
  let last = 0
  for (const { index, end, stem, ext, query } of imageMatches(text)) {
    out += text.slice(last, index).replace(CMS_PREFIX, LOCAL_PREFIX)
    out += LOCAL_PREFIX + 'images/' + (query ? variant(stem + ext, query) : stem + ext)
    last = end
  }
  out += text.slice(last).replace(CMS_PREFIX, LOCAL_PREFIX)
  const result = Buffer.from(out, 'latin1')
  if (result.length !== buf.length) throw new Error('cms rewrite changed length')
  return result
}

const STRIP_PATTERNS = [
  /<script\b[^>]*\bsrc="https:\/\/events\.framer\.com\/[^"]*"[^>]*>\s*<\/script>/g,
  /<script>(?:(?!<\/script>)[\s\S])*framer\.com\/edit\/init\.mjs(?:(?!<\/script>)[\s\S])*<\/script>/g,
]
const SCRIPT_RE = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g
const SOCIAL_META_RE = /<meta\b[^>]*\b(?:property="og:image"|name="twitter:image")[^>]*>/g
const CHARSET = '<meta charset="utf-8">'

// GitHub Pages serves 404.html for /portfolio/zipline/ where Framer 308-redirects to /portfolio/zipline.
const TRAILING_SLASH_SCRIPT = '<script data-trailing-slash>(function(l){var p=l.pathname;if(p.length>1&&p.charAt(p.length-1)==="/"){l.replace((p.replace(/\\/+$/,"")||"/")+l.search+l.hash)}})(location)</script>'

export function rewriteHtml(html, { importMap, shimSrc, redirectTrailingSlash = false, strict = false }) {
  if (strict) {
    const n = html.split(CHARSET).length - 1
    if (n !== 1) throw new Error(`rewriteHtml: expected exactly 1 ${CHARSET}, found ${n}`)
  }
  const stripped = STRIP_PATTERNS.reduce((out, re) => out.replace(re, ''), html)
  const social = stripped.replace(SOCIAL_META_RE, (tag) => mapUrls(tag, FUC_URL_RE, ORIGIN))
  const mapAttr = (t) => mapUrls(t, FUC_URL_RE, '', imagePathFor)
  // Script bodies follow the JS rule; everything else (attributes, srcset, style) the attribute rule.
  const parts = []
  let last = 0
  for (const m of social.matchAll(SCRIPT_RE)) {
    parts.push(mapAttr(social.slice(last, m.index)))
    parts.push(mapAttr(m[1]) + rewriteJs(m[2]) + m[3])
    last = m.index + m[0].length
  }
  parts.push(mapAttr(social.slice(last)))
  const out = parts.join('')
  const inject = `<script type="importmap">${JSON.stringify(importMap)}</script><script src="${shimSrc}"></script>`
  const result = out.replace(CHARSET, CHARSET + (redirectTrailingSlash ? TRAILING_SLASH_SCRIPT : '') + inject)
  if (strict && result.split('type="importmap"').length - 1 !== 1) throw new Error('rewriteHtml: importmap not injected exactly once')
  return result
}
