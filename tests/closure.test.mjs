import test from 'node:test'
import assert from 'node:assert/strict'
import { extractModuleRefs, extractAssetUrls, extractImageUrls } from '../scripts/lib/closure.mjs'

const BASE = 'https://framerusercontent.com/modules/abc/def/page.js'

test('static from"./x.mjs" resolves against base', () => {
  assert.deepEqual(extractModuleRefs('import{a}from"./x.mjs";', BASE), ['https://framerusercontent.com/modules/abc/def/x.mjs'])
})
test('bare import"…" and import of parent path', () => {
  assert.deepEqual(extractModuleRefs('import"../y.js";', BASE), ['https://framerusercontent.com/modules/abc/y.js'])
})
test('backtick dynamic import without ${', () => {
  assert.deepEqual(extractModuleRefs('const m=import(`./z.mjs`)', BASE), ['https://framerusercontent.com/modules/abc/def/z.mjs'])
})
test('quoted dynamic import', () => {
  assert.deepEqual(extractModuleRefs('import("https://framer.com/m/phosphor-icons/House.js@0.0.57")', BASE), ['https://framer.com/m/phosphor-icons/House.js@0.0.57'])
})
test('template with ${ is ignored', () => {
  assert.deepEqual(extractModuleRefs('import(`https://framer.com/m/phosphor-icons/${n}.js@0.0.57`)', BASE), [])
})
test('absolute framerusercontent and framer.com/m refs', () => {
  const js = 'import{a}from"https://framerusercontent.com/modules/q/r.js";import{b}from"https://framer.com/m/x/Y.js@1.0.0";'
  assert.deepEqual(extractModuleRefs(js, BASE).sort(), ['https://framer.com/m/x/Y.js@1.0.0', 'https://framerusercontent.com/modules/q/r.js'])
})
test('dedupes and ignores other hosts', () => {
  const js = 'import"./a.mjs";import"./a.mjs";import"https://fonts.gstatic.com/x.js"'
  assert.deepEqual(extractModuleRefs(js, BASE), ['https://framerusercontent.com/modules/abc/def/a.mjs'])
})

test('extractAssetUrls decodes &amp; and strips query', () => {
  const t = '<img src="https://framerusercontent.com/images/a.jpg?scale-down-to=512&amp;width=735">'
  assert.deepEqual(extractAssetUrls(t), ['https://framerusercontent.com/images/a.jpg'])
})
test('srcset with two candidates yields one URL', () => {
  const t = 'srcset="https://framerusercontent.com/images/a.jpg?w=512 512w,https://framerusercontent.com/images/a.jpg?w=1024 1024w"'
  assert.deepEqual(extractAssetUrls(t), ['https://framerusercontent.com/images/a.jpg'])
})
test('picks up assets, cms, searchIndex; ignores modules and other hosts', () => {
  const t = '`https://framerusercontent.com/assets/z.woff2` "https://framerusercontent.com/cms/k/w.framercms?range=0-9" "https://framerusercontent.com/sites/7oR8nGjfNAoaInnEApR5Ie/searchIndex-A.json" "https://framerusercontent.com/modules/m.js" "https://example.com/images/a.png"'
  assert.deepEqual(extractAssetUrls(t).sort(), [
    'https://framerusercontent.com/assets/z.woff2',
    'https://framerusercontent.com/cms/k/w.framercms',
    'https://framerusercontent.com/sites/7oR8nGjfNAoaInnEApR5Ie/searchIndex-A.json',
  ])
})
test('sites files other than searchIndex are ignored', () => {
  assert.deepEqual(extractAssetUrls('"https://framerusercontent.com/sites/7oR8nGjfNAoaInnEApR5Ie/chunk.mjs"'), [])
})

test('root-absolute specifier resolves against the base origin', () => {
  assert.deepEqual(extractModuleRefs('import{a}from"/abs/x.mjs";', BASE), ['https://framerusercontent.com/abs/x.mjs'])
})
test('asset URL fragment is stripped', () => {
  assert.deepEqual(extractAssetUrls('"https://framerusercontent.com/images/a.jpg#frag"'), ['https://framerusercontent.com/images/a.jpg'])
})
test("single-quoted static from'./x.mjs'", () => {
  assert.deepEqual(extractModuleRefs("import{a}from'./x.mjs';", BASE), ['https://framerusercontent.com/modules/abc/def/x.mjs'])
})
test("single-quoted bare import'./x.mjs'", () => {
  assert.deepEqual(extractModuleRefs("import'./x.mjs';", BASE), ['https://framerusercontent.com/modules/abc/def/x.mjs'])
})
test("single-quoted dynamic import('./x.mjs')", () => {
  assert.deepEqual(extractModuleRefs("import('./x.mjs')", BASE), ['https://framerusercontent.com/modules/abc/def/x.mjs'])
})

const FUC = 'https://framerusercontent.com'
test('extractImageUrls keeps each queried variant, decodes &amp;, and keeps the bare URL', () => {
  const t = `srcset="${FUC}/images/a.jpg?scale-down-to=512&amp;width=735 512w,${FUC}/images/a.jpg?width=735 735w" x="${FUC}/images/a.jpg"`
  assert.deepEqual(extractImageUrls(t).sort(), [
    `${FUC}/images/a.jpg`,
    `${FUC}/images/a.jpg?scale-down-to=512&width=735`,
    `${FUC}/images/a.jpg?width=735`,
  ])
})
test('extractImageUrls ignores non-images, other hosts and non-literal queries', () => {
  const t = `"${FUC}/assets/z.woff2?x=1" "https://example.com/images/a.png?w=1" "${FUC}/images/b.png?w=\${n}" "${FUC}/modules/m.js"`
  assert.deepEqual(extractImageUrls(t), [`${FUC}/images/b.png`])
})
test('extractImageUrls stops a query at a space (srcset in a cms blob)', () => {
  assert.deepEqual(extractImageUrls(`${FUC}/images/c.png?lossless=1&width=9 9w,${FUC}/images/c.png?width=9 9w`).sort(),
    [`${FUC}/images/c.png?lossless=1&width=9`, `${FUC}/images/c.png?width=9`])
})

test('extractImageUrls dedupes repeated URLs', () => {
  const u = `${FUC}/images/d.png?w=1`
  assert.deepEqual(extractImageUrls(`"${u}" "${u}" ${u}`), [u])
})
test('extractImageUrls treats a query followed by % as non-literal', () => {
  assert.deepEqual(extractImageUrls(`${FUC}/images/a.png?w=1%20x`), [`${FUC}/images/a.png`])
})
