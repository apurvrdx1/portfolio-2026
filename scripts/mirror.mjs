// Mirrors https://www.apurvray.com into site/ (HTML + JS modules + icons + images + CMS).
import { mkdir, writeFile, copyFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { localPathFor, rewriteHtml, rewriteJs } from './lib/rewrite.mjs'
import { buildImportMap } from './lib/importmap.mjs'
import { extractModuleRefs, extractAssetUrls } from './lib/closure.mjs'
import { captureRuntimeUrls } from './lib/capture.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = join(ROOT, 'site')
const ORIGIN = 'https://www.apurvray.com'
const PAGES = [
  ['/', 'index.html'],
  ['/portfolio/my-telus-redesign', 'portfolio/my-telus-redesign.html'],
  ['/portfolio/service-lane-platform-design-system', 'portfolio/service-lane-platform-design-system.html'],
  ['/portfolio/starbucks-careers-redesign', 'portfolio/starbucks-careers-redesign.html'],
  ['/portfolio/zipline', 'portfolio/zipline.html'],
  ['/404', '404.html'],
]
const HTML_MODULE_RE = /https:\/\/framerusercontent\.com\/(?:modules|sites)\/[^\s"'`<>\\)]*?\.m?js\b/g
const isModule = (u) => /^https:\/\/framer\.com\/m\//.test(u) || /^https:\/\/framerusercontent\.com\/(?:modules|sites)\/.*\.m?js$/.test(u)
const stripQuery = (u) => u.split(/[?#]/)[0]

// Framer calls createEditorBar() on every load; site-src/stubs/edit-init.mjs (bare `export {}`) makes that throw.
const EDIT_STUB = 'export const createEditorBar = () => () => null\nexport {}\n'
const missing = []
async function get(url, { text = false, allowError = false } = {}) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 mirror' } })
      if (!res.ok && !allowError) throw new Error(`HTTP ${res.status}`)
      return text ? await res.text() : Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (i === 2) { missing.push(`${url} (${e.message})`); return null }
    }
  }
}
// CMS files are addressed by byte offsets, so image/asset URLs must be rewritten at identical length:
// "https://framerusercontent.com/" (30 bytes) -> "/./_ext/framerusercontent.com/" (30 bytes; browsers drop the "/./").
const CMS_RE = /https:\/\/framerusercontent\.com\/(?=(?:images|assets)\/)/g
function rewriteCms(buf) {
  const out = Buffer.from(buf.toString('latin1').replace(CMS_RE, '/./_ext/framerusercontent.com/'), 'latin1')
  if (out.length !== buf.length) throw new Error('cms rewrite changed length')
  return out
}
async function pool(items, n, fn) {
  const q = [...items]
  await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = q.shift()) !== undefined;) await fn(x) }))
}
async function write(rel, data) {
  const f = join(SITE, rel)
  await mkdir(dirname(f), { recursive: true })
  await writeFile(f, data)
}

async function main() {
  await rm(SITE, { recursive: true, force: true })
  const htmls = new Map()
  await Promise.all(PAGES.map(async ([path]) => {
    const h = await get(ORIGIN + path, { text: true, allowError: path === '/404' })
    if (h) htmls.set(path, h)
  }))

  const runtime = await captureRuntimeUrls(chromium, ORIGIN, PAGES.map(([p]) => p).filter((p) => p !== '/404'))
  const seeds = new Set()
  const assets = new Set()
  for (const h of htmls.values()) {
    for (const u of h.match(HTML_MODULE_RE) ?? []) seeds.add(u)
    for (const u of extractAssetUrls(h)) assets.add(u)
  }
  for (const u of runtime) {
    const s = stripQuery(u)
    if (isModule(s)) seeds.add(s)
    else if (/framerusercontent\.com\/(images|assets|cms|sites)\//.test(s)) assets.add(s)
  }

  // Module closure.
  const modules = new Map() // url -> source
  let queue = [...seeds]
  while (queue.length) {
    const batch = queue.filter((u) => !modules.has(u))
    queue = []
    await pool(batch, 8, async (u) => {
      if (modules.has(u)) return
      const src = await get(u, { text: true })
      modules.set(u, src ?? '')
      if (!src) return
      for (const r of extractModuleRefs(src, u)) if (!modules.has(r)) queue.push(r)
      for (const a of extractAssetUrls(src)) assets.add(a)
    })
  }

  const mUrls = [...modules.keys()]
  const icons = mUrls.filter((u) => u.startsWith('https://framer.com/m/'))
  const importMap = buildImportMap(icons)
  for (const [u, src] of modules) {
    const p = localPathFor(u)
    if (p && src) await write(p.slice(1), rewriteJs(src))
  }

  // Assets: one file per path, unqueried. CMS files are downloaded whole.
  const assetUrls = [...assets].map(stripQuery).filter((u) => !isModule(u))
  const uniq = [...new Set(assetUrls)]
  await pool(uniq, 8, async (u) => {
    const data = await get(u)
    if (!data) return
    const p = localPathFor(u)
    await write(p.slice(1), /\.(?:m?js|css)$/.test(u) ? rewriteJs(data.toString('utf8')) : /\.framercms$/.test(u) ? rewriteCms(data) : data)
  })

  for (const [path, out] of PAGES) {
    const h = htmls.get(path)
    if (h) await write(out, rewriteHtml(h, { importMap, shimSrc: '/_ext/shims/fetch-shim.js' }))
  }
  await mkdir(join(SITE, '_ext/shims'), { recursive: true })
  await mkdir(join(SITE, '_ext/stubs'), { recursive: true })
  await copyFile(join(ROOT, 'site-src/shims/fetch-shim.js'), join(SITE, '_ext/shims/fetch-shim.js'))
  await writeFile(join(SITE, '_ext/stubs/edit-init.mjs'), EDIT_STUB)
  for (const f of ['robots.txt', 'sitemap.xml']) {
    const d = await get(`${ORIGIN}/${f}`)
    if (d) await write(f, d)
  }

  const count = (re) => uniq.filter((u) => re.test(u)).length
  const nMod = mUrls.length - icons.length
  console.log(`pages=${htmls.size} modules=${nMod} icons=${icons.length} images=${count(/\/images\//)} cms=${count(/\/cms\//)} missing=${missing.length}`)
  if (missing.length) { console.error(missing.join('\n')); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
