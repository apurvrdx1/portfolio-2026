# Framer Mirror Implementation Plan (v2 — after Fable plan review)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce `site/` — a self-contained static mirror of https://www.apurvray.com that renders and animates identically to the live Framer site, makes zero requests to Framer hosts, and is served by GitHub Pages at `www.apurvray.com`.

**Architecture:** Framer's published HTML + JS modules are downloaded verbatim. HTML is rewritten (image/asset URLs → local, analytics/editor removed, an import map + fetch shim injected at the top of `<head>`). JS modules are left byte-identical except for image/asset URLs; module and icon imports are redirected by the import map, and CMS `?range=` fetches are served by a fetch shim that slices locally mirrored `.framercms` files. Verification is a clock-controlled, frame-stepped screenshot comparison of live vs mirror at three widths, plus side-by-side videos for human review.

**Tech Stack:** Node 24 (ESM, `node --test`), Playwright (`@playwright/test`, Chromium), `pixelmatch` + `pngjs`, ffmpeg (installed at `/opt/homebrew/bin/ffmpeg`), GitHub Actions Pages deploy.

**Spec:** `docs/superpowers/specs/2026-11-29-framer-mirror-design.md` (non-goal "no CMS" means no CMS *editing UI*; the published site does read Framer CMS data, which must be mirrored).

## Global Constraints

- Live origin: `https://www.apurvray.com` (canonical is `www`; apex 308s to www).
- Site id: `7oR8nGjfNAoaInnEApR5Ie`; CMS collection id: `DTAlOStud`.
- Pages and output files:
  - `/` → `site/index.html`
  - `/portfolio/my-telus-redesign` → `site/portfolio/my-telus-redesign.html`
  - `/portfolio/service-lane-platform-design-system` → `site/portfolio/service-lane-platform-design-system.html`
  - `/portfolio/starbucks-careers-redesign` → `site/portfolio/starbucks-careers-redesign.html`
  - `/portfolio/zipline` → `site/portfolio/zipline.html`
  - `/404` → `site/404.html`
  - also `site/robots.txt`, `site/sitemap.xml` copied from live.
  - **Never** `portfolio/<slug>/index.html`: case-study HTML uses `../#projects` and `./zipline#header`, which break under trailing-slash URLs.
- Local asset root: `site/_ext/<host>/<path>`.
- Hosts that must receive zero requests from the mirror: `framer.com`, `framerusercontent.com`, `events.framer.com`, `framer.website`, `framerstatic.com`.
- Google Fonts (`fonts.gstatic.com`) stays remote. Ruling: Google Fonts is free and independent of Framer; JS classifies fonts by the `https://fonts.gstatic.com/s/` prefix, so rewriting it changes behaviour.
- Images: one local file per image, at the original URL's path **with the query dropped**. Download the unqueried URL (full size). Framer's runtime rebuilds srcset variants with `new URL(src)`; root-relative srcs make it fall back to `src`, which is now full resolution.
- `og:image` / `twitter:image` meta values are rewritten to absolute `https://www.apurvray.com/_ext/...`.
- Comparison widths: desktop 1440×900, tablet 810×1080, phone 390×844. Device scale factor 1, plus one desktop run at DPR 2.
- Commits: conventional commits, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Every new or changed test must be mutation-proven (`mutate` skill).

## Review Focus

- Icons load via computed `import(\`https://framer.com/m/phosphor-icons/${name}.js@0.0.57\`)` and fail silently → the mirror renders without icons. Pinned by the Task 3 hydration check (icon `svg` count equal to live) and the Task 5 zero-Framer-requests check.
- CMS fetches use `?range=a-b` and throw on length mismatch → case studies break on client-side navigation. Pinned by the Task 2 shim tests and the Task 3 flow "home → click each case study".
- `.js@0.0.57` filenames get a non-JS MIME type on Pages → the import map must target local `.mjs` names (Task 1 test).
- A mirror whose JS never hydrates still matches screenshots → Task 3 asserts hydration positively and fails on any `pageerror`.
- Pages adds trailing slashes to directory URLs → `.html` output files (Global Constraints), and a final check against the real Pages deployment in Task 6.

## Task DAG

- T1, T2, T3, T4: independent (disjoint files), run in parallel.
- T5 ← T1, T2.
- T6 ← T3, T4, T5.

---

### Task 1: Rewrite v2 (HTML rewrite, JS rewrite, import map)

