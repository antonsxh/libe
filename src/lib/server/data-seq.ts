/**
 * The data sequence: a server-wide counter that orders task mutations against page loads, so
 * the client's optimistic overlay (`#lib/optimistic.ts`, `#lib/pending.svelte.ts`) knows when
 * fresh data already contains a change it made.
 *
 * A mutation bumps the counter **after** its write committed and answers the new value
 * (`seq` in the action data / JSON); a page load reads the counter **before** its first query
 * and returns it as `data.seq`. So `data.seq >= mutation.seq` means the load started after the
 * write was visible: the overlay entry can go. The counter starts at the boot time in ms, so
 * it keeps rising across server restarts (a client's older entries are always covered).
 * One process serves the app (adapter-node), so an in-memory counter is enough.
 */
import { isActionFailure } from '@sveltejs/kit';

let seq = Date.now();

/** The counter now — read at the start of a page load. */
export function dataSeq(): number {
	return seq;
}

/** A write committed: the next value (answered to the client as `seq`). */
export function bumpSeq(): number {
	seq = Math.max(seq + 1, Date.now());
	return seq;
}

/**
 * A form action that answers `{ seq }` (merged into its own success data) after it ran. A
 * failure (`fail(…)`) changed nothing and is passed through untouched.
 */
export function stamped<E, R>(action: (event: E) => R | Promise<R>) {
	return async (event: E) => {
		const result = await action(event);
		if (isActionFailure(result)) return result;
		const data = (result ?? {}) as Record<string, unknown>;
		return { ...data, seq: bumpSeq() } as Exclude<R, void | undefined> & { seq: number };
	};
}

/** {@link stamped} for every action of a map. */
export function stampedAll<A extends Record<string, (event: never) => unknown>>(actions: A): A {
	return Object.fromEntries(
		Object.entries(actions).map(([name, action]) => [name, stamped(action)])
	) as unknown as A;
}
