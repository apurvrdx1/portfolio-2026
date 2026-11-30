import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localPathFor, imagePathFor, variantFile, rewriteCms, rewriteHtml, rewriteJs } from '../scripts/lib/rewrite.mjs'

const FUC = 'https://framerusercontent.com'
const OPTS = { importMap: { imports: { 'https://framer.com/m/x.js@1': '/_ext/framer.com/m/x@1.mjs' } }, shimSrc: '/shim.js' }

test('localPathFor drops query and decodes &amp;', () => {
  assert.equal(localPathFor(`${FUC}/images/a.jpg?scale-down-to=512&amp;width=735`), '/_ext/framerusercontent.com/images/a.jpg')
})

test('localPathFor maps any framerusercontent path', () => {
  assert.equal(localPathFor(`${FUC}/sites/abc/react.B4.mjs`), '/_ext/framerusercontent.com/sites/abc/react.B4.mjs')
  assert.equal(localPathFor(`${FUC}/cms/x.framercms`), '/_ext/framerusercontent.com/cms/x.framercms')
})

test('localPathFor renames phosphor icon modules to .mjs', () => {
  assert.equal(localPathFor('https://framer.com/m/phosphor-icons/House.js@0.0.57'), '/_ext/framer.com/m/phosphor-icons/House@0.0.57.mjs')
})

test('localPathFor returns null for everything else', () => {
  for (const u of ['https://fonts.gstatic.com/s/inter/v1/x.woff2', 'https://framer.com/edit/init.mjs',
    'https://linkedin.com/in/apurvray', 'https://calendar.app.google/4DX', 'not a url'])
    assert.equal(localPathFor(u), null, u)
})

test('rewriteHtml srcset without space after comma keeps each variant as its own file', () => {
  const html = `<img srcset="${FUC}/images/H.jpg?scale-down-to=512&amp;width=735 512w,${FUC}/images/H.jpg?width=735 735w" src="${FUC}/images/H.jpg?width=735">`
  const out = rewriteHtml(html, OPTS)
  assert.ok(out.includes('srcset="/_ext/framerusercontent.com/images/H~scale-down-to-512_width-735.jpg 512w,/_ext/framerusercontent.com/images/H~width-735.jpg 735w"'), out)
  assert.ok(out.includes('src="/_ext/framerusercontent.com/images/H~width-735.jpg"'), out)
})

test('rewriteHtml rewrites url() in inline style but keeps gstatic', () => {
  const out = rewriteHtml(`<style>a{background:url(${FUC}/images/b.png?w=1)}@font-face{src:url(https://fonts.gstatic.com/s/inter/x.woff2)}</style>`, OPTS)
  assert.ok(out.includes('url(/_ext/framerusercontent.com/images/b~w-1.png)'))
  assert.ok(out.includes('url(https://fonts.gstatic.com/s/inter/x.woff2)'))
})

test('rewriteHtml makes og:image and twitter:image absolute', () => {
  const out = rewriteHtml(`<meta property="og:image" content="${FUC}/images/o.png?x=1"><meta name="twitter:image" content="${FUC}/images/t.png">`, OPTS)
  assert.ok(out.includes('content="https://www.apurvray.com/_ext/framerusercontent.com/images/o.png"'))
  assert.ok(out.includes('content="https://www.apurvray.com/_ext/framerusercontent.com/images/t.png"'))
})

test('rewriteHtml inserts importmap then shim right after charset, before any script', () => {
  const out = rewriteHtml('<head><meta charset="utf-8"><script src="x.js"></script></head>', OPTS)
  const charset = out.indexOf('<meta charset="utf-8">')
  const map = out.indexOf('<script type="importmap">')
  const shim = out.indexOf('<script src="/shim.js"></script>')
  const first = out.indexOf('<script src="x.js">')
  assert.ok(charset >= 0 && charset < map && map < shim && shim < first, JSON.stringify({ charset, map, shim, first }))
  const tail = '<script src="/shim.js"></script>'
  assert.equal(out.slice(charset, shim + tail.length), '<meta charset="utf-8"><script type="importmap">' + JSON.stringify(OPTS.importMap) + '</script><script src="/shim.js"></script>')
})

test('rewriteHtml removes analytics and editor scripts, keeps calendar link', () => {
  const html = '<head><meta charset="utf-8"><script>try{const n=document.createElement("link");n.href="https://framer.com/edit/init.mjs"}catch(e){}</script></head><body><script async src="https://events.framer.com/script?v=2" data-fid="f5"></script><a href="https://calendar.app.google/4DX">Book</a></body>'
  const out = rewriteHtml(html, OPTS)
  assert.ok(!out.includes('events.framer.com'))
  assert.ok(!out.includes('framer.com/edit'))
  assert.ok(out.includes('<a href="https://calendar.app.google/4DX">Book</a>'))
})

