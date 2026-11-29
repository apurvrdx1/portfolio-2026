// Maps remote Framer/Google asset URLs to local paths and strips Framer-only chrome.

export const MIRRORED_HOSTS = ['framerusercontent.com', 'fonts.gstatic.com', 'fonts.googleapis.com']

const LOCAL_ROOT = '/_ext'
const HOST_ALT = MIRRORED_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|')
// A URL runs until whitespace, a quote, a backtick, a closing paren, a backslash or an angle bracket.
const URL_RE = new RegExp(`https://(?:${HOST_ALT})/[^\\s"'\`)\\\\<>]*`, 'g')
const DEFAULT_EXT = { 'fonts.googleapis.com': '.css' }

const safeQuery = (q) => q.replace(/[^A-Za-z0-9=._-]/g, '_')

export function localPathFor(url) {
  let u
  try {
    u = new URL(url.replace(/&amp;/g, '&'))
  } catch {
    return null
  }
  if (!MIRRORED_HOSTS.includes(u.hostname)) return null
  let path = u.pathname
  const query = u.search.slice(1)
  const slash = path.lastIndexOf('/')
  const dot = path.lastIndexOf('.')
  const hasExt = dot > slash
  const base = hasExt ? path.slice(0, dot) : path
  const ext = hasExt ? path.slice(dot) : DEFAULT_EXT[u.hostname] ?? ''
  const suffix = query ? `__${safeQuery(query)}` : ''
  return `${LOCAL_ROOT}/${u.hostname}${base}${suffix}${ext}`
}

export function rewriteText(text) {
  return text.replace(URL_RE, (m) => localPathFor(m) ?? m)
}

const STRIP_PATTERNS = [
  /<script\b[^>]*\bsrc="https:\/\/events\.framer\.com\/[^"]*"[^>]*>\s*<\/script>/g,
  /<script>(?:(?!<\/script>)[\s\S])*framer\.com\/edit\/init\.mjs(?:(?!<\/script>)[\s\S])*<\/script>/g,
  /<div id="__framer-badge-container"[\s\S]*?<\/div>/g,
]

export function stripFramerChrome(html) {
  return STRIP_PATTERNS.reduce((out, re) => out.replace(re, ''), html)
}
