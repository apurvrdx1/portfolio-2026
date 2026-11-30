import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assertSourceIsNotMirror, assertNonEmpty, swapIntoPlace } from '../scripts/lib/guards.mjs'

const LIVE = '<html><head><meta charset="utf-8"><script src="https://framerusercontent.com/sites/a/x.mjs"></script></head></html>'
const MIRRORED_SHIM = '<head><meta charset="utf-8"><script src="/_ext/shims/fetch-shim.js"></script></head>'
const MIRRORED_MAP = '<head><meta charset="utf-8"><script type="importmap">{"imports":{}}</script></head>'

test('assertSourceIsNotMirror accepts live Framer HTML', () => {
  assert.doesNotThrow(() => assertSourceIsNotMirror(new Map([['/', LIVE]])))
})

test('assertSourceIsNotMirror aborts when a page carries the fetch shim', () => {
  assert.throws(() => assertSourceIsNotMirror(new Map([['/', LIVE], ['/portfolio/zipline', MIRRORED_SHIM]])), /already a mirror.*\/portfolio\/zipline/s)
})

test('assertSourceIsNotMirror aborts when a page carries an importmap', () => {
  assert.throws(() => assertSourceIsNotMirror(new Map([['/', MIRRORED_MAP]])), /already a mirror/)
})

test('assertNonEmpty accepts positive counts', () => {
  assert.doesNotThrow(() => assertNonEmpty({ pages: 6, modules: 3, images: 2, cms: 1 }))
})

for (const k of ['pages', 'modules', 'images', 'cms']) {
  test(`assertNonEmpty aborts when ${k}=0`, () => {
    assert.throws(() => assertNonEmpty({ pages: 6, modules: 3, images: 2, cms: 1, [k]: 0 }), new RegExp(`${k}=0`))
  })
}

async function fixture(finalFiles) {
  const root = await mkdtemp(join(tmpdir(), 'swap-'))
  const final = join(root, 'site')
  const tmp = join(root, 'site.tmp')
  await mkdir(final); await mkdir(tmp)
  for (const [f, c] of Object.entries(finalFiles)) await writeFile(join(final, f), c)
  await writeFile(join(tmp, 'new.txt'), 'new')
  return { root, final, tmp }
}

test('swapIntoPlace replaces the final dir with the temp dir and leaves no leftovers', async () => {
  const { root, final, tmp } = await fixture({ 'old.txt': 'old' })
  await swapIntoPlace(tmp, final)
  assert.equal(await readFile(join(final, 'new.txt'), 'utf8'), 'new')
  await assert.rejects(access(join(final, 'old.txt')))
  assert.deepEqual((await readdir(root)).sort(), ['site'])
})

test('swapIntoPlace works when no final dir exists yet', async () => {
  const { root, final, tmp } = await fixture({})
  await import('node:fs/promises').then((m) => m.rm(final, { recursive: true }))
  await swapIntoPlace(tmp, final)
  assert.equal(await readFile(join(final, 'new.txt'), 'utf8'), 'new')
})

test('swapIntoPlace restores the previous site when the final rename fails', async () => {
  const { root, final } = await fixture({ 'old.txt': 'old' })
  await assert.rejects(swapIntoPlace(join(root, 'does-not-exist'), final))
  assert.equal(await readFile(join(final, 'old.txt'), 'utf8'), 'old')
})
