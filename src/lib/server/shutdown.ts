/**
 * A clean stop (`docker compose down`, an update, Ctrl-C). On SIGTERM/SIGINT adapter-node stops
 * accepting connections and lets the requests in progress finish; then it emits
 * `sveltekit:shutdown`. The process ends once nothing keeps it alive, so the app
 *
 * 1. closes the live streams as soon as the signal arrives — they never finish by themselves,
 *    and the server waits for them like for any request (clients reconnect on their own);
 * 2. stops the background jobs, closes the database connections and exits after the last request.
 */
import { closeAllDeviceStreams } from '#lib/server/device-streams.ts';
import { closeDb } from '#lib/server/db/index.ts';
import { stopPushScheduler } from '#lib/server/push-scheduler.ts';
import { stopWebhookScheduler } from '#lib/server/webhook-scheduler.ts';
import { log } from '#lib/server/log.ts';

/**
 * The whole stop: below the 10 s after which Docker kills the container, whatever still hangs
 * (adapter-node alone would wait up to 30 s for a request).
 */
const DEADLINE_MS = 9_000;
/** How long running queries may take to finish. */
const DB_SEC = 3;

/** Once per process, from `hooks.server.ts` `init` (production only: Vite stops dev itself). */
export function handleShutdown(): void {
	let stopping = false;
	const onSignal = () => {
		if (stopping) return;
		stopping = true;
		closeAllDeviceStreams();
		setTimeout(() => {
			log.warn('stopped before everything was finished', { afterMs: DEADLINE_MS });
			process.exit(1);
		}, DEADLINE_MS).unref();
	};
	process.on('SIGTERM', onSignal);
	process.on('SIGINT', onSignal);
	process.once('sveltekit:shutdown', async () => {
		// A webhook or push being sent is finished first.
		await Promise.all([stopPushScheduler(), stopWebhookScheduler()]);
		await closeDb(DB_SEC).catch((err) => log.error('closing the database failed', { err }));
		// Whatever is still open (a calendar being fetched) has no database to write to anymore.
		process.exit(0);
	});
}
