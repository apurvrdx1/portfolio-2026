# Framer Mirror Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce `site/` — a self-contained static mirror of apurvray.com that renders identically to the live Framer site and makes zero requests to Framer hosts — and publish it via GitHub Pages.

**Architecture:** A Node script drives Playwright through each live page at several widths, scrolling and hovering to trigger lazy loads, and records every response from mirrored hosts. A static pass then parses saved HTML/JS/CSS for further URLs (dynamic imports, srcset, `url()`) until closure. A pure rewrite module maps remote URLs to local paths and strips Framer analytics/editor/badge. Playwright tests compare local vs live screenshots and assert no off-site Framer requests.

**Tech Stack:** Node 20+ (ESM), Playwright (`@playwright/test`), `pixelmatch` + `pngjs` for diffs, `serve` (or `npx http-server`) for local hosting, GitHub Actions Pages deploy.

**Spec:** `docs/superpowers/specs/2026-11-29-framer-mirror-design.md`

## Global Constraints

- Pages: `/`, `/portfolio/my-telus-redesign`, `/portfolio/service-lane-platform-design-system`, `/portfolio/starbucks-careers-redesign`, `/portfolio/zipline`, `/404`.
- Live origin: `https://www.apurvray.com`.
- Mirrored hosts: `framerusercontent.com`, `fonts.gstatic.com`, `fonts.googleapis.com`. Stored under `site/_ext/<host>/<path>`.
- Removed: `events.framer.com` script, `framer.com/edit/init.mjs` link/script, `#__framer-badge-container` / "Made in Framer" badge.
- Verification widths: 1440, 810, 390. Visual diff threshold: ≤ 0.1% differing pixels per page/width (animations disabled via `prefers-reduced-motion` + full scroll settle).
- Output layout: `site/index.html`, `site/portfolio/<slug>/index.html`, `site/404.html`, `site/CNAME` = `apurvray.com`, `site/.nojekyll`.
- Commit messages: conventional commits.

## Review Focus

