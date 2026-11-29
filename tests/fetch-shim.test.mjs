import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../site-src/shims/fetch-shim.js', import.meta.url), 'utf8');
const CMS = 'https://framerusercontent.com/cms/abc/DTAlOStud-indexes-default-0.framercms';
const LOCAL_CMS = '/_ext/framerusercontent.com/cms/abc/DTAlOStud-indexes-default-0.framercms';

const BUF = new Uint8Array(36232);
for (let i = 0; i < BUF.length; i++) BUF[i] = i % 251;

function load() {
  const calls = [];
  const fakeFetch = async (input, init) => {
    const url = typeof input === 'string' ? input : String(input.url ?? input);
    calls.push({ url, init });
    if (url === LOCAL_CMS) {
      await new Promise((r) => setTimeout(r, 5));
      return new Response(BUF.slice(), { status: 200 });
    }
    return new Response('x', { status: 200 });
  };
  const ctx = vm.createContext({ fetch: fakeFetch, Response, URL, setTimeout });
  ctx.globalThis = ctx;
  vm.runInContext(SRC, ctx);
  return { ctx, calls };
}

const bytes = async (res) => new Uint8Array(await res.arrayBuffer());

test('range=0-120 returns 121 bytes equal to buffer[0..120]', async () => {
  const { ctx } = load();
  const res = await ctx.fetch(`${CMS}?range=0-120`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-length'), '121');
  const b = await bytes(res);
  assert.equal(b.length, 121);
  assert.deepEqual([...b], [...BUF.subarray(0, 121)]);
});

test('range=596-834 returns 239 bytes starting at buffer[596]', async () => {
  const { ctx } = load();
  const res = await ctx.fetch(`${CMS}?range=596-834`);
  const b = await bytes(res);
  assert.equal(b.length, 239);
  assert.equal(res.headers.get('content-length'), '239');
  assert.deepEqual([...b], [...BUF.subarray(596, 835)]);
});

test('two concurrent range calls trigger exactly one underlying fetch', async () => {
  const { ctx, calls } = load();
  await Promise.all([ctx.fetch(`${CMS}?range=0-10`), ctx.fetch(`${CMS}?range=20-30`)]);
  assert.equal(calls.filter((c) => c.url === LOCAL_CMS).length, 1);
});

test('later range call reuses the cached buffer', async () => {
  const { ctx, calls } = load();
  await ctx.fetch(`${CMS}?range=0-10`);
  await ctx.fetch(`${CMS}?range=5-15`);
  assert.equal(calls.length, 1);
});

test('non-range asset path maps to local path without the query, keeping init', async () => {
  const { ctx, calls } = load();
  const init = { headers: { accept: 'x' } };
  await ctx.fetch('https://framerusercontent.com/sites/s/searchIndex-x.json?foo=1', init);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/_ext/framerusercontent.com/sites/s/searchIndex-x.json');
  assert.equal(calls[0].init, init);
});

test('other hosts pass straight through untouched', async () => {
  const { ctx, calls } = load();
  const init = { method: 'GET' };
  await ctx.fetch('https://www.linkedin.com/x', init);
  await ctx.fetch('https://fonts.gstatic.com/s/a.woff2');
  assert.equal(calls[0].url, 'https://www.linkedin.com/x');
  assert.equal(calls[0].init, init);
  assert.equal(calls[1].url, 'https://fonts.gstatic.com/s/a.woff2');
});

test('range past end of file rejects instead of truncating', async () => {
  const { ctx } = load();
  await assert.rejects(() => ctx.fetch(`${CMS}?range=36000-36232`), (e) => e.name === 'Error' && /outside/.test(e.message));
  // last valid byte still works
  const res = await ctx.fetch(`${CMS}?range=36231-36231`);
  assert.equal((await bytes(res)).length, 1);
});

test('resolve() exposes mapping, and loading twice does not throw or rewrap', async () => {
  const { ctx, calls } = load();
  const first = ctx.fetch;
  vm.runInContext(SRC, ctx);
  assert.equal(ctx.fetch, first);
  const r = ctx.__mirrorFetchShim.resolve(`${CMS}?range=596-834`);
  assert.deepEqual({ ...r, range: [...r.range] }, { localPath: LOCAL_CMS, range: [596, 834] });
  assert.equal(ctx.__mirrorFetchShim.resolve('https://www.linkedin.com/x'), null);
  assert.equal(calls.length, 0);
});
