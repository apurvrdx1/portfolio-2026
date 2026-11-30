// Drives live pages in Playwright and records every Framer-hosted request URL.
const WIDTHS = [[1440, 900], [810, 1080], [390, 844]]
const SCALES = [1, 2]
// Widths whose nav has a menu button. Opening it renders the "X" variant, which lazy-loads its icon.
const MENU_WIDTHS = [390, 810]
const HOST_RE = /^https:\/\/(?:framer\.com\/m\/|framerusercontent\.com\/(?:modules|cms|sites|images|assets)\/)/

async function scrollBottom(page) {
  for (let y = 0; y < 60; y++) {
    const done = await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight)
      return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
    })
    await page.waitForTimeout(250)
    if (done) break
  }
  await page.waitForLoadState('networkidle').catch(() => {})
}

// Opens then closes the nav menu so the icons it lazy-loads are requested. A no-op when the nav has no icon button.
export async function exerciseMenu(page) {
  const button = page.locator('nav svg').first()
  if (!(await page.locator('nav svg').count())) return false
  await button.click({ timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(800)
  await button.click({ timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(500)
  await page.waitForLoadState('networkidle').catch(() => {})
  return true
}

export async function captureRuntimeUrls(chromium, origin, paths) {
  const urls = new Set()
  const browser = await chromium.launch()
  try {
    for (const [[width, height], deviceScaleFactor] of WIDTHS.flatMap((w) => SCALES.map((d) => [w, d]))) {
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor })
      ctx.on('request', (r) => { if (HOST_RE.test(r.url())) urls.add(r.url()) })
      const page = await ctx.newPage()
      for (const p of paths) {
        await page.goto(origin + p, { waitUntil: 'networkidle' }).catch(() => {})
        await scrollBottom(page)
      }
      await page.goto(origin + '/', { waitUntil: 'networkidle' }).catch(() => {})
      if (MENU_WIDTHS.includes(width)) await exerciseMenu(page)
      const hrefs = await page.$$eval('a[href*="/portfolio/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))])
      for (const h of hrefs) {
        await page.goto(origin + '/', { waitUntil: 'networkidle' }).catch(() => {})
        const link = page.locator(`a[href="${h}"]`).first()
        await link.scrollIntoViewIfNeeded().catch(() => {})
        await link.click({ timeout: 5000 }).catch(() => {})
        await page.waitForLoadState('networkidle').catch(() => {})
        await scrollBottom(page)
      }
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
  return urls
}
