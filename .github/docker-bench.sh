#!/usr/bin/env bash
# TEMPORARY (PR "Docker layer caching"): compares the base branch's Dockerfile/.dockerignore
# ("before") with this branch's ("after") on identical sources. Each variant gets its own empty
# BuildKit builder; scenarios run in order, each from the clean tree plus one change, so every
# rebuild reuses the cache of the builds before it, like a developer or CI with a warm cache.
set -euo pipefail

base="$1"
root="${RUNNER_TEMP:-/tmp}/docker-bench"
rm -rf "$root"
mkdir -p "$root"
git worktree add -q --detach "$root/before" HEAD
git worktree add -q --detach "$root/after" HEAD

scenarios=(cold noop src test version scripts migration compose)
declare -A label=(
	[cold]='Cold build (empty cache)'
	[noop]='Rebuild, nothing changed'
	[src]='App code change (`src/lib/dates.ts`)'
	[test]='Unit test change (`src/lib/dates.test.ts`)'
	[version]='Release version bump (`package.json` version)'
	[scripts]='Dev script change (`scripts/release.ts`)'
	[migration]='New migration (`drizzle/`)'
	[compose]='`compose.yaml` change'
)

reset_tree() { # <variant>
	local dir="$root/$1"
	git -C "$dir" checkout -q -- .
	git -C "$dir" clean -fdq
	if [ "$1" = before ]; then
		git show "$base:Dockerfile" > "$dir/Dockerfile"
		git show "$base:.dockerignore" > "$dir/.dockerignore"
	fi
}

apply() { # <dir> <scenario>
	case "$2" in
		cold | noop) ;;
		src) echo '// bench' >> "$1/src/lib/dates.ts" ;;
		test) echo '// bench' >> "$1/src/lib/dates.test.ts" ;;
		version) sed -i 's/"version": "[^"]*"/"version": "9.9.9"/' "$1/package.json" ;;
		scripts) echo '// bench' >> "$1/scripts/release.ts" ;;
		migration) echo '-- bench' > "$1/drizzle/9999_bench.sql" ;;
		compose) echo '# bench' >> "$1/compose.yaml" ;;
	esac
}

# RUN steps BuildKit executed (not CACHED) in a --progress=plain log.
ran_steps() {
	awk '
		/^#[0-9]+ \[[^]]*\] RUN / {
			id = substr($1, 2); c = $0
			sub(/^#[0-9]+ \[[^]]*\] RUN /, "", c)
			cmd[id] = c; order[++n] = id
		}
		/^#[0-9]+ CACHED/ { cached[substr($1, 2)] = 1 }
		END {
			out = ""
			for (i = 1; i <= n; i++) {
				id = order[i]
				if (seen[id]++ || cached[id]) continue
				c = cmd[id]
				if (c ~ /--production/) c = "install (prod)"
				else if (c ~ /bun install/) c = "install"
				else if (c ~ /bun run build/) c = "vite build"
				else if (c ~ /bun -e/) c = "manifest"
				out = out (out ? ", " : "") c
			}
			print out ? out : "—"
		}' "$1"
}

declare -A secs ran
for v in before after; do
	docker buildx create -q --name "bench-$v" --driver docker-container > /dev/null
	docker buildx inspect --bootstrap "bench-$v" > /dev/null
	for s in "${scenarios[@]}"; do
		reset_tree "$v"
		apply "$root/$v" "$s"
		log="$root/$v-$s.log"
		start=$(date +%s.%N)
		docker buildx build --builder "bench-$v" --progress=plain --output type=cacheonly \
			"$root/$v" > "$log" 2>&1 || { cat "$log"; exit 1; }
		end=$(date +%s.%N)
		secs[$v-$s]=$(awk -v a="$start" -v b="$end" 'BEGIN { printf "%.1f", b - a }')
		ran[$v-$s]=$(ran_steps "$log")
		echo "$v / $s: ${secs[$v-$s]} s (ran: ${ran[$v-$s]})"
	done
	docker buildx rm -f "bench-$v" > /dev/null
done

{
	echo '| Scenario | Before | After | Steps run before | Steps run after |'
	echo '| --- | ---: | ---: | --- | --- |'
	for s in "${scenarios[@]}"; do
		echo "| ${label[$s]} | ${secs[before-$s]} s | ${secs[after-$s]} s | ${ran[before-$s]} | ${ran[after-$s]} |"
	done
} | tee "$root/table.md" >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
cat "$root/table.md"
