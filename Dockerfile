# Layer caching: dependency installs depend only on the dependency manifest, not on the source,
# the version or the npm scripts, so a code change or a release (which rewrites `version` in
# package.json) reuses the installed node_modules. Each stage copies only the files it needs.

ARG BUN_VERSION=1.4

# ---- dependency manifest ----
# package.json without `version` and `scripts`: neither affects what gets installed. Its output is
# byte-identical across version bumps, so the install layers below stay cached.
FROM oven/bun:${BUN_VERSION} AS manifest
WORKDIR /app
COPY package.json ./
RUN bun -e "const p = await Bun.file('package.json').json(); delete p.version; delete p.scripts; await Bun.write('package.json', JSON.stringify(p, null, '\t') + '\n')"

# ---- build ----
FROM oven/bun:${BUN_VERSION} AS build
WORKDIR /app
COPY --from=manifest /app/package.json ./
COPY bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
	bun install --frozen-lockfile
# Build inputs only, least frequently changed first; the real package.json carries the version
# the server reports (src/lib/server/version.ts) and the `#lib` imports map.
COPY tsconfig.json vite.config.ts ./
COPY static ./static
COPY package.json ./
COPY src ./src
RUN bun run build

# ---- runtime deps ----
FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app
COPY --from=manifest /app/package.json ./
COPY bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
	bun install --frozen-lockfile --production --ignore-scripts

# ---- runtime ----
FROM oven/bun:${BUN_VERSION}-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
	CMD bun -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "bun run scripts/migrate.ts && exec bun build/index.js"]
# Least frequently changed first: dependencies, migrations, then the app.
COPY --from=deps /app/node_modules ./node_modules
COPY scripts/migrate.ts ./scripts/
COPY drizzle ./drizzle
COPY package.json ./
COPY --from=build /app/build ./build
