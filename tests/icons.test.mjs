import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseIconLibraries, scanIconSelections, requiredIconUrls, findUnmappedIcons, assertIconsMapped } from '../scripts/lib/icons.mjs'
import { buildImportMap } from '../scripts/lib/importmap.mjs'

// Minified shape of Framer's icon components: a name list, a base URL, then a computed dynamic import with a pinned version.
const LIB = [
  'O=`Acorn.House.List.X.Users`.split(`.`),ke=`https://framer.com/m/phosphor-icons/`,je=1;',
  'async function te(){try{let e=await import(`${ke}${v}.js@0.0.57`)}catch{}}',
  'A=`Home.ArrowLeft.X.Zoom`.split(`.`),Le=`https://framer.com/m/iconoir-icons/`,Re=2;',
  'async function y(){try{let e=await import(`${Le}${h}.js@0.0.11`)}catch{}}',
].join('')
const NAV = 'Z({Dke47A5JM:{onClick:I},TNBfBZ6do:{iconSelection:`X`,onClick:L}},b,T)'

test('parseIconLibraries reads base, version and names for each library', () => {
  const libs = parseIconLibraries([LIB])
  assert.deepEqual(libs.map((l) => [l.base, l.version]), [
    ['https://framer.com/m/phosphor-icons/', '0.0.57'],
    ['https://framer.com/m/iconoir-icons/', '0.0.11'],
  ])
  assert.ok(libs[0].names.has('House') && !libs[0].names.has('ArrowLeft'))
  assert.ok(libs[1].names.has('ArrowLeft') && !libs[1].names.has('House'))
})

test('parseIconLibraries throws when a library has no pinned import version', () => {
  assert.throws(() => parseIconLibraries(['O=`A.B`.split(`.`),ke=`https://framer.com/m/phosphor-icons/`;']), /version/i)
})

test('scanIconSelections finds literals in every quote style, JSON keys and sibling props', () => {
  const got = scanIconSelections([
    NAV, 'a={iconSelection:"Users"}', "b={iconSelection:'List'}", '{"iconSelection":"House"}', 'c={selectedIcon:`Acorn`}',
    'd={iconSelection:o,iconSelection:`Home${x}`}',
  ])
  assert.deepEqual([...got].sort(), ['Acorn', 'House', 'List', 'Users', 'X'].sort())
})

test('requiredIconUrls maps a name to every library that lists it, with that library version', () => {
  const { urls, unknown } = requiredIconUrls([LIB, NAV])
  assert.deepEqual(urls.sort(), [
    'https://framer.com/m/iconoir-icons/X.js@0.0.11',
    'https://framer.com/m/phosphor-icons/X.js@0.0.57',
  ])
  assert.deepEqual(unknown, [])
})

test('requiredIconUrls reports a literal that no library lists as unknown', () => {
  const { urls, unknown } = requiredIconUrls([LIB, 'x={iconSelection:`Nope`}'])
  assert.deepEqual(urls, [])
  assert.deepEqual(unknown, ['Nope'])
})

test('findUnmappedIcons is empty when every required icon has an import-map entry', () => {
  const { urls } = requiredIconUrls([LIB, NAV])
  assert.deepEqual(findUnmappedIcons([LIB, NAV], buildImportMap(urls)), [])
})

test('assertIconsMapped FAILS naming the icon when the map lacks it', () => {
  const map = buildImportMap(['https://framer.com/m/phosphor-icons/House.js@0.0.57'])
  assert.throws(() => assertIconsMapped([LIB, NAV], map), /phosphor-icons\/X\.js@0\.0\.57/)
})

test('assertIconsMapped FAILS on a literal icon name that no library lists', () => {
  assert.throws(() => assertIconsMapped([LIB, 'x={iconSelection:`Nope`}'], buildImportMap([])), /Nope/)
})

test('assertIconsMapped passes when everything is mapped', () => {
  const { urls } = requiredIconUrls([LIB, NAV])
  assert.doesNotThrow(() => assertIconsMapped([LIB, NAV], buildImportMap(urls)))
})
