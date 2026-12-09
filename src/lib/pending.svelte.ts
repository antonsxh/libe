/**
 * The client's pending task mutations — the optimistic overlay's state (pure rules in
 * `#lib/optimistic.ts`). One store per app (context, created in the root layout; SSR-safe):
 *
 * - `begin(mutations)` on the tap: the pages' `$derived` views apply it at once.
 * - Requests go out **one after another** (`turn`), so two quick taps reach the server in the
 *   order they were made and a later one never overtakes an earlier one.
 * - `settle(key, seq)` when the server answered OK: the entry stays until page data stamped
 *   with that `seq` or later is on screen (`prune`, called by the page) — no flicker back while
 *   the refresh is on its way, and a refresh that started earlier can't undo it.
 * - `rollback(key)` when the server refused: the entry goes, the page shows the server's data
 *   again, and `notice` says so unobtrusively (the root layout shows it).
 *
 * Only pending mutations live here — never task data. `enhanceOptimistic` wraps a form's
 * `use:enhance` with this cycle; forms keep working without JS.
 */
import { getContext, setContext } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { applyAction, type SubmitFunction } from '$app/forms';
import { refreshAll } from '$app/navigation';
import { todayISO } from '#lib/dates.ts';
import {
	activeMutations,
	isTempId,
	swapId,
	unsettled,
	type PendingEntry,
	type TaskLike,
	type TaskMutation
} from '#lib/optimistic.ts';

/** How long a request waits for the one before it at most (a lost answer never blocks all). */
const TURN_TIMEOUT_MS = 15_000;
/** How long the notice of a refused change stays. */
const NOTICE_MS = 5_000;

/** The texts the store needs (the app's `t`, reactive to a language switch). */
type PendingTexts = {
	common: { changeUndone: string; timerStopped: (min: number) => string };
};

export class PendingStore {
	entries = $state<PendingEntry[]>([]);
	/** A short message after a refused change (`null` = none). */
	notice = $state<string | null>(null);

	#next = 1;
	#tail: Promise<void> = Promise.resolve();
	/** Real id → the temporary id its row was first rendered with (stable `{#each}` keys). */
	#aliases = new SvelteMap<string, string>();
	/** Tasks moved on this page (`changedHere`). */
	#changed = new SvelteSet<string>();
	#noticeTimer: ReturnType<typeof setTimeout> | undefined;
	#t: PendingTexts;

	constructor(t: PendingTexts) {
		this.#t = t;
	}