test('rewriteHtml applies js rules inside script bodies (module URLs untouched)', () => {
  const out = rewriteHtml(`<script type="module">import x from "${FUC}/sites/a/m.mjs";const i="${FUC}/images/p.png?w=2"</script><link rel="modulepreload" href="${FUC}/sites/a/m.mjs">`, OPTS)
  assert.ok(out.includes(`import x from "${FUC}/sites/a/m.mjs"`))
  assert.ok(out.includes('const i="/_ext/framerusercontent.com/images/p~w-2.png"'))
  assert.ok(out.includes('href="/_ext/framerusercontent.com/sites/a/m.mjs"'))
})

test('rewriteJs rewrites images and assets in all quote styles', () => {
  assert.equal(rewriteJs(`a("${FUC}/images/x.png?w=1");b('${FUC}/assets/y.svg');c(\`${FUC}/images/x.png?w=1\`)`),
    'a("/_ext/framerusercontent.com/images/x~w-1.png");b(\'/_ext/framerusercontent.com/assets/y.svg\');c(`/_ext/framerusercontent.com/images/x~w-1.png`)')
})

test('rewriteJs leaves fonts, dynamic imports, module and base URLs byte-identical', () => {
  const s = 'a("https://fonts.gstatic.com/s/inter/x.woff2");import(`./a.mjs`);import("https://framer.com/m/phosphor-icons/House.js@0.0.57");' +
    `m("${FUC}/sites/a/m.mjs");base("${FUC}/sites/a/modules/");cms("${FUC}/sites/a/cms/")`
  assert.equal(rewriteJs(s), s)
})

test('imagePathFor encodes the query into the filename, keeping the extension last', () => {
  assert.equal(imagePathFor(`${FUC}/images/a.jpg?scale-down-to=512&amp;width=735&height=712`),
    '/_ext/framerusercontent.com/images/a~scale-down-to-512_width-735_height-712.jpg')
})

test('imagePathFor without a query equals localPathFor', () => {
  assert.equal(imagePathFor(`${FUC}/images/a.jpg`), localPathFor(`${FUC}/images/a.jpg`))
})

test('imagePathFor gives different queries different files', () => {
  const a = imagePathFor(`${FUC}/images/a.png?scale-down-to=512`)
  const b = imagePathFor(`${FUC}/images/a.png?scale-down-to=1024`)
  const c = imagePathFor(`${FUC}/images/a.png`)
  assert.equal(new Set([a, b, c]).size, 3)
})

test('imagePathFor leaves non-image paths and non-literal queries on the dropped-query rule', () => {
  assert.equal(imagePathFor(`${FUC}/assets/y.svg?x=1`), '/_ext/framerusercontent.com/assets/y.svg')
  assert.equal(imagePathFor(`${FUC}/images/a.png?scale-down-to=\${n}`), '/_ext/framerusercontent.com/images/a.png')
  assert.equal(imagePathFor('https://fonts.gstatic.com/s/x.woff2'), null)
})

test('rewriteJs leaves a non-literal image query on the dropped-query rule', () => {
  assert.equal(rewriteJs(`a("${FUC}/images/x.png?scale-down-to=\${n}")`), 'a("/_ext/framerusercontent.com/images/x.png")')
})

const cms = (s) => Buffer.from(s, 'latin1')
test('rewriteCms is length-preserving and moves image queries into the filename', () => {
  const src = cms(`\x00"${FUC}/images/H.png?scale-down-to=512&lossless=1&width=1943 512w,${FUC}/images/H.png?lossless=1&width=1943 1943w"${FUC}/assets/z.svg\x01`)
  const out = rewriteCms(src)
  assert.equal(out.length, src.length)
  assert.equal(out.toString('latin1'),
    '\x00"/./_ext/framerusercontent.com/images/H~scale-down-to-512_lossless-1_width-1943.png 512w,/./_ext/framerusercontent.com/images/H~lossless-1_width-1943.png 1943w"/./_ext/framerusercontent.com/assets/z.svg\x01')
})

test('rewriteCms agrees with imagePathFor on the file it points at', () => {
  const url = `${FUC}/images/Qw3-x_Y.jpeg?scale-down-to=1024&width=2000&height=2800`
  const out = rewriteCms(cms(`"${url}"`)).toString('latin1')
  assert.equal(out, `"/.${imagePathFor(url)}"`)
})

