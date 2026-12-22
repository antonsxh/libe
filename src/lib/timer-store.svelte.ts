/**
 * Client view of the server timer — one instance per app (created in the root layout and
 * shared via context, so SSR requests never share state).
 *
 * - Seeded with the snapshot from the root layout `load`, then kept fresh by one SSE
 *   connection (`/api/timer/stream`, reconnect with exponential backoff). A stream that stays
 *   silent past its pings (`streamSilentMs`, 45 s by default) is dead without having errored —
 *   the network dropped under it — and is replaced at once.
 * - Renders from server timestamps: `serverNow = Date.now() + offset`, where the offset comes
 *   from each snapshot's `now`. A local 250 ms tick only advances the clock — the client never
 *   decides state; every mutation goes through `POST /api/timer`.
 * - When the active session changes (completed, stopped, a pomodoro round rolled over) the
 *   page data is refreshed so logged times / done states update.
 */
import { getContext, setContext, untrack } from 'svelte';
import { refreshAll } from '$app/navigation';
import {
	STREAM_HEARTBEAT_MS,
	streamSilentMs,
	timerView,
	type TimerMode,
	type TimerSnapshot,
	type TimerView,
	type SimpleAction
} from '#lib/timer.ts';
import type { I18n } from '#lib/i18n/index.ts';

export interface TaskRef {
	id: string;
	title: string;
}

/** What "Log time…" is about: a task, or none yet (the command palette). */
export type LogTarget = TaskRef | { id: null };

export interface StartRequest {
	task: TaskRef;
	mode: TimerMode;
	/** undefined = task default, null = stopwatch. */
	plannedMin?: number | null;
}

export type ActResult = { ok: true } | { ok: false; code: string; error: string };

const STREAM_URL = '/api/timer/stream';
const API_URL = '/api/timer';
const TICK_MS = 250;
/**
 * Idle keep-alive: with no active timer the clock only advances about every IDLE_TICK_MS —
 * the live deriveds (goal ring, streak) do not need 4 Hz, only the day roll-over and the
 * resumption matter (`apply()` resets `clientNow` when a snapshot arrives).
 */
const IDLE_TICK_MS = 15_000;
const MAX_BACKOFF_MS = 30_000;
/**
 * `GET /api/timer` gives up after this long: on a dead connection the request would otherwise
 * wait for many minutes (and keep one of the browser's few connections to the server).
 */
const REFRESH_TIMEOUT_MS = 10_000;
/** Hidden longer than this → also refresh page data when coming back. */
const LONG_HIDDEN_MS = 5 * 60_000;
/** Hidden longer than this → reopen the SSE stream even if it still looks open. */
const SHORT_HIDDEN_MS = 15_000;

/**
 * The desktop app is unpairing (Settings → Desktop app): it revokes the device, which closes
 * the live stream, and then shows its own pairing page. Heading for the server's `/pair` meanwhile
 * would race it, so the page stays put.
 */
let unpairing = false;
export function setUnpairing(on: boolean) {
	unpairing = on;
}

/** The device was revoked / its cookie is gone: full reload into the pairing page. */
function toPairing() {
	if (unpairing) return;
	const next = location.pathname + location.search;
	location.assign(next === '/' ? '/pair' : `/pair?next=${encodeURIComponent(next)}`);
}

export class TimerStore {
	snapshot = $state() as TimerSnapshot;
	/** serverNow − clientNow, from the latest snapshot. */
	offset = $state(0);
	clientNow = $state(Date.now());
	connected = $state(false);
	busy = $state(false);
	/** Last failed mutation (shown inline by the focus screen). */
	error = $state<string | null>(null);
	/** A start that was rejected because another timer is active → "Stop current and start this?". */
	switchRequest = $state<(StartRequest & { navigate: boolean }) | null>(null);
	/** The open "Log time…" dialog: its task, or `{ id: null }` to pick one in the dialog. */
	logTarget = $state<LogTarget | null>(null);
	/** Task whose "Edit task" dialog is open (`EditTaskDialog`, rendered by the root layout). */
	editTarget = $state<TaskRef | null>(null);

	/** The server's copy of the subscribed calendars (`event: feeds`; see `followFeeds`). */
	feedSeq = $state(0);

	serverNow = $derived(this.clientNow + this.offset);
	timer = $derived(this.snapshot.timer);
	settings = $derived(this.snapshot.settings);
	view: TimerView | null = $derived(
		this.snapshot.timer
			? timerView(this.snapshot.timer, this.snapshot.settings, this.serverNow)
			: null
	);

	/** Snapshot (`now`) we already asked the server to roll forward. */
	#nudgedFor: number | null = null;
	#lastNudge = 0;
	/** Set on `beforeunload`: a refresh started now would only be aborted by the unload. */
	#unloading = false;
	#refreshQueued = false;

