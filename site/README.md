# libe website

A static [Astro](https://astro.build) site (landing page and download page, English and German) that builds to `site/dist`. No backend: serve `dist/` from anywhere, or run the image `ghcr.io/antonsxh/libe-site` (see below).

```sh
cd site
bun install
bun run dev      # http://localhost:4321
bun run build    # → site/dist
bun run check    # astro check
```

## Where things are

- `src/i18n/en.ts` is the copy; `de.ts` is typed against it (a missing key fails `check`). Words follow the app.
- `src/styles/global.css` holds the site's own design tokens; the quest colours and the blue accent are the app's (`tokens.css`).
- `src/assets/landscape-*.webp` is the paper landscape (day and night, wide and tall), rendered with Blender by `scripts/landscape.py`; `src/components/Scene.astro` shows it and `Edge.astro` cuts the edges between sections.
- `src/components/Week.astro` is the sample week; its sessions are in `src/lib/week.ts`, and `week.test.ts` checks the sums the copy names.
- Screenshots come from `docs/media/` (one source with the README).
- `public/og.jpg` and `og-de.jpg` are the link preview images; `bun site/scripts/og.ts` (from the repository root) redraws them after the hero title or the landscape changes.
- `src/lib/releases.ts` turns release data into the installers the download page offers; its tests run with the repository's `bun run test`.

## Public address

Canonical, hreflang, Open Graph and JSON-LD want absolute URLs, but the build doesn't know where the site will be served. `SITE_URL=https://libe.example.com bun run build` tells it; without `SITE_URL` those URLs stay relative (fine for browsers, while some link previews then show no image). The image takes `SITE_URL` when it starts (see below).

## Release data

The download page ships a **build-time snapshot** of the desktop update feed (`update-feed/stable.json`, `nightly.json`; see [RELEASING.md](../docs/RELEASING.md)). A browser can't read those manifests (GitHub's download redirects send no CORS headers), so the page refreshes the snapshot through GitHub's releases API (`/releases/latest` for Stable, the newest `-nightly.` release for Nightly), which describes the same installers. If the feed can't be read at build time the channel starts empty and the page points at the releases page until the browser has looked it up. Rebuild the site to refresh the snapshot.

## Image

Every nightly and stable release also publishes `ghcr.io/antonsxh/libe-site` (linux/amd64 + linux/arm64) with the same tags as the server image (`0.2.1-nightly.20261119.42`, `nightly`, `0.2.1`, `stable`, …). It is built after the release, so its download page already names that release. Caddy serves the site on plain HTTP port `8080`; put your TLS proxy in front of it. `SITE_URL` is the address visitors use (only scheme and host); the image writes it into the pages when it starts, so a new value takes effect on restart.

```sh
docker run --rm -p 8080:8080 -e SITE_URL=https://libe.example.com ghcr.io/antonsxh/libe-site:stable
docker build -f site/Dockerfile -t libe-site .   # from the repository root
```
