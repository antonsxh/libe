/**
 * Health of the server's background jobs (push scheduler, webhook scheduler, calendar
 * refresh), in memory. Pure and clock-injected so the state machine is unit-tested; the
 * process-wide registry is `server/job-health.ts`.
 *
 * A job reports every pass: {@link JobHealth.success} or {@link JobHealth.failure}. Both return
 * whether this report *changed* the streak (first failure / recovery) — callers log only those,
 * so a job that fails every minute logs once, not every minute.
 *
 * `/api/health` shows one of three public states per job:
 * - `off`   — the feature is not in use (Labs webhooks off, nobody subscribed to push, …)
 * - `ok`    — running; no pass has been missing or failing for too long
 * - `stale` — periodic job: no successful pass for `staleAfterMs`; event-driven job: failing
 *             for `staleAfterMs`
 */
export type JobState = 'ok' | 'stale' | 'off';

export interface JobOptions {
	/** Periodic jobs must succeed at least this often; event-driven jobs may be idle. */
	periodic: boolean;
	/** Periodic: max time since the last success. Event-driven: max time spent failing. */
	staleAfterMs: number;
}

export interface JobSnapshot {
	lastRunAt: number | null;
	lastErrorAt: number | null;
	lastError: string | null;
	/** When the current failure streak began (null = not failing). */
	failingSince: number | null;
}

interface Entry extends JobSnapshot, JobOptions {
	registeredAt: number;
}

export class JobHealth {
	private jobs = new Map<string, Entry>();
	constructor(private now: () => number = Date.now) {}

	register(name: string, options: JobOptions): void {
		const existing = this.jobs.get(name);
		this.jobs.set(name, {
			...options,
			registeredAt: this.now(),
			lastRunAt: existing?.lastRunAt ?? null,
			lastErrorAt: existing?.lastErrorAt ?? null,
			lastError: existing?.lastError ?? null,
			failingSince: existing?.failingSince ?? null
		});
	}

	private entry(name: string): Entry {
		const e = this.jobs.get(name);
		if (!e) throw new Error(`job "${name}" is not registered`);
		return e;
	}

	/** A pass finished. Returns true when this ends a failure streak (log the recovery). */
	success(name: string): boolean {
		const e = this.entry(name);
		const recovered = e.failingSince !== null;
		e.lastRunAt = this.now();
		e.failingSince = null;
		return recovered;
	}

	/** A pass threw. Returns true for the first failure of a streak (log it), false afterwards. */
	failure(name: string, err: unknown): boolean {
		const e = this.entry(name);
		const t = this.now();
		const first = e.failingSince === null;
		if (first) e.failingSince = t;
		e.lastErrorAt = t;
		e.lastError = err instanceof Error ? err.message : String(err);
		return first;
	}

	snapshot(name: string): JobSnapshot {
		const { lastRunAt, lastErrorAt, lastError, failingSince } = this.entry(name);
		return { lastRunAt, lastErrorAt, lastError, failingSince };
	}

	/** The public state; `enabled` is whether the feature is in use right now. */
	state(name: string, enabled: boolean): JobState {
		const e = this.entry(name);
		if (!enabled) return 'off';
		const t = this.now();
		if (e.periodic) {
			return t - (e.lastRunAt ?? e.registeredAt) > e.staleAfterMs ? 'stale' : 'ok';
		}
		return e.failingSince !== null && t - e.failingSince > e.staleAfterMs ? 'stale' : 'ok';
	}
}
