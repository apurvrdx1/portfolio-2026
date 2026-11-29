import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildImportMap } from '../scripts/lib/importmap.mjs'

test('buildImportMap has prefix, edit stub, and .mjs targets for framer.com/m urls', () => {
  const { imports } = buildImportMap(['https://framer.com/m/phosphor-icons/House.js@0.0.57'])
  assert.equal(imports['https://framerusercontent.com/'], '/_ext/framerusercontent.com/')
  assert.equal(imports['https://framer.com/edit/init.mjs'], '/_ext/stubs/edit-init.mjs')
  assert.equal(imports['https://framer.com/m/phosphor-icons/House.js@0.0.57'], '/_ext/framer.com/m/phosphor-icons/House@0.0.57.mjs')
})

test('buildImportMap ignores non framer.com/m urls and has one exact entry per module', () => {
  const { imports } = buildImportMap(['https://framer.com/m/a/B.js@1', 'https://framer.com/m/a/B.js@1', 'https://fonts.gstatic.com/x', `https://framerusercontent.com/sites/m.mjs`])
  assert.deepEqual(Object.keys(imports).sort(), ['https://framer.com/edit/init.mjs', 'https://framer.com/m/a/B.js@1', 'https://framerusercontent.com/'])
})
