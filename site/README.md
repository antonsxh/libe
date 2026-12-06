# libe website

A static [Astro](https://astro.build) site (landing page and download page, English and German) that builds to `site/dist`. No backend, no hosting config: serve `dist/` from anywhere.

```sh
cd site
bun install
bun run dev      # http://localhost:4321
bun run build    # → site/dist
bun run check    # astro check
```

## Where things are

- `src/i18n/en.ts` is the copy; `de.ts` is typed against it (a missing key fails `check`). Words follow the app.
- `src/styles/global.css` holds the design tokens, a subset of the app's `tokens.css` under the same names.
- Screenshots come from `docs/media/` (one source with the README).
- `src/lib/releases.ts` turns release data into the installers the download page offers; its tests run with the repository's `bun run test`.

## Release data

The download page ships a **build-time snapshot** of the desktop update feed (`update-feed/stable.json`, `nightly.json`; see [RELEASING.md](../docs/RELEASING.md)). A browser can't read those manifests (GitHub's download redirects send no CORS headers), so the page refreshes the snapshot through GitHub's releases API (`/releases/latest` for Stable, the newest `-nightly.` release for Nightly), which describes the same installers. If the feed can't be read at build time the channel starts empty and the page points at the releases page until the browser has looked it up. Rebuild the site to refresh the snapshot.
