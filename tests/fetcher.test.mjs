import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeGet } from '../scripts/lib/fetcher.mjs'

const ok = (body = 'hi') => ({ ok: true, status: 200, text: async () => body, arrayBuffer: async () => new TextEncoder().encode(body).buffer })
const bad = (status) => ({ ok: false, status, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) })
const setup = (fetchImpl, extra = {}) => {
  const sleeps = []
  const missing = []
  const get = makeGet({ fetchImpl, missing, sleep: async (ms) => { sleeps.push(ms) }, backoffMs: 100, ...extra })
  return { get, sleeps, missing }
}

test('get retries a failing fetch and succeeds on the third attempt, backing off exponentially', async () => {
  let n = 0
  const { get, sleeps, missing } = setup(async () => { if (++n < 3) throw new Error('boom'); return ok('data') })
  assert.equal(await get('https://x/a', { text: true }), 'data')
  assert.equal(n, 3)
  assert.deepEqual(sleeps, [100, 200])
  assert.deepEqual(missing, [])
})

test('get gives up after exactly 3 attempts, returns null and records the url', async () => {
  let n = 0
  const { get, sleeps, missing } = setup(async () => { n++; return bad(503) })
  assert.equal(await get('https://x/b'), null)
  assert.equal(n, 3)
  assert.deepEqual(sleeps, [100, 200])
  assert.equal(missing.length, 1)
  assert.match(missing[0], /https:\/\/x\/b.*HTTP 503/)
})

test('get passes an AbortSignal built with a 30s timeout by default on every attempt', async () => {
  const realTimeout = AbortSignal.timeout
  const asked = []
  AbortSignal.timeout = (ms) => { asked.push(ms); return realTimeout.call(AbortSignal, ms) }
  try {
    const signals = []
    const { get } = setup(async (_u, init) => { signals.push(init.signal); return ok() })
    await get('https://x/c')
    assert.ok(signals[0] instanceof AbortSignal)
    assert.deepEqual(asked, [30000])
  } finally { AbortSignal.timeout = realTimeout }
})

test('get aborts a hanging fetch at the timeout and retries it', async () => {
  let n = 0
  const hang = (_u, init) => new Promise((resolve, reject) => {
    n++
    if (!init?.signal) return setTimeout(() => resolve(ok('late')), 150)
    init.signal.addEventListener('abort', () => reject(init.signal.reason))
  })
  const { get, missing } = setup(hang, { timeoutMs: 20 })
  assert.equal(await get('https://x/e', { text: true }), null)
  assert.equal(n, 3)
  assert.equal(missing.length, 1)
})

test('get with allowError returns the body of a non-2xx response without retrying', async () => {
  let n = 0
  const { get } = setup(async () => { n++; return { ...bad(404), text: async () => 'nf' } })
  assert.equal(await get('https://x/404', { text: true, allowError: true }), 'nf')
  assert.equal(n, 1)
})
