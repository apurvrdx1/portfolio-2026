// Mirrors https://www.apurvray.com into site/ (HTML + JS modules + icons + images + CMS).
import { mkdir, writeFile, copyFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { localPathFor, imagePathFor, rewriteCms, rewriteHtml, rewriteJs } from './lib/rewrite.mjs'
import { buildImportMap } from './lib/importmap.mjs'
import { extractModuleRefs, extractAssetUrls, extractImageUrls } from './lib/closure.mjs'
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
  const images = new Set() // every image URL as requested, query included: each variant is its own file
  const scan = (text) => {
    for (const u of extractAssetUrls(text)) assets.add(u)
    for (const u of extractImageUrls(text)) images.add(u)
  }
  for (const h of htmls.values()) {
    for (const u of h.match(HTML_MODULE_RE) ?? []) seeds.add(u)
    scan(h)
  }
  for (const u of runtime) {
    const s = stripQuery(u)
    if (isModule(s)) seeds.add(s)
    else if (/framerusercontent\.com\/images\//.test(s)) images.add(u)
    else if (/framerusercontent\.com\/(assets|cms|sites)\//.test(s)) assets.add(s)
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
      scan(src)
    })
  }

  const mUrls = [...modules.keys()]
  const icons = mUrls.filter((u) => u.startsWith('https://framer.com/m/'))
  const importMap = buildImportMap(icons)
  for (const [u, src] of modules) {
    const p = localPathFor(u)
    if (p && src) await write(p.slice(1), rewriteJs(src))
  }

  // Non-image assets: one file per path, unqueried. CMS files are downloaded whole and scanned for image variants.
  const otherUrls = [...new Set([...assets].map(stripQuery).filter((u) => !isModule(u) && !/\/images\//.test(u)))]
  await pool(otherUrls, 8, async (u) => {
    const data = await get(u)
    if (!data) return
    if (/\.(?:m?js|css|framercms|json)$/.test(u)) scan(data.toString('latin1'))
    const p = localPathFor(u)
    await write(p.slice(1), /\.(?:m?js|css)$/.test(u) ? rewriteJs(data.toString('utf8')) : /\.framercms$/.test(u) ? rewriteCms(data) : data)
  })

  // Images: one file per (path, query). A path seen only in an unrecognised form still gets its bare file.
  const covered = new Set([...images].map(stripQuery))
  for (const u of assets) if (/\/images\//.test(u) && !covered.has(stripQuery(u))) images.add(stripQuery(u))
  const imageUrls = [...images]
  await pool(imageUrls, 8, async (u) => {
    const data = await get(u)
    if (data) await write(imagePathFor(u).slice(1), data)
  })
  const uniq = [...otherUrls, ...imageUrls]

  for (const [path, out] of PAGES) {
    const h = htmls.get(path)
    if (h) await write(out, rewriteHtml(h, { importMap, shimSrc: '/_ext/shims/fetch-shim.js' }))
  }
  await mkdir(join(SITE, '_ext/shims'), { recursive: true })
  await mkdir(join(SITE, '_ext/stubs'), { recursive: true })
  await copyFile(join(ROOT, 'site-src/shims/fetch-shim.js'), join(SITE, '_ext/shims/fetch-shim.js'))
  await copyFile(join(ROOT, 'site-src/stubs/edit-init.mjs'), join(SITE, '_ext/stubs/edit-init.mjs'))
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
