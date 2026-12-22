/**
 * Accountability webhooks (Labs, #48): one interval in the single server process checks once
 * a minute whether a review became due (the day or week ended in the server's `TZ`) or a
 * failed delivery is to be retried (`runWebhooks`, `server/webhooks.ts`). Settings changes
 * run a pass at once ({@link kickWebhooks}). Passes never overlap; a failing pass is recorded
 * (`job-health.ts`) and logged once per failure streak.
 * Several server instances would each run passes — the delivery claim in the DB still sends
 * every attempt once.
 */
import { building } from '$app/env';
import { runWebhooks } from '#lib/server/webhooks.ts';
import { jobFailed, jobOk } from '#lib/server/job-health.ts';

const INTERVAL_MS = 60_000;

interface Scheduler {
	/** No further passes; resolves once a running one is done. */
	stop(): Promise<void>;
	kick(): void;
}

// Survives module re-evaluation in dev (HMR): a reload stops the old instance first.
const KEY = Symbol.for('libe.webhookScheduler');
type Global = typeof globalThis & { [KEY]?: Scheduler };

/** Start (or restart) the scheduler — once per process, from `hooks.server.ts` `init`. */
export function startWebhookScheduler(): void {
	if (building) return;
	const g = globalThis as Global;
	void g[KEY]?.stop();

	let running: Promise<void> | null = null;
	let again = false;
	let stopped = false;
	const pass = () => {
		if (stopped) return;
		if (running) {
			again = true;
			return;
		}
		running = runWebhooks()
			.then(() => jobOk('webhooks'))
			// Logged once per failure streak; the interval keeps running either way.
			.catch((err) => jobFailed('webhooks', err, 'webhooks: pass failed'))
			.finally(() => {
				running = null;
				if (again) {
					again = false;
					pass();
				}
			});
	};

	const interval = setInterval(pass, INTERVAL_MS);
	g[KEY] = {
		async stop() {
			stopped = true;
			clearInterval(interval);
			await running;
		},
		kick: pass
	};
	pass();
}

/** The server stops: resolves once a running pass is done. */
export async function stopWebhookScheduler(): Promise<void> {
	await (globalThis as Global)[KEY]?.stop();
}

/** Run a pass now (after Settings → Labs changes); a no-op before the scheduler started. */
export function kickWebhooks(): void {
	(globalThis as Global)[KEY]?.kick();
}
