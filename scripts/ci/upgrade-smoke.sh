#!/usr/bin/env bash
# CI smoke test for the self-hosting stack (compose.yaml + compose.backup.yaml):
#   A) data created by the published `stable` image survives the image built in this run
#      (its migrations apply on top);
#   B) `backup-before-start` dumps on every `up -d` that recreates the app, and a dump
#      restores into a fresh database.
# Needs Docker + Compose v2.24+, curl. Usage: NEW_IMAGE=libe:smoke scripts/ci/upgrade-smoke.sh
# Neither image is pulled or built by Compose (`--pull never --no-build`); the stable image is
# pulled once here, explicitly.
set -euo pipefail

NEW_IMAGE="${NEW_IMAGE:?NEW_IMAGE is required (a locally loaded image tag)}"
STABLE_IMAGE="${STABLE_IMAGE:-ghcr.io/antonsxh/libe:stable}"
PORT="${PORT:-3000}"
ORIGIN="http://localhost:${PORT}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
backups="$work/backups"
mkdir -p "$backups"
cp "$root/compose.yaml" "$root/compose.backup.yaml" "$work/"
# CI runners already run a Postgres on :5432; the stack's db needs no host port here.
cat > "$work/compose.ci.yaml" <<'YAML'
services:
  db:
    ports: !override []
YAML
cat > "$work/.env" <<EOF2
LIBE_SETUP_SECRET=ci-upgrade-secret-0123456789
LIBE_ORIGIN=$ORIGIN
LIBE_PORT=$PORT
LIBE_BACKUP_DIR=$backups
EOF2

export COMPOSE_PROJECT_NAME=libe-upgrade-smoke
dc() {
  docker compose --project-directory "$work" -f "$work/compose.yaml" -f "$work/compose.backup.yaml" \
    -f "$work/compose.ci.yaml" "$@"
}
up() { LIBE_IMAGE="$1" dc up -d --no-build --pull never; }
dumps() { find "$backups" -maxdepth 1 -name 'libe-????????T??????Z.dump' | wc -l; }
psql_db() { dc exec -T db psql -U libe -d "${2:-libe}" -tAc "$1"; }
fail() { echo "::error::$*"; exit 1; }

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "::group::compose logs"
    dc logs --no-color --tail 200 || true
    echo "::endgroup::"
  fi
  dc down -v --remove-orphans --timeout 1 || true # everything is thrown away: no 10 s grace
  # backup containers run as root
  sudo rm -rf "$work" 2>/dev/null || rm -rf "$work" || true
  exit "$status"
}
trap cleanup EXIT

wait_health() {
  for _ in $(seq 1 60); do
    curl -fsS "$ORIGIN/api/health" >/dev/null 2>&1 && return 0
    sleep 2
  done
  fail "$ORIGIN/api/health never answered"
}

quest="ci-upgrade-$(date +%s)"
start_image="$NEW_IMAGE"
upgrade=false
echo "::group::pull $STABLE_IMAGE"
if docker pull "$STABLE_IMAGE"; then
  start_image="$STABLE_IMAGE"
  upgrade=true
else
  echo "::warning::could not pull $STABLE_IMAGE (private or not published yet): upgrade path not tested"
fi
echo "::endgroup::"

echo "== 1. start $start_image with the backup overlay"
up "$start_image"
wait_health
first="$(dumps)"
echo "dumps after first up: $first"
[ "$first" -ge 1 ] || fail "backup-before-start wrote no dump on the first up"

echo "== 2. pair a device and create a quest through the HTTP API"
jar="$work/jar"
code="$(curl -sS -o /dev/null -w '%{http_code}' -c "$jar" -X POST "$ORIGIN/setup" \
  -H "Origin: $ORIGIN" -H 'Accept: text/html' --data-urlencode 'secret=ci-upgrade-secret-0123456789' \
  --data-urlencode 'name=ci-upgrade')"
[ "$code" = 303 ] || fail "POST /setup answered $code, expected 303"
grep -q libe_device "$jar" || fail "no libe_device cookie after /setup"
code="$(curl -sS -o /dev/null -w '%{http_code}' -b "$jar" "$ORIGIN/api/timer")"
[ "$code" = 200 ] || fail "paired GET /api/timer answered $code"
curl -sS -o /dev/null -b "$jar" -X POST "$ORIGIN/quests?/create" -H "Origin: $ORIGIN" -H 'Accept: text/html' \
  --data-urlencode "name=$quest" --data-urlencode 'color=blue' --data-urlencode 'icon=' \
  --data-urlencode 'description=' --data-urlencode 'weeklyBudgetH='
[ "$(psql_db "select count(*) from quests where name = '$quest'")" = 1 ] || fail "quest was not created"

# Compose only re-runs backup-before-start when the app container is recreated: wait so the
# next dump gets a different (second-resolution) name.
sleep 2

echo "== 3. switch to $NEW_IMAGE (recreates the app: dump, then migrate)"
up "$NEW_IMAGE"
wait_health
dc logs --no-color app | tail -n 20
second="$(dumps)"
echo "dumps after second up: $second"
if [ "$upgrade" = true ]; then
  [ "$second" -gt "$first" ] ||
    fail "recreating the app did not re-run backup-before-start ($first -> $second dumps)"
fi
applied="$(psql_db 'select count(*) from drizzle.__drizzle_migrations')"
expected="$(find "$root/drizzle" -maxdepth 1 -name '*.sql' | wc -l)"
echo "migrations applied: $applied / $expected"
[ "$applied" -eq "$expected" ] || fail "not every migration was applied"
[ "$(psql_db "select count(*) from quests where name = '$quest'")" = 1 ] || fail "quest lost in the upgrade"
if [ "$upgrade" = true ]; then
  code="$(curl -sS -o /dev/null -w '%{http_code}' -b "$jar" "$ORIGIN/api/timer")"
  [ "$code" = 200 ] || fail "the old pairing cookie stopped working (GET /api/timer: $code)"
  curl -fsS -b "$jar" "$ORIGIN/quests" | grep -q "$quest" || fail "quest not shown on /quests"
fi

echo "== 4. an unchanged second up (informational: does Compose re-run the one-shot?)"
sleep 2
up "$NEW_IMAGE"
wait_health
echo "dumps after unchanged up: $(dumps) (was $second)"

echo "== 5. restore the newest dump into a fresh database"
newest="$(find "$backups" -maxdepth 1 -name 'libe-????????T??????Z.dump' | sort | tail -n 1)"
echo "restoring $(basename "$newest")"
dc exec -T db createdb -U libe libe_restore
dc exec -T db pg_restore -U libe --no-owner -d libe_restore < "$newest"
if [ "$upgrade" = true ]; then
  # the newest dump was taken right before the upgrade, so it holds the quest
  [ "$(psql_db "select count(*) from quests where name = '$quest'" libe_restore)" = 1 ] ||
    fail "restored database lacks the quest"
else
  [ "$(psql_db 'select count(*) from drizzle.__drizzle_migrations' libe_restore)" -ge 1 ] ||
    fail "restored database is empty"
fi
echo "OK"
