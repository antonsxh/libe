import { defineEnvVars } from '@sveltejs/kit/env';

/** Keep in sync with `SETUP_SECRET_MIN` in `#lib/auth.ts`. */
const SETUP_SECRET_MIN = 12;
/**
 * `.env.example` once shipped a `change-me…` value; a copied file must not become the server
 * password.
 */
const SETUP_SECRET_PLACEHOLDER = /^change-?me/i;

export const variables = defineEnvVars({
	LIBE_LOG_LEVEL: {
		description:
			'Server log verbosity: `error`, `warn`, `info` (default) or `debug`. Logs are JSON lines on stdout/stderr.',
		// Keep in sync with `parseLogLevel` in `#lib/log-core.ts`.
		schema: (value) => {
			const v = value?.trim().toLowerCase();
			return v === 'error' || v === 'warn' || v === 'debug' ? v : 'info';
		}
	},
	DATABASE_URL: {
		description: 'Postgres connection string, e.g. postgres://libe:libe@localhost:5432/libe',
		// Optional here because `vite build` evaluates the env without a database (Docker/CI);
		// `#lib/server/db/index.ts` refuses to start the server without it.
		schema: (value) => value?.trim() || undefined
	},
	LIBE_SETUP_SECRET: {
		description:
			'Secret that pairs a device on /setup (bootstrap + recovery). Long and random, e.g. `openssl rand -base64 24`. Unset = /setup disabled.',
		schema: (value) => {
			const secret = value?.trim();
			if (!secret) return undefined;
			if (secret.length < SETUP_SECRET_MIN)
				throw new Error(
					`LIBE_SETUP_SECRET must be at least ${SETUP_SECRET_MIN} characters (try: openssl rand -base64 24)`
				);
			if (SETUP_SECRET_PLACEHOLDER.test(secret))
				throw new Error(
					'LIBE_SETUP_SECRET is still the placeholder from .env.example — set your own (try: openssl rand -base64 24)'
				);
			return secret;
		}
	},
	LIBE_CALENDAR_ALLOW_PRIVATE: {
		description:
			'Set to `true` to let subscribed calendars (Settings → Calendars) be fetched from private, loopback or link-local addresses — e.g. a Nextcloud on your LAN. Off by default: feed URLs may only reach the public internet.',
		schema: (value) => /^(1|true|yes)$/i.test(value?.trim() ?? '')
	},
	LIBE_WEBHOOK_ALLOW_PRIVATE: {
		description:
			'Set to `true` to let accountability webhooks (Settings → Labs) be sent to private, loopback or link-local addresses and over plain http — e.g. T3 Code on the same machine or over Tailscale. Off by default: webhooks go to public https URLs only.',
		schema: (value) => /^(1|true|yes)$/i.test(value?.trim() ?? '')
	},
	LIBE_PUSH_TEST_ENDPOINT_ORIGIN: {
		description:
			'Tests only (e2e): one extra origin push subscriptions may point to, besides the known push services — e.g. http://127.0.0.1:3129 for a fake push endpoint. Loopback only. Leave unset in production.',
		schema: (value) => {
			const raw = value?.trim();
			if (!raw) return undefined;
			let url: URL;
			try {
				url = new URL(raw);
			} catch {
				throw new Error(
					'LIBE_PUSH_TEST_ENDPOINT_ORIGIN must be an origin like http://127.0.0.1:3129'
				);
			}
			if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
				throw new Error('LIBE_PUSH_TEST_ENDPOINT_ORIGIN must be a loopback origin (tests only)');
			return url.origin;
		}
	},
	LIBE_STREAM_HEARTBEAT_TEST_MS: {
		description:
			'Tests only (e2e): the timer stream pings this often (milliseconds, 1000–20000) instead of every 20 s, and pages count a stream dead after correspondingly less silence — so a network test needs no minutes of real waiting. Leave unset in production.',
		schema: (value) => {
			const raw = value?.trim();
			if (!raw) return undefined;
			const ms = Number(raw);
			if (!Number.isInteger(ms) || ms < 1000 || ms > 20_000)
				throw new Error('LIBE_STREAM_HEARTBEAT_TEST_MS must be whole milliseconds, 1000–20000');
			return ms;
		}
	}
});
