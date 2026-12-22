/**
 * World "taps": one phone, one server, a slow network. Someone taps faster than the server
 * answers; requests, answers and page refreshes overtake each other.
 *
 * Real: `PendingStore` + `enhanceOptimistic` (`#lib/pending.svelte.ts`), the overlay
 * (`#lib/optimistic.ts`, `overlayHome`), the order rules (`#lib/ordering.ts`).
 * Stand-ins, each a few lines and with the original's timing: the server's task list
 * (`server/tasks.ts`), its data sequence (`server/data-seq.ts`: bumped after the commit, read
 * before a load's first query) and SvelteKit's `refreshAll` (only the newest one is shown).
 */
import { env } from './load.ts';
import { broken, canon, count, forall, implies, same, type Rule } from './math.ts';
import type { World } from './explore.ts';
import type { TaskMutation } from '#lib/optimistic.ts';

const { enhanceOptimistic, PendingStore } = await import('#lib/pending.svelte.ts');
const { overlayHome } = await import('#lib/optimistic-views.ts');
const { dropIntoList, mergeDayLists, moveWithinGroup, orderAtBottom, orderAtTop } =
	await import('#lib/ordering.ts');

const TODAY = '2026-12-03';
const TOMORROW = '2026-12-04';
const DONE = new Date('2026-12-03T10:00:00Z');

interface Task {
	id: string;
	title: string;
	kind: 'quest' | 'other';
	questId: string | null;
	day: string | null;
	doneAt: Date | null;
	order: number;
}

/** What a person can do to the list; tasks are named by title (an added one has no id yet). */
export type Tap =
	| { do: 'check' | 'uncheck' | 'up' | 'down' | 'delete'; task: string }
	| { do: 'move'; task: string; day: string | null; before?: string }
	| { do: 'add'; task: string; at: 'top' | 'bottom' };

const say = (t: Tap) =>
	`${t.do} ${t.task}` +
	(t.do === 'move' ? ` to ${t.day ?? 'backlog'}${t.before ? ` before ${t.before}` : ''}` : '') +
	(t.do === 'add' ? ` at the ${t.at}` : '');

const START: Task[] = (['a', 'b', 'c'] as const)
	.map((title, order): Task => ({
		id: `id-${title}`,
		title,
		kind: 'quest',
		questId: 'q',
		day: TODAY,
		doneAt: null,
		order
	}))
	.concat({
		id: 'id-d',
		title: 'd',
		kind: 'quest',
		questId: 'q',
		day: null,
		doneAt: null,
		order: 0
	});

/* ── The server's list ─────────────────────────────────────────────────────────────── */

const inOrder = (tasks: readonly Task[], day: string | null) =>
	tasks.filter((t) => t.day === day).sort((a, b) => a.order - b.order);

/** `server/tasks.ts` in memory: what `tap` does to the stored tasks. */
function serve(tasks: readonly Task[], tap: Tap): Task[] {
	const task = tasks.find((t) => t.title === tap.task);
	const put = (next: Task) => tasks.map((t) => (t.id === next.id ? next : t));
	const bottom = (day: string | null) => orderAtBottom(inOrder(tasks, day).at(-1)?.order);
	const renumbered = (list: readonly Task[]) => {
		const place = new Map(list.map((t, order) => [t.id, { ...t, order }]));
		return tasks.map((t) => place.get(t.id) ?? t);
	};
	if (tap.do === 'add') {
		const list = inOrder(tasks, TODAY);
		const order = tap.at === 'top' ? orderAtTop(list[0]?.order) : bottom(TODAY);
		const id = `id-${tap.task}`;
		return [
			...tasks,
			{ id, title: tap.task, kind: 'quest', questId: 'q', day: TODAY, doneAt: null, order }
		];
	}
	if (!task) return tasks.slice();
	switch (tap.do) {
		case 'check':
			if (task.doneAt) return tasks.slice();
			return put(
				task.day === null
					? { ...task, doneAt: DONE, day: TODAY, order: bottom(TODAY) }
					: { ...task, doneAt: DONE }
			);
		case 'uncheck':
			return put({ ...task, doneAt: null });
		case 'delete':
			return tasks.filter((t) => t.id !== task.id);
		case 'up':
		case 'down': {
			const list = inOrder(tasks, task.day);
			const next = moveWithinGroup(list, task.id, tap.do, (a, b) => !a.doneAt === !b.doneAt);
			return next ? renumbered(next) : tasks.slice();
		}
		case 'move': {
			const before = tasks.find((t) => t.title === tap.before);
			if (!before)
				return task.day === tap.day
					? tasks.slice()
					: put({ ...task, day: tap.day, order: bottom(tap.day) });
			return renumbered(
				dropIntoList(inOrder(tasks, tap.day), { ...task, day: tap.day }, before.id)
			);
		}
	}
}

