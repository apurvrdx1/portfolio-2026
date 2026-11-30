// Downloader fetch with a per-attempt timeout and retries with exponential backoff.
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function makeGet({ fetchImpl = fetch, missing, timeoutMs = 30_000, attempts = 3, backoffMs = 500, sleep = defaultSleep }) {
  return async function get(url, { text = false, allowError = false } = {}) {
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetchImpl(url, { headers: { 'user-agent': 'Mozilla/5.0 mirror' }, signal: AbortSignal.timeout(timeoutMs) })
        if (!res.ok && !allowError) throw new Error(`HTTP ${res.status}`)
        return text ? await res.text() : Buffer.from(await res.arrayBuffer())
      } catch (e) {
        if (i === attempts - 1) { missing.push(`${url} (${e.message})`); return null }
        await sleep(backoffMs * 2 ** i)
      }
    }
  }
}