- Dynamic `import()` of modules only reached on interaction (e.g. hover/variant switch, case-study navigation) → must still be mirrored; covered by the static closure pass + Task 3 network test clicking every internal link.
- `srcset` image variants (`?scale-down-to=512` etc.) requested only at a different DPR → crawl at DPR 1 and 2; rewrite must preserve query-distinguished files as distinct local files (Task 2 test `query strings map to distinct files`).
- Client-side navigation between pages (Framer router fetches the next page's module) → Task 3 clicks home → each case study → back and asserts no Framer-host requests.
- Root-relative vs `./` hrefs on nested pages (`/portfolio/x/` loading `./portfolio/y`) → Task 3 asserts every internal link resolves to 200 on the local server.
- Fonts referenced inside CSS `@font-face` in inline `<style>` → rewrite must cover inline CSS (Task 2 test `rewrites url() inside inline style`).

---

### Task 1: Rewrite module

**Files:**
- Create: `package.json`, `.gitignore` (`node_modules`, `test-results`, `.cache`)
- Create: `scripts/lib/rewrite.mjs`
- Test: `tests/rewrite.test.mjs` (run with `node --test`)

**Interfaces:**
- Produces:
  - `MIRRORED_HOSTS: string[]`
  - `localPathFor(url: string): string | null` — `https://framerusercontent.com/images/a.png?scale-down-to=512` → `/_ext/framerusercontent.com/images/a__scale-down-to=512.png`; returns `null` for non-mirrored hosts.
  - `rewriteText(text: string): string` — replaces every mirrored-host absolute URL (in HTML attrs, srcset, JS string literals, CSS `url()`) with `localPathFor`.
  - `stripFramerChrome(html: string): string` — removes the analytics script, editor init link/script, badge container.

- [ ] **Step 1: Write failing tests** — `localPathFor` cases above plus `fonts.gstatic.com/s/inter/v1/x.woff2` → `/_ext/fonts.gstatic.com/s/inter/v1/x.woff2`, `https://linkedin.com/x` → `null`; `query strings map to distinct files` (two scale-down variants → two paths); `rewrites url() inside inline style`; `rewrites srcset with multiple candidates`; `rewrites JS import specifiers`; `stripFramerChrome` removes `events.framer.com/script`, `framer.com/edit/init.mjs`, `__framer-badge-container` and leaves `calendar.app.google` link intact.
- [ ] **Step 2: Run `node --test tests/` — expect FAIL (module missing).**
- [ ] **Step 3: Implement `scripts/lib/rewrite.mjs`.** Regex over `https://(<hosts>)/[^\s"'`)\\,]+`; srcset handled naturally because candidates are comma+space separated (exclude `,` only when followed by whitespace — test pins it).
- [ ] **Step 4: Run tests — expect PASS. Mutation-prove (invoke `mutate` skill) at least the strip and srcset tests.**
- [ ] **Step 5: Commit** `feat: url rewrite and framer chrome stripping`

### Task 2: Crawler

**Files:**
- Create: `scripts/mirror.mjs`, `scripts/lib/closure.mjs`
- Test: `tests/closure.test.mjs`

**Interfaces:**
- Consumes: `localPathFor`, `rewriteText`, `stripFramerChrome`, `MIRRORED_HOSTS`.
- Produces:
  - `extractUrls(text: string): string[]` (closure.mjs) — all mirrored-host absolute URLs plus relative `./x.mjs` imports resolved against a base.
  - `node scripts/mirror.mjs` → writes `site/` per Global Constraints; prints counts `pages=6 assets=N missing=0`; exits non-zero if any asset fetch fails.

- [ ] **Step 1: Failing tests for `extractUrls`** — finds `import("./foo.B1.mjs")` relative to a framerusercontent base; finds URLs in srcset and `url()`; dedupes.
- [ ] **Step 2: Run — FAIL.**
- [ ] **Step 3: Implement.** For each page × width (1440/810/390) × DPR (1,2): Playwright `goto`, scroll to bottom in steps, hover each `a`/button, record responses from mirrored hosts. Save page HTML from raw `fetch` (not the hydrated DOM). Then loop: `extractUrls` over every saved text asset, fetch unseen ones, until no new URLs. Write each text asset through `rewriteText`; HTML additionally through `stripFramerChrome`. Write `CNAME`, `.nojekyll`; `/404` saved as `site/404.html`.
- [ ] **Step 4: Tests PASS; run `node scripts/mirror.mjs` → `missing=0`.**
- [ ] **Step 5: Commit** `feat: playwright crawler with static closure` (commit `site/` too).

### Task 3: Verification suite

**Files:**
- Create: `playwright.config.mjs` (webServer: `npx serve site -l 4173`), `tests/e2e/offline.spec.mjs`, `tests/e2e/visual.spec.mjs`, `tests/e2e/links.spec.mjs`

- [ ] **Step 1: `offline.spec`** — per page, block nothing, collect requests; assert none to `framer.com`, `framerusercontent.com`, `events.framer.com`, `fonts.googleapis.com`, `fonts.gstatic.com`; also assert zero console errors and zero 404 responses. Navigate home → each case-study link via click → back.
- [ ] **Step 2: `visual.spec`** — per page × width: screenshot live and local full-page with `reducedMotion: 'reduce'`, after scrolling to bottom and back; `pixelmatch` ratio ≤ 0.001. Save diffs to `test-results/diff/`.
- [ ] **Step 3: `links.spec`** — every internal `href` on every local page returns 200 from the local server; `#hero` and `#projects` anchors exist.
- [ ] **Step 4: Run `npx playwright test`.** Any failure → fix in Task 1/2 code, re-run mirror, re-test. Mutation-prove `offline.spec` by restoring one framerusercontent URL in `site/index.html` (expect RED).
- [ ] **Step 5: Commit** `test: offline, visual and link verification`

### Task 4: GitHub Pages deploy

**Files:**
- Create: `.github/workflows/pages.yml` (upload `site/` via `actions/upload-pages-artifact`, deploy with `actions/deploy-pages`), `README.md` (how to re-mirror, how to edit, DNS steps)

- [x] **Step 1: Confirmed with user**: repo name `portfolio-2026`, public.
- [ ] **Step 2: `gh repo create portfolio-2026 --public --source . --push`; enable Pages (source: GitHub Actions) via `gh api`.**
- [ ] **Step 3: `gh run watch` the deploy; verify `https://<user>.github.io/portfolio-2026/`** — note: project-page subpath breaks root-relative `/_ext/` paths, so verify with the custom domain set, or temporarily via `CNAME` + DNS. Document in README: DNS A records `185.199.108-111.153`, `www` CNAME → `<user>.github.io`, then enforce HTTPS.
- [ ] **Step 4: Commit** `ci: github pages deployment`. Do not cancel Framer until the user confirms the custom domain serves the mirror.