/** Home's lists of `tasks`, as its `load` returns them. */
function homeData(tasks: readonly Task[], seq: number) {
	const today = inOrder(tasks, TODAY);
	const open = today.filter((t) => !t.doneAt);
	return {
		seq,
		day: TODAY,
		questFilter: null,
		hideDone: false,
		dayCounts: { total: today.length, open: open.length },
		questTasks: [...open, ...today.filter((t) => t.doneAt)],
		otherTasks: [] as Task[],
		backlog: inOrder(tasks, null),
		otherBacklog: [] as Task[],
		overdue: [] as Task[]
	};
}

/** What a person can tell apart on the page: the rows of each group, in order. */
function visible(v: Pick<ReturnType<typeof homeData>, 'questTasks' | 'backlog' | 'dayCounts'>) {
	const names = (tasks: readonly Task[]) => tasks.map((t) => t.title);
	const groups = {
		open: names(v.questTasks.filter((t) => !t.doneAt)),
		done: names(v.questTasks.filter((t) => t.doneAt)),
		backlog: names(v.backlog)
	};
	return { ...groups, counts: v.dayCounts };
}
type Page = ReturnType<typeof visible>;
const GROUPS = ['open', 'done', 'backlog'] as const;
const rowsOf = (p: Page) => GROUPS.flatMap((g) => p[g]);
const twice = (p: Page) => new Set(rowsOf(p)).size < rowsOf(p).length;

/* ── The rules ─────────────────────────────────────────────────────────────────────── */

export interface TapsState {
	/** Taps so far that nobody refused, in the order they were made. */
	made: Tap[];
	/** What the page shows. */
	screen: Page;
	/** `made`, applied one after another to the list as it was: what the person asked for. */
	asked: Page;
	/** What the server has stored. */
	stored: Page;
	/** Taps still to come: 0 unless a row never became usable. */
	left: number;
	/** Entries of the overlay that are left. */
	pending: number;
	/** A change was refused and the page never said so. */
	silent: boolean;
	/** The network may break here: an answer got lost or a request waited too long. */
	rough: boolean;
}

export const TAPS_RULES: Rule<TapsState>[] = [
	{
		id: 'taps.instant',
		when: 'always',
		says: '□ (¬rough ⇒ ∀ g ∈ groups: set(screen.g) = set(asked.g)),  asked = fold(serve, start, made)',
		means: 'Every tap shows at once and never flickers back, whatever data arrives meanwhile.',
		holds: (s) =>
			implies(!s.rough, () =>
				forall(GROUPS, (g) => same([...new Set(s.screen[g])].sort(), s.asked[g].slice().sort()))
			)
	},
	{
		id: 'taps.once',
		when: 'always',
		says: '□ ∀ t ∈ tasks: |{ r ∈ rows(screen) : r = t }| ≤ 1',
		means: 'No task is ever on the page twice.',
		holds: (s) => forall(rowsOf(s.screen), (t) => count(rowsOf(s.screen), (r) => r === t) <= 1)
	},
	{
		id: 'taps.place',
		when: 'always',
		says: '□ (¬rough ∧ once ⇒ screen = asked)',
		means:
			'Rows are where they will stay (and counted right): nothing jumps when the data arrives.',
		holds: (s) => implies(!s.rough && !twice(s.screen), () => same(s.screen, s.asked))
	},
	{
		id: 'taps.converge',
		when: 'finally',
		says: '◇□ screen = stored',
		means: 'When everything has settled, the page shows what the server has, whatever got lost.',
		holds: (s) => same(s.screen, s.stored)
	},
	{
		id: 'taps.intent',
		when: 'finally',
		says: '◇□ (¬rough ⇒ stored = fold(serve, start, made))',
		means: 'The server ends up with the taps in the order they were made.',
		holds: (s) => implies(!s.rough, () => same(s.stored, s.asked))
	},
	{
		id: 'taps.clean',
		when: 'finally',
		says: '◇□ (|pending| = 0 ∧ left = 0)',
		means: 'Nothing optimistic is left over, and no row stays unusable.',
		holds: (s) => s.pending === 0 && s.left === 0
	},
	{
		id: 'taps.told',
		when: 'finally',
		says: '◇□ ∀ t ∈ refused: noticed(t)',
		means: 'A change that was undone is never undone silently.',
		holds: (s) => forall([s.silent], (silent) => !silent)
	}
];

