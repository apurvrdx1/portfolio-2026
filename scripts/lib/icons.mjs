// Static icon discovery. Framer icon components import `https://framer.com/m/<lib>/<Name>.js@<ver>` with a
// computed name at runtime, so a crawl only sees the icons it happened to render. Every literal icon name in
// any module is found here instead, so the mirror can vendor them all and fail the build if one is unmapped.

const LIST_AND_BASE = /(\w+)=`([A-Za-z0-9.]+)`\.split\(`\.`\),(\w+)=`(https:\/\/framer\.com\/m\/[a-z0-9-]+\/)`/g
const SELECTION = /\b["']?(?:iconSelection|iconName|selectedIcon)["']?\s*:\s*(["'`])([A-Za-z0-9]+)\1/g

export function parseIconLibraries(texts) {
  const libs = new Map()
  for (const text of texts) {
    for (const m of text.matchAll(LIST_AND_BASE)) {
      const [, , list, baseVar, base] = m
      if (libs.has(base)) continue
      const ver = new RegExp('import\\(`\\$\\{' + baseVar + '\\}\\$\\{[^}]*\\}\\.js@([0-9][0-9.]*)`\\)').exec(text)
      if (!ver) throw new Error(`icon library ${base}: no pinned import version found`)
      libs.set(base, { base, version: ver[1], names: new Set(list.split('.')) })
    }
  }
  return [...libs.values()]
}

export function scanIconSelections(texts) {
  const names = new Set()
  for (const text of texts) for (const m of text.matchAll(SELECTION)) names.add(m[2])
  return names
}

export function requiredIconUrls(texts) {
  const libs = parseIconLibraries(texts)
  const urls = new Set()
  const unknown = []
  for (const name of scanIconSelections(texts)) {
    const hits = libs.filter((l) => l.names.has(name))
    if (!hits.length) unknown.push(name)
    for (const l of hits) urls.add(`${l.base}${name}.js@${l.version}`)
  }
  return { urls: [...urls], unknown }
}

export function findUnmappedIcons(texts, importMap) {
  const { urls, unknown } = requiredIconUrls(texts)
  return [...urls.filter((u) => !(u in importMap.imports)), ...unknown.map((n) => `${n} (no icon library lists it)`)]
}

export function assertIconsMapped(texts, importMap) {
  const bad = findUnmappedIcons(texts, importMap)
  if (bad.length) throw new Error(`icons used by modules but missing from the import map:\n  ${bad.join('\n  ')}`)
}
