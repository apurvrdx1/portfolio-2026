import { test } from 'node:test'
import assert from 'node:assert/strict'
import { captureRuntimeUrls, exerciseMenu } from '../scripts/lib/capture.mjs'

function fakePage(log, { hasMenu = true } = {}) {
  const loc = (sel) => ({
    count: async () => (sel === 'nav svg' && hasMenu ? 1 : 0),
    first() { return this },
    click: async () => { log.push(`click ${sel}`) },
    scrollIntoViewIfNeeded: async () => {},
  })
  return {
    log,
    locator: loc,
    waitForTimeout: async () => {},
    waitForLoadState: async () => {},
    goto: async (u) => { log.push(`goto ${u}`) },
    evaluate: async () => true,
    $$eval: async () => [],
  }
}

test('exerciseMenu clicks the nav icon to open and again to close, and reports true', async () => {
  const log = []
  assert.equal(await exerciseMenu(fakePage(log)), true)
  assert.deepEqual(log, ['click nav svg', 'click nav svg'])
})

test('exerciseMenu is a no-op when the nav has no icon button (desktop nav)', async () => {
  const log = []
  assert.equal(await exerciseMenu(fakePage(log, { hasMenu: false })), false)
  assert.deepEqual(log, [])
})

test('captureRuntimeUrls opens the menu at 390 and 810 and never at 1440', async () => {
  const widths = []
  const chromium = { launch: async () => ({
    close: async () => {},
    newContext: async ({ viewport }) => ({
      on: () => {},
      close: async () => {},
      newPage: async () => {
        const log = []
        const p = fakePage(log)
        const orig = p.locator
        p.locator = (s) => { const l = orig(s); const c = l.click; l.click = async () => { if (s === 'nav svg') widths.push(viewport.width); return c() }; return l }
        return p
      },
    }),
  }) }
  await captureRuntimeUrls(chromium, 'https://o', ['/'])
  assert.deepEqual([...new Set(widths)].sort((a, b) => a - b), [390, 810])
})