/* ── The world ─────────────────────────────────────────────────────────────────────── */

export interface TapsSetup {
	taps: Tap[];
	/** The server may refuse the n-th request (500, nothing stored). */
	refuse?: number;
	/** The n-th request may be stored but its answer lost. */
	lose?: number;
	/** A request may give up waiting for the one before (`TURN_TIMEOUT_MS`). */
	impatient?: boolean;
	/** The page refreshes once on its own (another device, a timer event). */
	refresh?: boolean;
}

type Answer = { type: 'success'; data: Record<string, unknown> } | { type: 'error' };
interface Request {
	tap: Tap;
	state: 'waiting' | 'sent' | 'stored' | 'answered' | 'gone';
	seq?: number;
	answer?: (a: Answer) => void;
	giveUp?: () => void;
}
interface Load {
	seq: number;
	data?: ReturnType<typeof homeData>;
	show: (data: ReturnType<typeof homeData> | null) => void;
}

/** Let every promise that can continue do so. */
export const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

export function tapsWorld(setup: TapsSetup): () => World {
	return () => {
		let stored = START.slice();
		let seq = 1;
		let tapped = 0;
		let refreshed = !setup.refresh;
		let rough = false;
		let refusals = 0;
		let notices = 0;
		const made: Tap[] = [];
		const requests: Request[] = [];
		const loads: Load[] = [];
		let newest: Load | null = null;
		let data = homeData(stored, seq);

		const store = new PendingStore({ common: { changeUndone: 'undone', timerStopped: String } });
		const tell = store.say.bind(store);
		store.say = (message) => (notices++, tell(message));
		const screen = () => overlayHome(data, store.active<Task>(data.seq));
		const idOf = (title?: string) => {
			const v = screen();
			return [...v.questTasks, ...v.backlog].find((t) => t.title === title)?.id;
		};

		// The store's timers never run by themselves; the one that matters is an event.
		const giveUps: (() => void)[] = [];
		const realTimeout = globalThis.setTimeout;
		const steer = <T>(run: () => T): T => {
			globalThis.setTimeout = ((fn: () => void, ms: number) => {
				if (ms === 15_000) giveUps.push(fn);
				return 0;
			}) as unknown as typeof setTimeout;
			try {
				return run();
			} finally {
				globalThis.setTimeout = realTimeout;
			}
		};

		// SvelteKit's `_invalidate`: calls of one tick are one load; a newer one replaces it.
		let batch: Promise<void> | null = null;
		env.refreshAll = () =>
			(batch ??= Promise.resolve().then(async () => {
				batch = null;
				const fresh = await new Promise<ReturnType<typeof homeData> | null>((show) => {
					newest = { seq: -1, show };
					loads.push(newest);
				});
				if (fresh) data = fresh;
				// The page's `$effect` on `data.seq`.
				if (fresh) store.prune(fresh.seq);
			}));
		env.applyAction = async () => {};

		/** The mutation a row's form makes of the tap (`TodayRow`, `BacklogList`, `TaskAddForm`). */
		const mutation = (tap: Tap): TaskMutation<Task> => {
			const id = idOf(tap.task)!;
			switch (tap.do) {
				case 'check':
				case 'uncheck':
					return {
						type: 'patch',
						id,
						patch: { doneAt: tap.do === 'check' ? DONE : null },
						doneDay: TODAY
					};
				case 'up':
				case 'down': {
					const row = mergeDayLists(screen().questTasks, []).find((r) => r.task.id === id)!;
					return {
						type: 'reorder',
						id,
						dir: tap.do,
						past: tap.do === 'up' ? row.above : row.below
					};
				}
				case 'delete':
					return { type: 'delete', id };
				case 'move':
					return { type: 'move', id, day: tap.day, beforeId: idOf(tap.before) ?? null };
				case 'add':
					return {
						type: 'add',
						position: tap.at,
						task: {
							id: `id-${tap.task}`,
							title: tap.task,
							kind: 'quest',
							questId: 'q',
							day: TODAY,
							doneAt: null,
							order: 0
						}
					};
			}
		};
		/** A row is there and stored (`isNew` ones take no taps). */
		const tappable = (tap: Tap) => {
			if (tap.do === 'add') return true;
			const needed = [tap.task, ...(tap.do === 'move' && tap.before ? [tap.before] : [])];
			return forall(needed, (title) => {
				const id = idOf(title);
				return id !== undefined && !store.isNew(id);
			});
		};

		/** `use:enhance` around the store's callback, as in SvelteKit's `forms/client.js`. */
		async function submit(tap: Tap): Promise<void> {
			const request: Request = { tap, state: 'waiting' };
			requests.push(request);
			const before = giveUps.length;
			const sending = steer(() =>
				enhanceOptimistic(store, {
					notice: 'undone',
					mutations: () => [mutation(tap) as TaskMutation<never>]
				})({ formData: new FormData() } as never)
			);
			request.giveUp = giveUps[before];
			const callback = (await sending) as (o: unknown) => Promise<void>;
			const result = await new Promise<Answer>((answer) => {
				request.state = 'sent';
				request.answer = answer;
			});
			request.state = 'gone';
			await steer(() =>
				callback({
					result,
					update: async (o: { refreshAll?: boolean }) => {
						if (o.refreshAll ?? result.type === 'success') await env.refreshAll();
					}
				})
			);
		}

		const state = (): TapsState => ({
			made,
			screen: visible(screen()),
			asked: visible(homeData(made.reduce(serve, START), 0)),
			stored: visible(homeData(stored, 0)),
			left: setup.taps.length - tapped,
			pending: store.entries.length,
			silent: notices < refusals,
			rough
		});

		return {
			enabled() {
				const events: string[] = [];
				const tap = setup.taps[tapped];
				if (tap && tappable(tap)) events.push(`tap: ${say(tap)}`);
				if (!refreshed) events.push('page refreshes on its own');
				requests.forEach((r, i) => {
					if (r.state === 'waiting' && setup.impatient && r.giveUp)
						events.push(`request ${i} stops waiting`);
					if (r.state === 'sent') events.push(`request ${i} is stored`);
					if (r.state === 'sent' && setup.refuse === i) events.push(`request ${i} is refused`);
					if (r.state === 'stored' && r.seq === undefined) events.push(`request ${i} is stamped`);
					if (r.state === 'stored' && r.seq !== undefined) events.push(`answer ${i} arrives`);
					if (r.state === 'stored' && setup.lose === i) events.push(`answer ${i} is lost`);
				});
				loads.forEach((l, i) => {
					if (l.seq < 0) events.push(`load ${i} starts`);
					else if (!l.data) events.push(`load ${i} reads`);
					else events.push(`load ${i} arrives`);
				});
				return events;
			},
			async step(event) {
				const i = Number(event.match(/\d+/)?.[0]);
				const [what] = event.split(' ');
				if (what === 'tap:') {
					const tap = setup.taps[tapped++];
					void submit(tap);
					made.push(tap);
				} else if (what === 'page') {
					refreshed = true;
					void env.refreshAll();
				} else if (what === 'request') {
					const r = requests[i];
					if (event.endsWith('stops waiting')) {
						rough = true;
						r.giveUp!();
					} else if (event.endsWith('is stored')) {
						stored = serve(stored, r.tap);
						r.state = 'stored';
					} else if (event.endsWith('is stamped')) r.seq = ++seq;
					else {
						made.splice(made.indexOf(r.tap), 1);
						refusals++;
						r.answer!({ type: 'error' });
					}
				} else if (what === 'answer') {
					const r = requests[i];
					if (event.endsWith('is lost')) {
						rough = true;
						refusals++;
						r.answer!({ type: 'error' });
					} else {
						r.answer!({ type: 'success', data: { seq: r.seq } });
					}
				} else {
					const l = loads[i];
					if (l.seq < 0) l.seq = seq;
					else if (!l.data) l.data = homeData(stored, l.seq);
					else {
						loads.splice(i, 1);
						l.show(l === newest ? l.data : null);
					}
				}
				await settled();
			},
			fingerprint: () =>
				canon([
					stored,
					seq,
					tapped,
					refreshed,
					rough,
					refusals - notices,
					data,
					store.entries,
					requests.map((r) => [r.state, r.seq]),
					loads.map((l) => [l.seq, l.data, l === newest])
				]),
			broken: () => broken(TAPS_RULES, 'always', state()),
			brokenAtEnd: () => broken(TAPS_RULES, 'finally', state())
		};
	};
}

