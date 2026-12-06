# The website as a small static image, `ghcr.io/antonsxh/libe-site`. release.yml builds it after
# every nightly and stable release, so the download page's snapshot of the update feed already
# names that release (docs/RELEASING.md). The build context is the repository root because the
# screenshots come from docs/media; site/Dockerfile.dockerignore keeps it to what the build reads.
#
#   docker build -f site/Dockerfile -t libe-site .
#   docker run --rm -p 8080:8080 libe-site      # http://localhost:8080

ARG BUN_VERSION=1.4

# Plain files: built once on the build machine's architecture and copied into every image.
FROM --platform=$BUILDPLATFORM oven/bun:${BUN_VERSION} AS build
WORKDIR /repo/site
COPY site/package.json site/bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
	bun install --frozen-lockfile
COPY docs/media /repo/docs/media
COPY site ./
RUN bun run build

FROM caddy:2.11-alpine
COPY site/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/site/dist /srv
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
	CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