**Files:**
- Modify: `scripts/lib/rewrite.mjs`, `tests/rewrite.test.mjs`
- Create: `scripts/lib/importmap.mjs`, `tests/importmap.test.mjs`, `site-src/stubs/edit-init.mjs` (contains only `export {}`)

**Interfaces (Produces):**
- `localPathFor(url: string): string | null` — `https://framerusercontent.com/images/a.jpg?scale-down-to=512&amp;width=735` → `/_ext/framerusercontent.com/images/a.jpg`; any `framerusercontent.com` path; `https://framer.com/m/phosphor-icons/House.js@0.0.57` → `/_ext/framer.com/m/phosphor-icons/House@0.0.57.mjs`; everything else (incl. `fonts.gstatic.com`, `framer.com/edit/...`) → `null`.
- `rewriteHtml(html: string, opts: { importMap: object, shimSrc: string }): string`:
  - every `framerusercontent.com` URL in attributes, srcset and inline `<style>`/`url()` → `localPathFor` (`&amp;` handled);
  - `<meta property="og:image">` / `<meta name="twitter:image">` → `https://www.apurvray.com` + local path;
  - removes the `events.framer.com` script tag and the editor-bar `<script>` mentioning `framer.com/edit/init.mjs`;
  - inserts `<script type="importmap">…</script><script src="${shimSrc}"></script>` immediately after `<meta charset="utf-8">`, before any other script.
  - Inline JSON/JS inside the HTML follows the `rewriteJs` rule, not the attribute rule.
- `rewriteJs(js: string): string` — rewrites only `https://framerusercontent.com/images/…` and `https://framerusercontent.com/assets/…` URLs (any quote: `"`, `'`, backtick). Leaves module URLs, `framer.com/m/…`, `fonts.gstatic.com`, and `/modules/`→`/cms/` base URLs untouched.
- `buildImportMap(moduleUrls: string[]): { imports: Record<string,string> }` (importmap.mjs):
  - prefix entries `"https://framerusercontent.com/": "/_ext/framerusercontent.com/"`;
  - one exact entry per `framer.com/m/…` URL → its `localPathFor`;
  - `"https://framer.com/edit/init.mjs": "/_ext/stubs/edit-init.mjs"`.
- Drop `stripFramerChrome` badge handling (no badge exists) and `fonts.googleapis.com` (never used).

- [ ] **Step 1: Update/write failing tests:**
  - every `localPathFor` mapping above;
  - `rewriteHtml` srcset with `512w,https://…` (no space after the comma) collapses both candidates to the same local path;
  - og:image becomes absolute;
  - the import map + shim are inserted before the first `<script` in the input and after the charset meta;
  - analytics/editor scripts are gone and the calendar link is intact;
  - `rewriteJs` leaves `"https://fonts.gstatic.com/s/inter/x.woff2"` and `import(\`./a.mjs\`)` byte-identical and rewrites `` `https://framerusercontent.com/images/x.png?w=1` `` inside backticks;
  - `buildImportMap` emits a `.mjs` target for `House.js@0.0.57`, plus the edit stub.
- [ ] **Step 2: `npm test` → FAIL for the new cases.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: `npm test` → all PASS. Mutation-prove (`mutate` skill): drop the query strip, drop the head-insertion ordering, widen `rewriteJs` to all hosts, drop the `.mjs` rename — each must go RED.**
- [ ] **Step 5: Commit** `feat: rewrite v2 with import map and js-safe rewriting`

### Task 2: CMS range + asset fetch shim

**Files:**
- Create: `site-src/shims/fetch-shim.js` (classic script, no imports, ES2020, IIFE), `tests/fetch-shim.test.mjs`

**Interfaces (Produces):**
- The script, when loaded, wraps `globalThis.fetch`. For a request URL on `https://framerusercontent.com/`:
  - path `/cms/<x>.framercms` with a `range=a-b` query: fetch `/_ext/framerusercontent.com/cms/<x>.framercms` once (cache the `ArrayBuffer` per path; concurrent callers share one in-flight promise) and resolve a `Response` with bytes `[a, b+1)`, status 200, header `content-length` = `b-a+1`;
  - any other path: fetch `/_ext/framerusercontent.com/<path>` with the query dropped, preserving the init options;
  - every other URL: delegate to the original fetch untouched.
- For testability the file also assigns `globalThis.__mirrorFetchShim = { resolve(url): { localPath, range: [a,b] | null } | null }` when it installs.

