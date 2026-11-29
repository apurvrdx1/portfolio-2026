# portfolio-2026

A static mirror of the Framer-hosted portfolio at https://www.apurvray.com, served from GitHub Pages. The mirrored output lives in `site/`, and every asset Framer would normally serve is vendored under `site/_ext/<host>/<path>`.

## Re-mirror

```sh
npm run mirror
```

Runs `scripts/mirror.mjs`: downloads the live pages, module closure, icons, images and CMS data, rewrites them to local paths, and writes the result to `site/`. It exits non-zero if any download fails.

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

Set the domain through the API. Do not add a `CNAME` file; the workflow deploy ignores it.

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
