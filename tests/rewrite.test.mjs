import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localPathFor, rewriteText, stripFramerChrome, MIRRORED_HOSTS } from '../scripts/lib/rewrite.mjs'

test('mirrored hosts', () => {
  assert.deepEqual([...MIRRORED_HOSTS].sort(), ['fonts.googleapis.com', 'fonts.gstatic.com', 'framerusercontent.com'])
})

test('localPathFor maps framerusercontent path without query', () => {
  assert.equal(localPathFor('https://framerusercontent.com/sites/abc/react.B4.mjs'), '/_ext/framerusercontent.com/sites/abc/react.B4.mjs')
})

test('localPathFor encodes query before extension', () => {
  assert.equal(localPathFor('https://framerusercontent.com/images/a.png?scale-down-to=512'), '/_ext/framerusercontent.com/images/a__scale-down-to=512.png')
})

test('localPathFor treats &amp; like &', () => {
  assert.equal(
    localPathFor('https://framerusercontent.com/images/a.jpg?scale-down-to=512&amp;width=735'),
    localPathFor('https://framerusercontent.com/images/a.jpg?scale-down-to=512&width=735'))
})

test('query strings map to distinct files', () => {
  const a = localPathFor('https://framerusercontent.com/images/a.jpg?scale-down-to=512&width=735&height=712')
  const b = localPathFor('https://framerusercontent.com/images/a.jpg?width=735&height=712')
  assert.notEqual(a, b)
  assert.match(a, /\.jpg$/); assert.match(b, /\.jpg$/)
})

test('localPathFor maps gstatic fonts', () => {
  assert.equal(localPathFor('https://fonts.gstatic.com/s/inter/v1/x.woff2'), '/_ext/fonts.gstatic.com/s/inter/v1/x.woff2')
})

test('localPathFor gives a css extension to googleapis css', () => {
  assert.match(localPathFor('https://fonts.googleapis.com/css2?family=Inter'), /^\/_ext\/fonts\.googleapis\.com\/css2__family=Inter\.css$/)
})

test('localPathFor returns null for other hosts', () => {
  assert.equal(localPathFor('https://linkedin.com/in/apurvray'), null)
  assert.equal(localPathFor('https://calendar.app.google/4DX'), null)
})

test('rewrites srcset with multiple candidates and no space after comma', () => {
  const src = 'srcset="https://framerusercontent.com/images/H.jpg?scale-down-to=512&amp;width=735 512w,https://framerusercontent.com/images/H.jpg?width=735 735w"'
  assert.equal(rewriteText(src),
    'srcset="/_ext/framerusercontent.com/images/H__scale-down-to=512_width=735.jpg 512w,/_ext/framerusercontent.com/images/H__width=735.jpg 735w"')
})

test('rewrites url() inside inline style', () => {
  assert.equal(rewriteText('<style>@font-face{src:url(https://fonts.gstatic.com/s/inter/v1/x.woff2)}</style>'),
    '<style>@font-face{src:url(/_ext/fonts.gstatic.com/s/inter/v1/x.woff2)}</style>')
})

test('rewrites JS import specifiers', () => {
  assert.equal(rewriteText('import{a}from"https://framerusercontent.com/sites/x/react.B4.mjs";'),
    'import{a}from"/_ext/framerusercontent.com/sites/x/react.B4.mjs";')
})

test('rewriteText leaves other URLs alone', () => {
  const s = '<a href="https://www.linkedin.com/in/apurvray">x</a>'
  assert.equal(rewriteText(s), s)
})

test('stripFramerChrome removes analytics script', () => {
  const out = stripFramerChrome('<body>\t<script async src="https://events.framer.com/script?v=2" data-fid="f5" data-no-nt></script><p>x</p>')
  assert.ok(!out.includes('events.framer.com')); assert.ok(out.includes('<p>x</p>'))
})

test('stripFramerChrome removes editor bar init script', () => {
  const out = stripFramerChrome('<head><script>try{if(localStorage.get("__framer_force_showing_editorbar_since")){const n=document.createElement("link");n.href="https://framer.com/edit/init.mjs";document.head.appendChild(n)}}catch(e){}</script><meta charset="utf-8"></head>')
  assert.ok(!out.includes('framer.com/edit')); assert.ok(out.includes('<meta charset="utf-8">'))
})

test('stripFramerChrome removes badge container', () => {
  const out = stripFramerChrome('<div id="main"></div><div id="__framer-badge-container"><a href="https://framer.com">Made in Framer</a></div><footer></footer>')
  assert.ok(!out.includes('Made in Framer')); assert.ok(out.includes('<footer></footer>'))
})

test('stripFramerChrome keeps calendar link', () => {
  const s = '<a href="https://calendar.app.google/4DXEBxxK4ivd2C2v9">Book</a>'
  assert.equal(stripFramerChrome(s), s)
})