	/** Messages of the current UI language (live view, see `useI18n`). */
	#t: I18n;

	constructor(initial: TimerSnapshot, t: I18n) {
		this.#t = t;
		this.snapshot = initial;
		this.offset = initial.now - Date.now();
	}

	/** Take a snapshot unless it is older than the one shown. */
	apply(snap: TimerSnapshot, receivedAt = Date.now()): void {
		untrack(() => {
			const prev = this.snapshot;
			if (snap.rev < prev.rev) return;
			const key = (s: TimerSnapshot) => `${s.timer?.task.id ?? ''}|${s.timer?.session?.id ?? ''}`;
			const changedSession = key(prev) !== key(snap);
			this.snapshot = snap;
			this.offset = snap.now - receivedAt;
			this.clientNow = receivedAt;
			if (changedSession) this.#queueRefresh();
		});
	}

	/**
	 * A page shows the subscribed calendars as of `shown` (`data.feedSeq`): once the server has
	 * fetched other events, load the page data again.
	 */
	followFeeds(shown: number) {
		if (this.feedSeq > shown) this.#queueRefresh();
	}

	#queueRefresh() {
		if (this.#refreshQueued || this.#unloading || typeof window === 'undefined') return;
		this.#refreshQueued = true;
		queueMicrotask(() => {
			this.#refreshQueued = false;
			// Navigating away / reloading aborts the refresh — nothing to recover.
			refreshAll().catch(() => {});
		});
	}

	/**
	 * Open the SSE stream and the local tick; returns the cleanup. Call once (root layout).
	 * `onStuck`: a reopened stream stayed silent, too — the page can't reach the server on any
	 * connection (offline, or the webview keeps using connections that died with the network).
	 * Called again after every further silent stream. `heartbeatMs`: how often the stream pings
	 * (root layout data; shorter only in tests) — its silence threshold follows.
	 */
	connect(opts: { onStuck?: () => void; heartbeatMs?: number } = {}): () => void {
		const silentMs = streamSilentMs(opts.heartbeatMs ?? STREAM_HEARTBEAT_MS);
		let source: EventSource | null = null;
		let retry: ReturnType<typeof setTimeout> | undefined;
		let attempt = 0;
		let stopped = false;
		/** When the current stream was opened or last delivered an event (`timer`, `feeds`, `ping`). */
		let heardAt = 0;
		/** Streams in a row that stayed silent without erroring. */
		let silent = 0;

		const open = () => {
			if (stopped) return;
			source?.close();
			source = new EventSource(STREAM_URL);
			heardAt = Date.now();
			const alive = () => {
				heardAt = Date.now();
				silent = 0;
				attempt = 0;
				this.connected = true;
			};
			source.addEventListener('ping', alive);
			source.addEventListener('feeds', (e) => {
				alive();
				this.feedSeq = Number((e as MessageEvent<string>).data) || 0;
			});
			source.addEventListener('timer', (e) => {
				alive();
				try {
					this.apply(JSON.parse((e as MessageEvent<string>).data) as TimerSnapshot);
				} catch {
					// ignore a malformed frame; the next push replaces it
				}
			});
			source.onerror = () => {
				silent = 0;
				this.connected = false;
				source?.close();
				source = null;
				if (stopped) return;
				// A revoked device gets 401s: `refresh()` notices and sends it to /pair.
				void this.refresh();
				const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt++);
				retry = setTimeout(open, delay);
			};
		};
		open();

		/**
		 * iOS (and other mobile browsers) silently kill background connections and freeze
		 * timers. Coming back to the page — tab visible again, restored from the back/forward
		 * cache, network back — reconnects at once and resyncs the snapshot, instead of
		 * waiting for a backoff timer that may have been frozen.
		 */
		let hiddenAt: number | null = null;
		const revive = () => {
			if (stopped) return;
			// A short tab switch on desktop keeps a healthy stream; anything longer (or a
			// stream that is already gone) reconnects — iOS may leave a dead socket "open".
			const away = hiddenAt === null ? Infinity : Date.now() - hiddenAt;
			if (!source || source.readyState !== EventSource.OPEN || away > SHORT_HIDDEN_MS) {
				clearTimeout(retry);
				attempt = 0;
				open();
			}
			void this.refresh();
			// After a long absence other devices may have changed lists, too.
			if (hiddenAt !== null && Date.now() - hiddenAt > LONG_HIDDEN_MS) this.#queueRefresh();
			hiddenAt = null;
		};
		const onVisibility = () => {
			if (document.visibilityState === 'hidden') hiddenAt ??= Date.now();
			else revive();
		};
		const onPageShow = (e: PageTransitionEvent) => {
			if (e.persisted) revive();
		};
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('pageshow', onPageShow);
		window.addEventListener('online', revive);

