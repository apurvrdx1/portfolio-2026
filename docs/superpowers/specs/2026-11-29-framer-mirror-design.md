# Framer → GitHub Pages mirror of apurvray.com

## Intent
Stop paying for Framer while keeping apurvray.com visually identical. Host as static files on GitHub Pages.

## Goals
- Pixel-identical copy of every live page, including animations, hovers and responsive breakpoints.
- Zero runtime requests to framer.com / framerusercontent.com / events.framer.com.
- Served from GitHub Pages on the custom domain apurvray.com.

## Non-goals
- No CMS or editing UI. Content edits after the move are done by hand in the mirrored HTML.
- No analytics (Framer analytics removed; a replacement can be added later).
- No form backend: the site has no forms. Booking uses a Google Calendar link; resume is a Google Doc.

## Anti-goals
- Any visible difference from the live site.
- Hidden dependency on Framer servers that breaks once the subscription ends.

## Pages (from live site, 2026-11-29)
- `/`
- `/portfolio/my-telus-redesign`
- `/portfolio/service-lane-platform-design-system`
- `/portfolio/starbucks-careers-redesign`
- `/portfolio/zipline`
- 404 page

## Approaches considered
1. **Mirror the published output** (chosen): download served HTML and its full asset/module graph, rewrite to local paths. Exact by construction; generated code is hard to edit.
2. **Clean rebuild** (HTML/CSS or Astro, or the earlier Next.js attempt in `~/repos/apurvray-portfolio-clone`): maintainable, but pixel-perfect needs many compare iterations and days of work.
Chosen because the user's goal is cost (leave Framer) plus exact fidelity, not ongoing editability.

## Approach
1. Crawl each page's HTML and recursively collect all referenced assets: images (incl. srcset variants), fonts (framerusercontent + fonts.gstatic), `.mjs` modules and their static/dynamic imports, CSS-embedded URLs.
2. Store under `assets/` mirroring the source host/path; rewrite references to root-relative local paths.
3. Remove `events.framer.com` script, `framer.com/edit/init.mjs`, and any "Made in Framer" badge.
4. Layout for Pages: `index.html`, `portfolio/<slug>/index.html`, `404.html`, `CNAME` (apurvray.com), `.nojekyll`.
5. Verify: Playwright screenshots of live vs local at 1440 / 810 / 390 widths, pixel diff; assert zero network requests to Framer hosts; click-through links, hovers, scroll animations.
6. Publish to a new GitHub repo with Pages enabled. DNS cutover is done by the user after verification.

## Builder's calls
- Crawler tooling (Node + Playwright for capturing runtime-requested assets, in addition to static parsing).
- Whether to keep the Google Fonts requests local (default: localize).

## Open
- GitHub repo: `portfolio-2026`, public (confirmed by user 2026-11-29).
- Framer's runtime JS ends up in the repo; user to check Framer ToS if that matters.
