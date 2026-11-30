import test from 'node:test'
import assert from 'node:assert/strict'
import { collectImageUrls } from '../scripts/lib/collect.mjs'

const FUC = 'https://framerusercontent.com'
const none = { html: [], modules: [], cmsBlobs: [], runtimeUrls: [], assetUrls: [] }
const collect = (over) => [...collectImageUrls({ ...none, ...over })].sort()

test('collects queried variants from HTML, decoding &amp;', () => {
  assert.deepEqual(collect({ html: [`<img srcset="${FUC}/images/h.jpg?scale-down-to=512&amp;width=9 512w">`] }),
    [`${FUC}/images/h.jpg?scale-down-to=512&width=9`])
})
test('collects variants from module sources', () => {
  assert.deepEqual(collect({ modules: [`const a="${FUC}/images/m.png?width=3"`] }), [`${FUC}/images/m.png?width=3`])
})
test('collects variants from CMS blobs', () => {
  assert.deepEqual(collect({ cmsBlobs: [`x ${FUC}/images/c.png?lossless=1&width=4 4w,${FUC}/images/c.png?width=4 4w`] }),
    [`${FUC}/images/c.png?lossless=1&width=4`, `${FUC}/images/c.png?width=4`])
})
test('keeps the query on runtime-captured images and ignores other runtime URLs', () => {
  assert.deepEqual(collect({ runtimeUrls: [`${FUC}/images/r.png?scale-down-to=1024&width=5`, `${FUC}/cms/x.framercms?range=0-9`, `${FUC}/modules/m.js`] }),
    [`${FUC}/images/r.png?scale-down-to=1024&width=5`])
})
test('adds the bare file for an image path seen only in an unrecognised form', () => {
  assert.deepEqual(collect({ assetUrls: [`${FUC}/images/odd.png`, `${FUC}/assets/z.svg`] }), [`${FUC}/images/odd.png`])
})
test('does not add a bare file for a path already covered by a variant', () => {
  assert.deepEqual(collect({ html: [`${FUC}/images/h.jpg?width=9`], assetUrls: [`${FUC}/images/h.jpg`] }), [`${FUC}/images/h.jpg?width=9`])
})
test('merges all sources into one set without duplicates', () => {
  const u = `${FUC}/images/s.png?width=1`
  assert.deepEqual(collect({ html: [u], modules: [u], cmsBlobs: [u], runtimeUrls: [u] }), [u])
})