		// A reload can make the server roll a pomodoro forward and push to *this* (old)
		// document; don't start a data refresh the unload would abort. Reset in case the
		// unload doesn't happen (e.g. a download link).
		const onUnload = () => {
			this.#unloading = true;
			setTimeout(() => (this.#unloading = false), 3000);
		};
		window.addEventListener('beforeunload', onUnload);

		const tick = setInterval(() => {
			// Silent past its pings: the connection is gone even though it never errored (the
			// network dropped without closing it). Replace it and catch up on what was missed.
			if (source && Date.now() - heardAt > silentMs) {
				this.connected = false;
				clearTimeout(retry);
				open();
				void this.refresh();
				if (++silent >= 2) opts.onStuck?.();
			}
			// Idle gating: with no timer the clock only advances every IDLE_TICK_MS (the
			// deriveds that read `serverNow` then re-run ~once per 15 s instead of 4×/s).
			// `apply()` resets `clientNow` when a snapshot arrives, so a starting timer is
			// live again at once; the keep-alive tick still crosses midnight.
			if (this.snapshot.timer || Date.now() - this.clientNow >= IDLE_TICK_MS) {
				this.clientNow = Date.now();
			}
			this.#maybeNudge();
		}, TICK_MS);

		return () => {
			stopped = true;
			clearTimeout(retry);
			clearInterval(tick);
			window.removeEventListener('beforeunload', onUnload);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('pageshow', onPageShow);
			window.removeEventListener('online', revive);
			source?.close();
			this.connected = false;
		};
	}

	/**
	 * A pomodoro phase just ended locally: ask the server to roll the run forward (it persists
	 * the round and broadcasts to every client). Display already shows the projected phase.
	 */
	#maybeNudge() {
		const { stale, snapNow } = untrack(() => ({
			stale: this.view?.stale ?? false,
			snapNow: this.snapshot.now
		}));
		const t = Date.now();
		// Once per snapshot, at most every second (clock-offset jitter near the boundary).
		if (!stale || this.#nudgedFor === snapNow || t - this.#lastNudge < 1000) return;
		this.#nudgedFor = snapNow;
		this.#lastNudge = t;
		void this.refresh();
	}

	async refresh(): Promise<void> {
		try {
			const res = await fetch(API_URL, {
				headers: { accept: 'application/json' },
				signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS)
			});
			if (res.status === 401) return toPairing();
			if (res.ok) this.apply((await res.json()) as TimerSnapshot);
		} catch {
			// offline or timed out — the SSE reconnect will catch up
		}
	}

	async act(body: Record<string, unknown>): Promise<ActResult> {
		this.busy = true;
		try {
			const res = await fetch(API_URL, {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify(body)
			});
			if (res.status === 401) {
				toPairing();
				return { ok: false, code: 'unauthorized', error: this.#t.errors.notPaired };
			}
			const data = (await res.json().catch(() => null)) as
				{ ok: true; snapshot: TimerSnapshot } | { ok: false; code: string; error: string } | null;
			if (!data) {
				this.error = this.#t.common.requestFailed(res.status);
				return { ok: false, code: 'http', error: this.error };
			}
			if (data.ok) {
				this.error = null;
				this.apply(data.snapshot);
				return { ok: true };
			}
			if (data.code !== 'conflict') this.error = data.error;
			return data;
		} catch {
			this.error = this.#t.common.networkError;
			return { ok: false, code: 'network', error: this.error };
		} finally {
			this.busy = false;
		}
	}

	command(action: SimpleAction): Promise<ActResult> {
		return this.act({ action });
	}

	/**
	 * Start a timer for a task. If another one is active, the request is parked in
	 * `switchRequest` (the root layout asks "Stop current and start this?") and false returned.
	 */
	async start(req: StartRequest, opts: { replace?: boolean; navigate?: boolean } = {}) {
		const res = await this.act({
			action: 'start',
			taskId: req.task.id,
			mode: req.mode,
			plannedMin: req.plannedMin,
			replace: opts.replace ?? false
		});
		if (!res.ok && res.code === 'conflict') {
			this.switchRequest = { ...req, navigate: opts.navigate ?? false };
		}
		return res.ok;
	}
}

const KEY = Symbol('timer-store');

export function setTimerStore(store: TimerStore): TimerStore {
	return setContext(KEY, store);
}

export function useTimer(): TimerStore {
	const store = getContext<TimerStore | undefined>(KEY);
	if (!store) throw new Error('useTimer() outside the root layout');
	return store;
}