test('rewriteCms keeps a non-literal image query as-is and keeps the length', () => {
  const src = cms(`"${FUC}/images/H.png?scale-down-to=\${n}" ${FUC}/images/G.png?w=%20x`)
  const out = rewriteCms(src)
  assert.equal(out.length, src.length)
  assert.equal(out.toString('latin1'),
    '"/./_ext/framerusercontent.com/images/H.png?scale-down-to=${n}" /./_ext/framerusercontent.com/images/G.png?w=%20x')
})

test('rewriteCms rewrites an assets URL sitting between two image matches', () => {
  const src = cms(`${FUC}/images/A.png?w=1 ${FUC}/assets/z.svg ${FUC}/images/B.png?w=2`)
  assert.equal(rewriteCms(src).toString('latin1'),
    '/./_ext/framerusercontent.com/images/A~w-1.png /./_ext/framerusercontent.com/assets/z.svg /./_ext/framerusercontent.com/images/B~w-2.png')
})

test('rewriteCms throws when the per-image filename mapper changes the length', () => {
  const src = cms(`"${FUC}/images/H.png?w=1"`)
  assert.throws(() => rewriteCms(src, { variant: (file, q) => variantFile(file, q) + 'x' }), /changed length/)
})

test('variantFile throws on a query that would not survive as a filename', () => {
  for (const q of ['w=1%20x', 'a+b', 'a,b', 'a b', 'a#b'])
    assert.throws(() => variantFile('a.png', q), /unsafe/, q)
  assert.equal(variantFile('a.png', 'w=1&h=2'), 'a~w-1_h-2.png')
})

// --- trailing-slash redirect (404.html only) and charset assertion ---
import vm from 'node:vm'
const SLASH_OPTS = { ...OPTS, redirectTrailingSlash: true }
const HEAD = '<head><meta charset="utf-8"><script src="x.js"></script></head>'

function runRedirect(html, pathname, search = '', hash = '') {
  const m = /<script data-trailing-slash>([\s\S]*?)<\/script>/.exec(html)
  assert.ok(m, 'redirect script present')
  const calls = []
  vm.runInNewContext(m[1], { location: { pathname, search, hash, replace: (u) => calls.push(u) } })
  return calls
}

test('redirectTrailingSlash injects the script right after charset, before importmap and any other script', () => {
  const out = rewriteHtml(HEAD, SLASH_OPTS)
  const i = out.indexOf('<script data-trailing-slash>')
  assert.ok(i > out.indexOf('<meta charset="utf-8">'))
  assert.ok(i < out.indexOf('<script type="importmap">'))
  assert.ok(i < out.indexOf('<script src="x.js">'))
})

test('trailing-slash script replaces to the slashless path, keeping search and hash', () => {
  const out = rewriteHtml(HEAD, SLASH_OPTS)
  assert.deepEqual(runRedirect(out, '/portfolio/zipline/', '?a=1', '#header'), ['/portfolio/zipline?a=1#header'])
  assert.deepEqual(runRedirect(out, '/a/b//'), ['/a/b'])
})

test('trailing-slash script leaves "/" and slashless paths alone', () => {
  const out = rewriteHtml(HEAD, SLASH_OPTS)
  assert.deepEqual(runRedirect(out, '/'), [])
  assert.deepEqual(runRedirect(out, '/portfolio/zipline'), [])
  assert.deepEqual(runRedirect(out, '/nope.html'), [])
})

test('trailing-slash script is absent unless requested', () => {
  assert.ok(!rewriteHtml(HEAD, OPTS).includes('data-trailing-slash'))
})

test('rewriteHtml with strict throws unless the charset meta appears exactly once', () => {
  assert.throws(() => rewriteHtml('<head><script></script></head>', { ...OPTS, strict: true }), /charset.*0/)
  assert.throws(() => rewriteHtml('<meta charset="utf-8"><meta charset="utf-8">', { ...OPTS, strict: true }), /charset.*2/)
  const out = rewriteHtml(HEAD, { ...OPTS, strict: true })
  assert.equal(out.split('type="importmap"').length - 1, 1)
})

test('rewriteHtml with strict throws when the input already carries an importmap (mirror of a mirror)', () => {
  const html = '<meta charset="utf-8"><script type="importmap">{"imports":{}}</script>'
  assert.throws(() => rewriteHtml(html, { ...OPTS, strict: true }), /importmap/)
})
