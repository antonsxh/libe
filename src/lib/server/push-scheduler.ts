/**
 * Web Push scheduler for timer phase ends — one `setTimeout` in the single server process
 * (like the timer hub; several instances would each send, guarded only by the DB claim).
 *
 * - Every published timer snapshot (`timer-hub.ts`: start, pause, resume, phase changes,
 *   stop/discard/complete, settings, task deletions → `broadcastTimer`) re-arms it from the
 *   pure `nextPushEvent(snapshot)` — the previous timeout is cancelled.
 * - When it fires it reads the timer (`getTimerSnapshot`): a pomodoro phase end is then rolled
 *   over and published by `server/timer.ts` (`publishPhaseEnd` → sent here); a countdown that
 *   reached its target is sent directly (it keeps running as overtime, nothing rolls over).
 * - Each event is sent at most once: `claimEvent(key)` is an atomic compare-and-set in the DB,
 *   so recomputes, a client's rollover racing the timeout, and restarts never send twice.
 *   A due time in the past (restart, shifted DB times) sends immediately.
 * - Sending is fire-and-forget: a timer request never waits for a push service, and a failing
 *   push only logs.
 */
import { building } from '$app/env';
import { armDelay, nextPushEvent, type PushEvent } from '#lib/push.ts';
import type { TimerSnapshot } from '#lib/timer.ts';
import { getTimerSnapshot } from '#lib/server/timer.ts';
import { subscribePhaseEnd, subscribeTimer } from '#lib/server/timer-hub.ts';
import { claimEvent, hasSubscriptions, sendTimerPush } from '#lib/server/push.ts';
import { jobFailed, jobOk } from '#lib/server/job-health.ts';

interface Scheduler {
	/** No further checks; resolves once a running check and pushes being sent are done. */
	stop(): Promise<void>;
}

// Survives module re-evaluation in dev (HMR): a reload stops the old instance first.
const KEY = Symbol.for('libe.pushScheduler');
type Global = typeof globalThis & { [KEY]?: Scheduler };

/** Start (or restart) the scheduler — once per process, from `hooks.server.ts` `init`. */
export function startPushScheduler(): void {
	if (building) return;
	const g = globalThis as Global;
	void g[KEY]?.stop();

	let stopped = false;
	/** A check or a push under way: a stopping server waits for them. */
	const running = new Set<Promise<void>>();
	const track = (work: Promise<void>) => {
		running.add(work);
		void work.finally(() => running.delete(work));
	};
	let timeout: ReturnType<typeof setTimeout> | null = null;
	/** Key of the event the current timeout waits for (a second due check → retry pacing). */
	let armedKey: string | null = null;
	/** Last key this process claimed — skips the DB for repeated overtime checks. */
	let sentKey: string | null = null;

	const deliver = (event: PushEvent) => {
		if (event.key === sentKey) return;
		const send = async () => {
			// Claim first, even with nobody subscribed: a device that subscribes later must not
			// get this (by then stale) event on the next timer change.
			const claimed = await claimEvent(event.key);
			sentKey = event.key;
			if (!claimed || !(await hasSubscriptions())) return;
			await sendTimerPush(event);
			jobOk('push');
		};
		track(send().catch((err) => jobFailed('push', err, 'push: timer notification failed')));
	};

	const check = () => track(checkNow());
	const checkNow = async () => {
		timeout = null;
		try {
			// Rolls a pomodoro run over (→ publishPhaseEnd + publishTimer → re-armed below).
			arm(await getTimerSnapshot());
			jobOk('push');
		} catch (err) {
			// Never stops the scheduler: retry in 30 s (logged once per failure streak).
			jobFailed('push', err, 'push: timer check failed');
			if (!stopped) timeout = setTimeout(check, 30_000);
		}
	};

	function arm(snapshot: TimerSnapshot): void {
		if (timeout) clearTimeout(timeout);
		timeout = null;
		if (stopped) return;
		const event = nextPushEvent(snapshot);
		if (!event) {
			armedKey = null;
			return;
		}
		const now = Date.now();
		if (event.kind === 'countdownDone' && event.at <= now) {
			// Overtime: nothing rolls over, the event stays "due" — send (once) and stop here.
			armedKey = null;
			deliver(event);
			return;
		}
		const retry = event.at <= now && armedKey === event.key;
		armedKey = event.key;
		timeout = setTimeout(check, armDelay(event, now, retry));
	}

	const offTimer = subscribeTimer(arm);
	const offPhase = subscribePhaseEnd(deliver);
	g[KEY] = {
		async stop() {
			stopped = true;
			offTimer();
			if (timeout) clearTimeout(timeout);
			timeout = null;
			// A check may still announce a phase end; that push is waited for as well.
			while (running.size > 0) await Promise.all(running);
			offPhase();
		}
	};
	// Re-arm from the DB: rolls over what ended while the server was down (sent if not yet).
	check();
}

/**
 * The server stops: no further checks (the next start sends what becomes due meanwhile).
 * Resolves once what is under way is done.
 */
export async function stopPushScheduler(): Promise<void> {
	await (globalThis as Global)[KEY]?.stop();
}
