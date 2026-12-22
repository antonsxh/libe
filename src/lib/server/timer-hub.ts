/**
 * In-process pub/sub for timer snapshots (SSE fan-out, push scheduler), new copies of the
 * subscribed calendars and pomodoro phase ends.
 *
 * libe runs as a single server process, so a module-level listener set is enough: every
 * mutation publishes the fresh snapshot to all open `/api/timer/stream` connections. With
 * several processes/instances this would need a shared channel (e.g. Postgres LISTEN/NOTIFY).
 */
import { STREAM_HEARTBEAT_MS, type TimerSnapshot } from '#lib/timer.ts';
import type { PushEvent } from '#lib/push.ts';
import { log } from '#lib/server/log.ts';
import { LIBE_STREAM_HEARTBEAT_TEST_MS } from '$app/env/private';

/**
 * How often the timer stream pings: `STREAM_HEARTBEAT_MS`, or a shorter test value
 * (`LIBE_STREAM_HEARTBEAT_TEST_MS`, e2e only). Pages get it with the root layout data and count
 * a stream dead after `streamSilentMs` of it.
 */
export const streamHeartbeatMs = (): number => LIBE_STREAM_HEARTBEAT_TEST_MS ?? STREAM_HEARTBEAT_MS;

type Listener = (snapshot: TimerSnapshot) => void;

const listeners = new Set<Listener>();

export function subscribeTimer(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

let rev = Date.now();
let published = 0;

/**
 * The next snapshot's `rev`: snapshots are read one after another (`lockTimer`), so the higher
 * one is the newer one, whenever it is sent. Starts at the boot time, like the data sequence.
 */
export function nextTimerRev(): number {
	return (rev = Math.max(rev + 1, Date.now()));
}

export function publishTimer(snapshot: TimerSnapshot): void {
	// Read before one that is already out.
	if (snapshot.rev < published) return;
	published = snapshot.rev;
	for (const listener of listeners) {
		try {
			listener(snapshot);
		} catch {
			// A broken connection must not stop the others; its stream cleans up on abort.
		}
	}
}

// ─── Subscribed calendars ───────────────────────────────────────────────────

/**
 * Which copy of the subscribed calendars the server has: rises when a refresh in the background
 * brought other events. A page load reads it before its queries (`data.feedSeq`), the stream
 * sends it on connect and on every change, so a page that shows an older copy loads its data
 * again. Starts at the boot time, like the data sequence (`data-seq.ts`).
 */
let feeds = Date.now();
const feedListeners = new Set<(seq: number) => void>();

export const feedSeq = (): number => feeds;

export function subscribeFeeds(listener: (seq: number) => void): () => void {
	feedListeners.add(listener);
	return () => {
		feedListeners.delete(listener);
	};
}

export function publishFeeds(): void {
	feeds = Math.max(feeds + 1, Date.now());
	for (const listener of feedListeners) listener(feeds);
}

// ─── Phase ends (Web Push) ──────────────────────────────────────────────────

type PhaseEndListener = (event: PushEvent) => void;

const phaseEndListeners = new Set<PhaseEndListener>();

/**
 * A pomodoro phase ended on its own and the rollover was committed (`server/timer.ts` →
 * `materialize`). The push scheduler listens; whoever triggered the rollover (its own timeout,
 * a client's `GET /api/timer`, a mutation) doesn't matter.
 */
export function subscribePhaseEnd(listener: PhaseEndListener): () => void {
	phaseEndListeners.add(listener);
	return () => {
		phaseEndListeners.delete(listener);
	};
}

export function publishPhaseEnd(event: PushEvent): void {
	for (const listener of phaseEndListeners) {
		try {
			listener(event);
		} catch (err) {
			log.error('phase-end listener failed', { err });
		}
	}
}
