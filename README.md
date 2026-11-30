# portfolio-2026

A static mirror of the Framer-hosted portfolio at https://www.apurvray.com, served from GitHub Pages. The mirrored output lives in `site/`, and every asset Framer would normally serve is vendored under `site/_ext/<host>/<path>`.

## Re-mirror

> **Warning: re-mirroring only works while the Framer site is still live and is the origin.** After the DNS cutover, `www.apurvray.com` serves this mirror, not Framer. `npm run mirror` now refuses to mirror a mirror: it aborts if any fetched page already contains the fetch shim or an import map. Once Framer is cancelled, `site/` can no longer be regenerated, so treat the committed `site/` as the source of truth and edit it by hand.

```sh
npm run mirror
```

Runs `scripts/mirror.mjs`: downloads the live pages, module closure, icons, images and CMS data, rewrites them to local paths, and writes the result to `site/`. It builds into a temporary directory and swaps it into `site/` only on success, so a failed run leaves the current `site/` untouched. It exits non-zero, and keeps `site/`, if any download fails, if modules, images or CMS come back empty, if an icon used by a module has no import-map entry, or if the source is already a mirror. Downloads time out after 30 s and are retried up to 3 times with backoff. It also writes `site/.nojekyll`.

## Compare against the live site

```sh
npm run compare -- --a https://www.apurvray.com --b http://localhost:4173 --video
```

Runs `scripts/compare.mjs`: loads both origins at 1440, 810 and 390 px, compares frames and hydration, and with `--video` records side-by-side videos. `--a` is the reference, `--b` the mirror. Serve `site/` locally first:

```sh
npx --yes http-server site -p 4173 -s -e html
```

## Editing text by hand

Copy lives in two places per page, so search both:

1. the page HTML under `site/` (e.g. `site/portfolio/zipline.html`);
2. the page's `.mjs` module under `site/_ext/framerusercontent.com/`.

Edits made only in the HTML get overwritten by hydration. Note that `npm run mirror` regenerates `site/` and discards manual edits.

## Custom domain

Enable Pages with the workflow build type first (once per repository):

```sh
gh api -X POST repos/<owner>/portfolio-2026/pages -f build_type=workflow
```

Then set the domain through the API. Do not add a `CNAME` file; the workflow deploy ignores it.

```sh
gh api -X PUT repos/<owner>/portfolio-2026/pages -f cname=www.apurvray.com
```

For staging, use `mirror.apurvray.com` as the `cname` value.

### DNS

| Purpose | Type | Name | Value |
|---|---|---|---|
| Staging | CNAME | `mirror` | `<owner>.github.io` |
| Production | CNAME | `www` | `<owner>.github.io` |
| Apex | A | `@` | `185.199.108.153` |
| Apex | A | `@` | `185.199.109.153` |
| Apex | A | `@` | `185.199.110.153` |
| Apex | A | `@` | `185.199.111.153` |

Once the certificate is issued, enable **Enforce HTTPS** in the repository's Pages settings.

## Cutover

Cancel Framer only after production has been verified: run `npm run compare -- --a <reference> --b https://www.apurvray.com --video` against the production domain and confirm exit 0.
