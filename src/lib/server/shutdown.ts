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
 * How long background work (a webhook or push being sent) and running queries may take to finish.
 * Together they stay below the 10 s after which Docker kills the container.
 */
const JOBS_MS = 5_000;
const DB_SEC = 3;

/** Once per process, from `hooks.server.ts` `init` (production only: Vite stops dev itself). */
export function handleShutdown(): void {
	process.once('SIGTERM', closeAllDeviceStreams);
	process.once('SIGINT', closeAllDeviceStreams);
	process.once('sveltekit:shutdown', async () => {
		await Promise.race([
			Promise.all([stopPushScheduler(), stopWebhookScheduler()]),
			new Promise((resolve) => setTimeout(resolve, JOBS_MS).unref())
		]);
		await closeDb(DB_SEC).catch((err) => log.error('closing the database failed', { err }));
		// Whatever is still open (a calendar being fetched) has no database to write to anymore.
		process.exit(0);
	});
}