/* ── The setups ────────────────────────────────────────────────────────────────────── */

const TAPS: Tap[] = [
	{ do: 'check', task: 'a' },
	{ do: 'uncheck', task: 'a' },
	{ do: 'up', task: 'c' },
	{ do: 'down', task: 'a' },
	{ do: 'delete', task: 'b' },
	{ do: 'move', task: 'b', day: null },
	{ do: 'move', task: 'a', day: TOMORROW },
	{ do: 'move', task: 'd', day: TODAY, before: 'b' },
	{ do: 'check', task: 'd' },
	{ do: 'add', task: 'x', at: 'top' },
	{ do: 'add', task: 'y', at: 'bottom' }
];

/** Can a person make these taps one after another (the row is on the page each time)? */
function possible(taps: readonly Tap[]): boolean {
	return forall(taps.keys(), (i) => {
		const tap = taps[i];
		const page = visible(homeData(taps.slice(0, i).reduce(serve, START), 0));
		const on = (title: string) => rowsOf(page).includes(title);
		if (tap.do === 'add') return !on(tap.task);
		if (tap.do === 'check') return on(tap.task) && !page.done.includes(tap.task);
		if (tap.do === 'uncheck') return page.done.includes(tap.task);
		if (tap.do === 'up' || tap.do === 'down') {
			// The arrow is off at the edge of the row's group.
			const group = [page.open, page.done].find((g) => g.includes(tap.task));
			return group !== undefined && group.at(tap.do === 'up' ? 0 : -1) !== tap.task;
		}
		return on(tap.task) && (tap.do !== 'move' || !tap.before || on(tap.before));
	});
}

const pairs = TAPS.flatMap((a) => TAPS.map((b) => [a, b])).filter(possible);

const alone = TAPS.map((tap) => [tap]).filter(possible);

export const TAPS_SETUPS: TapsSetup[] = [
	// The last tap has nothing after it that could repair a mistake.
	...alone.flatMap((taps) => [
		{ taps, refuse: 0, refresh: true },
		{ taps, lose: 0, refresh: true }
	]),
	...pairs.flatMap((taps) => [
		{ taps, refuse: 0 },
		{ taps, refuse: 1 },
		{ taps, lose: 0 },
		{ taps, impatient: true },
		// Many more orders: only where the refresh meets a tap that isn't the same applied twice.
		...(taps.every((t) => t.do === 'check' || t.do === 'uncheck' || t.do === 'add')
			? [{ taps, refresh: true }]
			: [])
	])
];

export const nameOf = (s: TapsSetup) =>
	s.taps.map(say).join(', then ') +
	(s.refresh ? ' + a refresh' : '') +
	(s.refuse !== undefined ? ` + request ${s.refuse} may be refused` : '') +
	(s.lose !== undefined ? ` + answer ${s.lose} may get lost` : '') +
	(s.impatient ? ' + a very slow network' : '');
