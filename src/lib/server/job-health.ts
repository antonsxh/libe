/**
 * The process-wide job registry behind `/api/health` (`#lib/job-health.ts`), plus the logging
 * rule: the first failure of a streak and the recovery are logged, repeats are not.
 */
import { JobHealth } from '#lib/job-health.ts';
import { log } from '#lib/server/log.ts';

export type JobName = 'push' | 'webhooks' | 'calendars';

const KEY = Symbol.for('libe.jobHealth');
type Global = typeof globalThis & { [KEY]?: JobHealth };

const FIVE_MIN = 5 * 60_000;

/** One registry per process (survives dev HMR re-evaluation). */
export const jobHealth: JobHealth = (() => {
	const g = globalThis as Global;
	if (!g[KEY]) {
		const h = new JobHealth();
		// Push: event-driven (idle for hours is normal) — stale after failing for 5 minutes.
		h.register('push', { periodic: false, staleAfterMs: FIVE_MIN });
		// Webhooks: a pass every minute — stale after 5 minutes without a successful one.
		h.register('webhooks', { periodic: true, staleAfterMs: FIVE_MIN });
		// Calendar feeds refresh on demand when the Calendar is opened — stale after 15 minutes
		// of failing (a dead feed URL is not a failure; only storing/fetching blowing up is).
		h.register('calendars', { periodic: false, staleAfterMs: 3 * FIVE_MIN });
		g[KEY] = h;
	}
	return g[KEY];
})();

/** A pass of `job` finished; logs once when it ends a failure streak. */
export function jobOk(job: JobName): void {
	if (jobHealth.success(job)) log.info('job recovered', { job });
}

/** A pass of `job` threw; logs only the first failure of a streak. */
export function jobFailed(job: JobName, err: unknown, msg = 'job failed'): void {
	if (jobHealth.failure(job, err)) log.error(msg, { job, err });
	else log.debug(msg, { job, err });
}
