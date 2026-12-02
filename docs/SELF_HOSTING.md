# Self-hosting libe

Everything you need to run libe on your own server: images and updates, configuration, first
setup and pairing, HTTPS, the iPhone/iPad home-screen app and backups. The short version is in
the [README](../README.md#quick-start).

## Run with Docker

```sh
git clone https://github.com/antonsxh/libe.git && cd libe
cp .env.example .env          # set LIBE_SETUP_SECRET (openssl rand -base64 24)
docker compose up -d          # pulls ghcr.io/antonsxh/libe:stable
# → http://localhost:3000   (migrations run automatically on start)
```

`compose.yaml` runs two containers: the app and Postgres 17 (data in the `pgdata` volume).

### Images and updates

Images (linux/amd64 + arm64) are published by the release pipeline:

| Tag                                  | What                                  |
| ------------------------------------ | ------------------------------------- |
| `:stable` / `:latest`                | newest stable release (default)       |
| `:nightly`                           | at most every 6 h when `main` changed |
| `:0.2.0`, `:0.2`, `:0.2.1-nightly.…` | exact versions                        |

Pick one with `LIBE_IMAGE` in `.env`; update with `docker compose pull && docker compose up -d`.
`docker compose up --build` builds the checkout instead. Releases, channels and desktop
installers: [RELEASING.md](RELEASING.md).

### Configuration

Set these in `.env` next to `compose.yaml`:

| Variable            | Default                        | What                                                 |
| ------------------- | ------------------------------ | ---------------------------------------------------- |
| `LIBE_SETUP_SECRET` | — (required)                   | the server password for `/setup` (≥ 12 characters)   |
| `LIBE_ORIGIN`       | `http://localhost:3000`        | the public URL; use the `https://` URL in production |
| `LIBE_PORT`         | `3000`                         | host port of the app                                 |
| `LIBE_IMAGE`        | `ghcr.io/antonsxh/libe:stable` | server image (see above)                             |
| `POSTGRES_PASSWORD` | `libe`                         | database password                                    |
| `TZ`                | `Europe/Berlin`                | timezone the server uses for "today"                 |
| `LIBE_DOMAIN`       | —                              | domain for the bundled Caddy HTTPS proxy             |
| `LIBE_LOG_LEVEL`    | `info`                         | `error`, `warn`, `info` or `debug` (see Logs)        |

## First setup and pairing

Open the app and you land on **/setup**: enter `LIBE_SETUP_SECRET` and a name for this device.
Every other device (browser, phone, desktop app) is then paired with a short code: on a paired
device open the avatar menu → **Pair new device**, and type the 6-digit code (or scan the QR
code) on the new one. There are no user accounts or passwords — devices are the sign-in.
Paired devices are listed (and can be renamed or revoked) under **Settings**.

`/setup` stays available as a recovery path if you lose every paired device — whoever knows
the server's secret owns the server anyway. Unset `LIBE_SETUP_SECRET` to switch it off
(`compose.yaml` requires it, so comment it out there too).

## HTTPS

Needed for the iPhone/iPad home-screen app, notifications, the service worker and secure
cookies. The easiest way is the bundled Caddy overlay, which gets a Let's Encrypt certificate:

```sh
# .env: LIBE_DOMAIN=libe.example.com  (DNS → this host, ports 80/443 open)
docker compose -f compose.yaml -f compose.caddy.yaml up -d
```

### Behind your own reverse proxy

- Set `LIBE_ORIGIN=https://libe.example.com` (→ the app's `ORIGIN`). SvelteKit derives the
  request protocol from `ORIGIN`, so the device cookie gets `Secure` and form posts pass the
  CSRF check. Alternatively set `PROTOCOL_HEADER=x-forwarded-proto` and
  `HOST_HEADER=x-forwarded-host` and make sure the proxy sends them.
- For correct client IPs in the pairing rate limit set `ADDRESS_HEADER=X-Forwarded-For` and
  `XFF_DEPTH=1` (one proxy).
- The timer is a server-sent event stream: disable response buffering for
  `/api/timer/stream` (Caddy does this automatically; nginx: `proxy_buffering off;`).

## iPhone / iPad (home-screen app)

1. Open your libe **https** URL in Safari.
2. Share → **Add to Home Screen** → Add.
3. Open libe from the home screen and pair it there (enter a code from a paired device, or
   scan the QR code with the Camera app and then continue inside the home-screen app).
   The home-screen app has its own cookie store, separate from Safari, so it is paired as its
   own device (shown as "Home-screen app" in Settings).

The app runs full-screen (dark status bar, safe-area aware), keeps the timer in sync when you
come back to it, and shows an offline page when the server can't be reached.

**Notifications** (iOS 16.4+): in the home-screen app open Settings → Notifications → **Turn on
notifications** and allow them. libe then tells you when a focus countdown or a pomodoro phase
ends, and the app icon shows today's open tasks. Needs HTTPS; nothing to configure on the
server (its push keys are generated on first use).

## Desktop app

A thin native window around your server (macOS, Windows, Linux) that keeps its device token in
the OS keychain and updates itself. Installers (unsigned) are attached to every
[GitHub release](https://github.com/antonsxh/libe/releases); details in [TAURI.md](TAURI.md).
On NixOS use the flake instead: [NIXOS.md](NIXOS.md).

## Logs and health

The app writes its log to stdout/stderr, so it is in Docker's log: `docker compose logs -f app`
(add `--since 1h`, or pipe through `jq` — every entry is one JSON line). Errors and warnings go
to stderr, the rest to stdout:

```json
{
	"level": "error",
	"time": "2026-12-02T15:11:46.003Z",
	"msg": "request failed",
	"errorId": "000f9c9f",
	"method": "GET",
	"path": "/api/search",
	"route": "/api/search",
	"status": 500,
	"err": { "name": "Error", "message": "…", "stack": "…" }
}
```

- **Error IDs**: an unexpected server error gets a short ID. The error page (and API answers)
  show it as "Error ID: 000f9c9f"; `docker compose logs app | grep 000f9c9f` finds the stack
  trace. Expected 4xx answers (missing pages, invalid input) are not logged. Logs hold the
  method and path only — no query string, cookies, headers or request bodies.
- **Background jobs** (Web Push, accountability webhooks, calendar refresh): a failing job logs
  once when it starts failing and once when it recovers — not every minute.
- `LIBE_LOG_LEVEL` in `.env`: `error`, `warn`, `info` (default) or `debug`.
- `GET /api/health` (public, used by the Docker healthcheck) answers `200` while the database
  is up, `503` when it is down:
  `{"ok":true,"db":"up","jobs":{"push":"ok","webhooks":"off","calendars":"ok"}}`. A job is `ok`,
  `stale` (webhooks: no successful pass for 5 min; push / calendars: failing for 5 / 15 min —
  look for `job failed` lines in the log) or `off` (not in use: no push subscription, Labs
  webhooks off, no calendar). A stale job does not make the check fail — restarting would not
  fix it.

## Backups

All data lives in Postgres. The backup files contain **everything** (tasks, notes, device
tokens): keep them private.

### Automatic backups

`compose.backup.yaml` is an optional overlay (like the Caddy one) with two small services based on
the same `postgres:17-alpine` image, so `pg_dump` always matches the server:

```sh
docker compose -f compose.yaml -f compose.backup.yaml up -d
```

- **Before every start:** `backup-before-start` dumps the database once on each `up -d`, and the
  app waits for it (`service_completed_successfully`). So `docker compose pull && docker compose
up -d` takes a safety copy before the new version migrates. If that dump fails the app does
  **not** start and the error is in `docker compose logs backup-before-start`; to start anyway,
  run without the overlay (`docker compose up -d`).
- **Regularly:** `backup` dumps again every `LIBE_BACKUP_INTERVAL_HOURS` (default 24; after a
  restart it only dumps if the newest file is older than that).
- **Where and how long:** `LIBE_BACKUP_DIR` (default `./backups`, next to `compose.yaml`) holds
  `libe-YYYYMMDDTHHMMSSZ.dump` files (UTC, `pg_dump -Fc`), written under a temporary name and
  renamed only when complete. After each successful dump the newest `LIBE_BACKUP_KEEP` (default 14)
  are kept; other files in the folder are never touched, and a failed dump deletes nothing.
  Many restarts in a row push older dumps out, so raise `LIBE_BACKUP_KEEP` if you update often.

Set the values in `.env` (see `.env.example`). The backups are on the same machine as the
database: copy `backups/` somewhere else (another disk, `rsync`, cloud storage) too.

A one-off dump without the overlay:

```sh
docker compose exec -T db pg_dump -U libe -Fc libe > libe-$(date +%F).dump
```

### Restore

Into a fresh stack, start only the database, load the dump, then start the rest (add
`-f compose.backup.yaml` etc. to every command if you use overlays):

```sh
docker compose up -d db
docker compose exec -T db pg_restore -U libe -d libe --clean --if-exists --no-owner < backups/libe-YYYYMMDDTHHMMSSZ.dump
docker compose up -d
```

`--clean --if-exists` also replaces an existing database's tables, so the same command restores
over a running stack (stop `app` first: `docker compose stop app`). Plain-SQL dumps from older
versions of this guide load with `psql -U libe libe < file.sql` instead.

### Going back to an older version

Migrations only go forward: an older app cannot read a database a newer one has migrated, so
switching from `:nightly` to `:stable` (or to an older version) needs a restore:

1. `docker compose down` (keeps the data volume).
2. Start only the database and restore a dump taken **before** the upgrade (see above); anything
   entered since is lost.
3. Set `LIBE_IMAGE` in `.env` to the version (e.g. `ghcr.io/antonsxh/libe:0.2.0`) and
   `docker compose pull && docker compose up -d`.

Going forward again (stable → nightly) needs nothing: the newer app migrates on start.
