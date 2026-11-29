import { localPathFor } from './rewrite.mjs'

// Builds the import map that redirects Framer module/icon imports to local files.
export function buildImportMap(moduleUrls) {
  const modules = moduleUrls
    .filter((u) => u.startsWith('https://framer.com/m/'))
    .map((u) => [u, localPathFor(u)])
    .filter(([, p]) => p !== null)
  return {
    imports: {
      'https://framerusercontent.com/': '/_ext/framerusercontent.com/',
      ...Object.fromEntries(modules),
      'https://framer.com/edit/init.mjs': '/_ext/stubs/edit-init.mjs',
    },
  }
}
