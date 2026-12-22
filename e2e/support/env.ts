/**
 * Shared constants of the e2e suite. The app under test is the production build
 * (`build/index.js`) on its own port, backed by its own database on the dev Postgres —
 * the dev database `libe` is never touched.
 *
 * The `E2E_*` variables let several suites run side by side (`scripts/e2e.ts`: one database,
 * set of ports and output folder per shard); unset, everything has its fixed default.
 */
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** Ignored artefacts: traces, screenshots, auth state, temp dirs. */
export const OUTPUT = process.env.E2E_OUTPUT ?? `${ROOT}e2e/.output`;

const PG = process.env.E2E_PG_URL ?? 'postgres://libe:libe@127.0.0.1:54330';
/** Maintenance DB used to drop/create the e2e databases. */
export const PG_ADMIN_URL = `${PG}/postgres`;
export const dbUrl = (name: string) => `${PG}/${name}`;

/** Main suite (`bun run test:e2e`); `libe_e2e_<suffix>` for one of several side by side. */
export const E2E_DB = process.env.E2E_DB ?? 'libe_e2e';
if (!/^libe_e2e(_[a-z0-9]+)?$/.test(E2E_DB))
	throw new Error(`E2E_DB "${E2E_DB}" is no e2e database`);
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3124);
export const BASE = `http://127.0.0.1:${E2E_PORT}`;

export const SETUP_SECRET = 'e2e-setup-secret-0123';

/** A second app server on the suite's database (`pwa.spec.ts` takes it down). */
export const SPARE_PORT = Number(process.env.E2E_SPARE_PORT ?? 3126);

/**
 * The fake push service of `push.spec.ts` (a local HTTP server). App servers allow push
 * subscriptions to this origin besides the real push services (`LIBE_PUSH_TEST_ENDPOINT_ORIGIN`).
 */
export const FAKE_PUSH_PORT = Number(process.env.E2E_FAKE_PUSH_PORT ?? 3129);
export const FAKE_PUSH_ORIGIN = `http://127.0.0.1:${FAKE_PUSH_PORT}`;
/**
 * The fake calendar host of `calendar-feeds.spec.ts` (ICS feeds on loopback). App servers
 * may fetch feeds from private addresses for it (`LIBE_CALENDAR_ALLOW_PRIVATE`).
 */
export const FAKE_ICS_PORT = Number(process.env.E2E_FAKE_ICS_PORT ?? 3130);
export const FAKE_ICS_ORIGIN = `http://127.0.0.1:${FAKE_ICS_PORT}`;
/**
 * The fake webhook receiver of `webhooks.spec.ts` (Labs). App servers may send webhooks to
 * loopback over http for it (`LIBE_WEBHOOK_ALLOW_PRIVATE`).
 */
export const FAKE_WEBHOOK_PORT = Number(process.env.E2E_FAKE_WEBHOOK_PORT ?? 3131);
export const FAKE_WEBHOOK_ORIGIN = `http://127.0.0.1:${FAKE_WEBHOOK_PORT}`;

/**
 * The time zone of the servers, the browsers and the seed. Berlin, except around its midnight:
 * tests shift timers back by up to an hour and expect the time to count for today, so a run
 * between 22:00 and 02:00 lives in Tokyo, where it is morning.
 */
export function testTimeZone(now: Date): string {
	const hour = Number(
		new Intl.DateTimeFormat('en-GB', {
			hour: '2-digit',
			hourCycle: 'h23',
			timeZone: 'Europe/Berlin'
		}).format(now)
	);
	return hour >= 22 || hour < 2 ? 'Asia/Tokyo' : 'Europe/Berlin';
}
/** Decided once per run: the workers inherit it from the process that read the config. */
export const TIME_ZONE = (process.env.E2E_TIME_ZONE ??= testTimeZone(new Date()));

export const COOKIE = 'libe_device';

/** Where global setup stores the paired device (storageState + raw token). */
export const STATE_FILE = `${OUTPUT}/state/device.json`;
export const TOKEN_FILE = `${OUTPUT}/state/token.txt`;

/**
 * Environment of an app server instance. `ADDRESS_HEADER`/`XFF_DEPTH` mirror the HTTPS proxy
 * deployment (compose.caddy.yaml): tests that exercise the per-IP rate limits send their own
 * `X-Forwarded-For`, so they never exhaust each other's (or the browser's) budget.
 */
export function serverEnv(port: number, db: string): Record<string, string> {
	return {
		DATABASE_URL: dbUrl(db),
		LIBE_SETUP_SECRET: SETUP_SECRET,
		ORIGIN: `http://127.0.0.1:${port}`,
		PORT: String(port),
		HOST: '127.0.0.1',
		TZ: TIME_ZONE,
		ADDRESS_HEADER: 'x-forwarded-for',
		XFF_DEPTH: '1',
		LIBE_PUSH_TEST_ENDPOINT_ORIGIN: FAKE_PUSH_ORIGIN,
		LIBE_CALENDAR_ALLOW_PRIVATE: 'true',
		LIBE_WEBHOOK_ALLOW_PRIVATE: 'true'
	};
}
