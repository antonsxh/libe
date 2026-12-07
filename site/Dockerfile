# The website as a small static image, `ghcr.io/antonsxh/libe-site`. release.yml builds it after
# every nightly and stable release, so the download page's snapshot of the update feed already
# names that release (docs/RELEASING.md). The build context is the repository root because the
# screenshots come from docs/media; site/Dockerfile.dockerignore keeps it to what the build reads.
#
#   docker build -f site/Dockerfile -t libe-site .
#   docker run --rm -p 8080:8080 libe-site      # http://localhost:8080
#   docker run --rm -p 8080:8080 -e SITE_URL=https://libe.example.com libe-site
#
# SITE_URL is the public address, for link previews, canonical and hreflang URLs
# (docker-entrypoint.sh); without it those stay relative.

ARG BUN_VERSION=1.4

# Plain files: built once on the build machine's architecture and copied into every image.
FROM --platform=$BUILDPLATFORM oven/bun:${BUN_VERSION} AS build
WORKDIR /repo/site
COPY site/package.json site/bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
	bun install --frozen-lockfile
# Only what `astro build` reads, least often changed first, so an edit to the Caddyfile, the
# entrypoint, the README or og.ts doesn't rebuild the site.
COPY docs/media /repo/docs/media
COPY site/astro.config.mjs site/tsconfig.json ./
COPY site/public ./public
COPY site/src ./src
# The download page snapshots the update feed (src/lib/feed.ts), which no file here keys: a
# new value (release.yml passes the version) rebuilds even when the sources haven't changed.
ARG RELEASE=
# A placeholder origin (src/lib/site.ts) that docker-entrypoint.sh replaces at start. Astro's
# cache (the WebP screenshots) outlives the layer, so a copy edit doesn't re-encode them.
RUN --mount=type=cache,target=/repo/site/node_modules/.astro \
	SITE_URL=https://site-url.libe.invalid bun run build

FROM caddy:2.11-alpine
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
	CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
ENTRYPOINT ["libe-site-entrypoint"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
COPY --chmod=755 site/docker-entrypoint.sh /usr/local/bin/libe-site-entrypoint
COPY site/Caddyfile /etc/caddy/Caddyfile
# Last: it changes with every release.
COPY --from=build /repo/site/dist /opt/libe-site