- [ ] **Step 1: Failing tests** (load the file with `vm.runInContext`, with a fake `fetch` serving a 36232-byte buffer whose byte i = i % 251):
  - `?range=0-120` returns 121 bytes equal to buffer[0..120];
  - `?range=596-834` returns 239 bytes starting at buffer[596];
  - two concurrent range calls trigger exactly one underlying fetch;
  - `searchIndex-x.json?foo=1` maps to the local path without the query;
  - `https://www.linkedin.com/x` and `https://fonts.gstatic.com/s/a.woff2` pass straight through to the original fetch;
  - a range past the end of the file rejects with an Error (do not silently truncate).
- [ ] **Step 2: Run → FAIL.** **Step 3: Implement.** **Step 4: Run → PASS; mutation-prove (off-by-one in the slice end, cache removed, pass-through inverted).**
- [ ] **Step 5: Commit** `feat: fetch shim serving framer cms ranges locally`

### Task 3: Frame-stepped comparison harness

**Files:**
- Modify: `package.json` (devDependencies `@playwright/test`, `pixelmatch`, `pngjs`; script `"compare": "node scripts/compare.mjs"`)
- Create: `scripts/compare.mjs`, `scripts/lib/compare/*.mjs` (each < 300 lines), `tests/compare.test.mjs`

**Interfaces (Produces):** `node scripts/compare.mjs --a <baseUrlA> --b <baseUrlB> [--pages /,/portfolio/zipline] [--widths 1440,810,390] [--out compare-out] [--video]`. Defaults are all 6 page paths × 3 widths; A=live, B is required.

For each page × width, open A and B in separate contexts:
- `page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })` before navigation;
- an init script seeds `Math.random` with a fixed PRNG (mulberry32, seed 1);
- viewport per Global Constraints.

Timeline, identical on both sides:
1. Wait for load and `document.fonts.ready`.
2. Step the clock in 50 ms increments for 3000 ms (entrance animations), screenshotting the viewport every 100 ms.
3. Scroll by one viewport height at a time to the bottom; after each scroll, step 1500 ms in 50 ms increments, screenshotting every 250 ms.
4. Hover each element matching `a, button, [data-framer-name*="Card" i]` in the viewport, one at a time, step 400 ms, screenshot.
5. Desktop only: click the first case-study link, step 2000 ms, screenshot; go back.

Per frame pair, pixelmatch (threshold 0.1) gives a diff ratio. Write:
- `compare-out/<page>/<width>/frame-XXX-{a,b,diff}.png` only for frames with ratio > 0;
- `compare-out/report.json`: `{ pages: [{ path, width, frames, maxRatio, failingFrames: [...] }], hydration: {...} }`.

Hydration checks per side, compared A vs B:
- count of `svg` inside elements whose `data-framer-component-type` contains "Icon" (fallback: all inline `svg`);
- `pageerror` count (B must be 0);
- number of `canvas` elements with non-blank pixels (read via `toDataURL` length);
- B's requests to the forbidden hosts in Global Constraints (must be 0).

Exit code 1 if any frame ratio > `--max-ratio` (default 0.001) or any hydration check differs.

With `--video`: record each side (`recordVideo`, same viewport), then run `ffmpeg -i a.webm -i b.webm -filter_complex hstack` to `compare-out/<page>/<width>/side-by-side.mp4`.

- [ ] **Step 1: Failing unit tests** for the pure parts:
  - the PRNG is deterministic;
  - the diff-ratio function returns 0 for identical PNG buffers and > 0 when one pixel differs;
  - the report aggregation flags a frame over the threshold;
  - the argument parser applies the defaults.
- [ ] **Step 2: Run → FAIL. Step 3: Implement.**
- [ ] **Step 4: Calibration** — run live-vs-live on `/` at 1440 (`--a https://www.apurvray.com --b https://www.apurvray.com --pages / --widths 1440`). Expected: maxRatio 0 or near 0, exit 0. Record the measured maxRatio. If it is non-zero, find the nondeterminism source and fix it rather than raising the threshold.
- [ ] **Step 5: Mutation-prove the harness end to end:** with B = live plus a Playwright route that injects `<style>svg{display:none}</style>` into HTML responses (exposed as hidden flag `--inject-css-b`), the run must exit 1 and flag the hydration icon count. Also mutation-prove the unit tests.
- [ ] **Step 6: Commit** `feat: frame-stepped live vs mirror comparison harness`

### Task 4: GitHub Pages workflow + README

**Files:**
- Create: `.github/workflows/pages.yml`, `README.md`

