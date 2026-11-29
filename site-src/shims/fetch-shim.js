(function () {
  'use strict';
  var g = globalThis;
  if (g.__mirrorFetchShim) return;
  var origFetch = g.fetch;
  if (typeof origFetch !== 'function') return;
  var HOST = 'https://framerusercontent.com';
  var LOCAL = '/_ext/framerusercontent.com';
  var cache = new Map();

  function urlOf(input) {
    if (typeof input === 'string') return input;
    if (input && typeof input.url === 'string') return input.url;
    return String(input);
  }

  function resolve(raw) {
    var u;
    try { u = new URL(raw, 'https://x.invalid/'); } catch (e) { return null; }
    if (u.origin !== HOST) return null;
    var m = /^(\d+)-(\d+)$/.exec(u.searchParams.get('range') || '');
    if (m && /^\/cms\/.+\.framercms$/.test(u.pathname)) {
      return { localPath: LOCAL + u.pathname, range: [Number(m[1]), Number(m[2])] };
    }
    return { localPath: LOCAL + u.pathname, range: null };
  }

  function load(path) {
    var p = cache.get(path);
    if (!p) {
      p = origFetch(path).then(function (res) {
        if (!res.ok) throw new Error('fetch-shim: ' + path + ' responded ' + res.status);
        return res.arrayBuffer();
      });
      p.catch(function () { if (cache.get(path) === p) cache.delete(path); });
      cache.set(path, p);
    }
    return p;
  }

  g.fetch = function (input, init) {
    var r = resolve(urlOf(input));
    if (!r) return origFetch.apply(this, arguments);
    if (!r.range) {
      if (init === undefined && input && typeof input === 'object' && typeof input.url === 'string') {
        init = { method: input.method, headers: input.headers, signal: input.signal };
      }
      return origFetch(r.localPath, init);
    }
    var a = r.range[0], b = r.range[1];
    return load(r.localPath).then(function (buf) {
      if (a > b || b >= buf.byteLength) {
        throw new Error('fetch-shim: range ' + a + '-' + b + ' outside ' + r.localPath + ' (' + buf.byteLength + ' bytes)');
      }
      return new Response(buf.slice(a, b + 1), {
        status: 200,
        headers: { 'content-length': String(b - a + 1) }
      });
    });
  };

  g.__mirrorFetchShim = { resolve: resolve };
})();