	/**
	 * `use:enhance={pending.enhance(() => [mutation])}` — an optimistic form with the default
	 * notice (see {@link enhanceOptimistic}).
	 */
	enhance(
		mutations: OptimisticOptions['mutations'],
		opts: Omit<OptimisticOptions, 'mutations' | 'notice'> = {}
	) {
		return enhanceOptimistic(this, { notice: this.#t.common.changeUndone, mutations, ...opts });
	}

	/** The default notice of a refused change. */
	get undoneText(): string {
		return this.#t.common.changeUndone;
	}

	/** The notice after checking a task off stopped its running timer (the time is kept). */
	timerStopped(min: number): void {
		this.say(this.#t.common.timerStopped(min));
	}

	/** The mutations to show over page data stamped `dataSeq`. */
	active<T extends TaskLike>(dataSeq: number | undefined): TaskMutation<T>[] {
		return activeMutations(this.entries, dataSeq) as TaskMutation<T>[];
	}

	/** A tap: show `mutations` now. Returns the entry's key. */
	begin(mutations: TaskMutation<TaskLike>[]): number {
		const key = this.#next++;
		for (const m of mutations) if (m.type === 'move') this.#changed.add(m.id);
		this.entries = [...this.entries, { key, mutations, seq: null }];
		return key;
	}

	/**
	 * The server confirmed entry `key` with `seq`. `realId`: an add's new id — the temporary
	 * id is swapped in every pending mutation, and the row keeps its render key.
	 */
	settle(key: number, seq: number, realId?: string): void {
		const entry = this.entries.find((e) => e.key === key);
		const add = entry?.mutations.find((m) => m.type === 'add');
		const tempId = add?.type === 'add' ? add.task.id : null;
		this.entries = this.entries.map((e) => {
			const mutations = tempId && realId ? swapId(e.mutations, tempId, realId) : e.mutations;
			return e.key === key ? { ...e, mutations, seq } : { ...e, mutations };
		});
		if (tempId && realId) this.#aliases.set(realId, tempId);
	}

	/** The server refused entry `key` (or could not be reached): undo it. */
	rollback(key: number, notice?: string): void {
		this.entries = this.entries.filter((e) => e.key !== key);
		if (notice) this.say(notice);
	}

	/** Page data stamped `dataSeq` is on screen: drop what it contains. */
	prune(dataSeq: number | undefined): void {
		if (dataSeq === undefined) return;
		const keep = unsettled(this.entries, dataSeq);
		if (keep.length !== this.entries.length) this.entries = keep;
	}

	/** Render key of a task row: an added row keeps its temporary id after the swap. */
	keyOf(id: string): string {
		return this.#aliases.get(id) ?? id;
	}

	/**
	 * A row added or moved on this page: folded lists keep it shown, so a task added to (or
	 * dropped at) the end of a long list doesn't disappear behind "Show N more".
	 */
	changedHere(id: string): boolean {
		return isTempId(id) || this.#changed.has(id) || this.#aliases.has(id);
	}

	/** Is a request of this store still running? */
	get busy(): boolean {
		return this.entries.some((e) => e.seq === null);
	}

	say(message: string): void {
		this.notice = message;
		clearTimeout(this.#noticeTimer);
		this.#noticeTimer = setTimeout(() => (this.notice = null), NOTICE_MS);
	}

	/**
	 * Wait for the requests before this one (`ready`), then send; call `done` once the answer
	 * is in. FIFO across the whole app.
	 */
	turn(): { ready: Promise<void>; done: () => void } {
		let done!: () => void;
		const mine = new Promise<void>((resolve) => (done = resolve));
		const before = this.#tail;
		const ready = Promise.race([
			before,
			new Promise<void>((resolve) => setTimeout(resolve, TURN_TIMEOUT_MS))
		]);
		this.#tail = before.then(() => mine);
		return { ready, done };
	}

	/**
	 * A non-form request (e.g. the edit dialog's `PATCH`) in the same cycle: shows `mutations`,
	 * waits its turn, runs `send` (`{ seq }` on success), then settles or rolls back.
	 */
	async run(
		mutations: TaskMutation<TaskLike>[],
		send: () => Promise<{ ok: true; seq: number } | { ok: false; message: string }>,
		refresh: () => Promise<void>
	): Promise<boolean> {
		const key = this.begin(mutations);
		const { ready, done } = this.turn();
		await ready;
		let answer: Awaited<ReturnType<typeof send>>;
		try {
			answer = await send();
		} catch {
			answer = { ok: false, message: '' };
		} finally {
			done();
		}
		if (!answer.ok) {
			this.rollback(key, answer.message || this.undoneText);
			return false;
		}
		this.settle(key, answer.seq);
		await refresh();
		return true;
	}
}

const KEY = Symbol('pending');

export function setPendingStore(store: PendingStore): PendingStore {
	return setContext(KEY, store);
}

export function usePending(): PendingStore {
	return getContext<PendingStore>(KEY);
}

/** What an optimistic form does with the server's answer. */
export interface OptimisticOptions {
	/** The mutations for this submit (`null` = not optimistic: wait for the answer as before). */
	mutations: (formData: FormData) => TaskMutation<TaskLike>[] | null;
	/** Message for a refused change (an `error` result, or a `failure` nobody handles). */
	notice: string;
	/**
	 * A `failure` the caller shows itself (a validation echo, the delete confirmation): the
	 * entry is rolled back and `update()` applies the failure as usual; return true to skip the
	 * notice.
	 */
	onfailure?: (data: Record<string, unknown> | undefined) => boolean | void;
	/** Runs on the tap, after the overlay (e.g. close a menu, clear a field). */
	ontap?: () => void;
	/** After a success was applied. */
	onsuccess?: () => void;
	/** Keep the form's fields after a success (default: the browser-like reset). */
	reset?: boolean;
}

/**
 * `use:enhance={enhanceOptimistic(pending, {...})}`: the overlay on the tap, the request in
 * its turn, then settle (+ the usual refresh) or rollback (+ the failure applied / a notice).
 */
export function enhanceOptimistic(
	pending: PendingStore,
	opts: OptimisticOptions
): SubmitFunction<Record<string, unknown>, Record<string, unknown>> {
	return async ({ formData }) => {
		const mutations = opts.mutations(formData);
		const key = mutations ? pending.begin(mutations) : null;
		opts.ontap?.();
		const { ready, done } = pending.turn();
		await ready;
		return async ({ result, update }) => {
			done();
			if (result.type === 'success' || result.type === 'redirect') {
				if (key !== null) {
					const seq = Number(result.type === 'success' ? result.data?.seq : NaN);
					const id = result.type === 'success' ? result.data?.id : undefined;
					// No receipt (an old server): the entry goes with the next data.
					pending.settle(
						key,
						Number.isFinite(seq) ? seq : 0,
						typeof id === 'string' ? id : undefined
					);
				}
				// Checking a task off stopped its timer: say so (its time is kept).
				const stopped = result.type === 'success' ? result.data?.stoppedMin : undefined;
				if (typeof stopped === 'number') pending.timerStopped(stopped);
				// A refresh only after the last queued change — the earlier ones are in it too.
				await update({ reset: opts.reset ?? true, refreshAll: !pending.busy });
				opts.onsuccess?.();
				return;
			}
			if (key !== null) pending.rollback(key);
			if (result.type === 'failure') {
				const handled = opts.onfailure?.(result.data);
				if (key !== null && !handled) pending.say(opts.notice);
				// Refreshed even though it failed: confirmed changes queued before may still wait
				// for their data, and the rows show the server's state again.
				await update({ reset: false, refreshAll: key !== null && !pending.busy });
				return;
			}
			if (key === null) return void (await applyAction(result));
			// `error` (server error, no connection): stay on the page — no error page for a lost tap.
			pending.say(opts.notice);
			if (!pending.busy) await refreshAll().catch(() => {});
		};
	};
}

/**
 * The mutation of a `moveTo` form (drag & drop, "Move to today"): `taskId`, `day` ('' = the
 * backlog), `beforeId` ('' = the end of the list).
 */
export function moveToMutation(form: FormData): TaskMutation<TaskLike>[] | null {
	const id = String(form.get('taskId') ?? '');
	if (!id) return null;
	const day = String(form.get('day') ?? '');
	const before = String(form.get('beforeId') ?? '');
	return [{ type: 'move', id, day: day || null, beforeId: before || null }];
}

/**
 * The mutation of a `toggle` form: `taskId` and `done` (1|0, the state the tap asks for —
 * rendered as the opposite of the row's), so it always reads the row as it is on screen.
 * A checked backlog task moves to `today` (pass the server's; default: the browser's).
 */
export function toggleMutation(
	form: FormData,
	today = todayISO()
): TaskMutation<TaskLike>[] | null {
	const id = String(form.get('taskId') ?? '');
	const done = String(form.get('done') ?? '');
	if (!id || (done !== '1' && done !== '0')) return null;
	return [
		{ type: 'patch', id, patch: { doneAt: done === '1' ? new Date() : null }, doneDay: today }
	];
}

/** The mutation of a form whose `taskId` moves to `day` (`null` = the backlog). */
export function moveTaskMutation(day: string | null) {
	return (form: FormData): TaskMutation<TaskLike>[] | null => {
		const id = String(form.get('taskId') ?? '');
		return id ? [{ type: 'move', id, day }] : null;
	};
}