- [ ] **Step 1:** Write the workflow: on push to `main` + `workflow_dispatch`; `actions/checkout@v4` → `actions/configure-pages@v5` → `actions/upload-pages-artifact@v3` (`path: site`) → `actions/deploy-pages@v4`; permissions `pages: write`, `id-token: write`.
- [ ] **Step 2:** Validate with `npx --yes @action-validator/cli .github/workflows/pages.yml` or `actionlint` if installed. Expected: no errors.
- [ ] **Step 3:** Write the README:
  - what this is;
  - re-mirror command;
  - compare command;
  - how to hand-edit text (search the HTML **and** the page's `.mjs` module, since both hold copy);
  - custom domain via `gh api -X PUT repos/<owner>/portfolio-2026/pages -f cname=www.apurvray.com` (not a CNAME file);
  - DNS:
    - staging `mirror` CNAME → `<owner>.github.io`;
    - production `www` CNAME → `<owner>.github.io`;
    - apex A records `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`;
    - enforce HTTPS;
  - cancel Framer only after production verification.
- [ ] **Step 4: Commit** `ci: github pages workflow and readme`

### Task 5: Downloader + assembly

**Files:**
- Create: `scripts/mirror.mjs`, `scripts/lib/closure.mjs`, `tests/closure.test.mjs`

**Interfaces:**
- Consumes: `localPathFor`, `rewriteHtml`, `rewriteJs`, `buildImportMap` (Task 1); `site-src/shims/fetch-shim.js` (Task 2), copied to `site/_ext/shims/fetch-shim.js`; `site-src/stubs/edit-init.mjs`, copied to `site/_ext/stubs/edit-init.mjs`.
- Produces: `extractModuleRefs(js: string, baseUrl: string): string[]`. It resolves:
  - static `from"…"` and `import"…"`;
  - dynamic `import("…")` and ``import(`…`)`` without `${`;
  - relative specifiers against `baseUrl`;
  - absolute `https://framerusercontent.com/…` and `https://framer.com/m/…` URLs.
- Produces: `extractAssetUrls(text: string): string[]` — `&amp;`-decoded, query-stripped image/asset/cms/searchIndex URLs on `framerusercontent.com`.
- `node scripts/mirror.mjs` prints `pages=6 modules=N icons=N images=N cms=N missing=0` and exits non-zero on any failed download.

- [ ] **Step 1: Failing tests** for both extractors:
  - backtick dynamic import;
  - `from"./x.mjs"`;
  - template with `${` ignored;
  - `&amp;` decoded;
  - srcset with two candidates yields one URL.
- [ ] **Step 2: Run → FAIL. Step 3: Implement the downloader:**
  1. Raw-fetch each page's HTML.
  2. Seed the module set from HTML script/modulepreload URLs and iterate `extractModuleRefs` to closure.
  3. Collect runtime-only URLs by driving live pages in Playwright at 1440/810/390: load, scroll to the bottom, click home → each case study. Record every `framer.com/m/*`, `framerusercontent.com/{modules,cms,sites,images,assets}` response URL, then add those modules and their closure.
  4. For `.framercms`, download the **unranged** URL.
  5. Write JS through `rewriteJs` and HTML through `rewriteHtml` with `buildImportMap(all framer.com/m URLs)`.
  6. Copy the shim and stub, plus `robots.txt` and `sitemap.xml`.
- [ ] **Step 4: `npm test` PASS; `node scripts/mirror.mjs` → `missing=0`; serve `site/` with `npx --yes http-server site -p 4173 -s` (no clean-URL rewriting, to behave like Pages, with `.html` extension fallback via `-e html`) and confirm `/portfolio/zipline` returns 200.**
- [ ] **Step 5: Commit** `feat: downloader and site assembly` (including `site/`).

### Task 6: Verify, stage, ship

- [ ] **Step 1:** Run `node scripts/compare.mjs --a https://www.apurvray.com --b http://localhost:4173 --video`. Expected: exit 0. Fix the cause of every failing frame or hydration mismatch in Task 1/2/5 code (with a failing test first), re-mirror, re-run.
- [ ] **Step 2:** Create the repo with `gh repo create portfolio-2026 --public --source . --push` (confirmed by the user, public). Enable Pages with build type `workflow`, set the custom domain `mirror.apurvray.com` via API, and give the user the DNS record. Wait for the deploy with `gh run watch`.
- [ ] **Step 3:** Once DNS resolves, run `compare.mjs --b https://mirror.apurvray.com --video`. Expected: exit 0. Give the user the side-by-side videos.
- [ ] **Step 4:** Production cutover is the user's call: switch the custom domain to `www.apurvray.com`, update DNS, re-run compare against production, then cancel Framer.
