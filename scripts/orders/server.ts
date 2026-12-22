/**
 * World "server": two devices do something at the same moment. The app's own server functions
 * (`server/timer.ts`, `tasks.ts`, `recurrence.ts`, `sessions.ts`) and the timer stream's route
 * run on a real Postgres, interleaved statement by statement in every order (`db.ts`).
 *
 * The main rule needs no idea of what an operation should do: whatever the order of their
 * statements, the result has to be one the operations give when they run one after another.
 */
import './load.ts';
import { broken, canon, exists, forall, iff, implies, orders, same, type Rule } from './math.ts';
import { merged, type Actor, type openDb } from './db.ts';
import type { World } from './explore.ts';

const timer = await import('#lib/server/timer.ts');
const tasks = await import('#lib/server/tasks.ts');
const quests = await import('#lib/server/quests.ts');
const recurrence = await import('#lib/server/recurrence.ts');
const logged = await import('#lib/server/sessions.ts');
const hub = await import('#lib/server/timer-hub.ts');
const { TimerStore } = await import('#lib/timer-store.svelte.ts');
const stream = await import('../../src/routes/api/timer/stream/+server.ts');

export type Db = Awaited<ReturnType<typeof openDb>>;

/* ── Time ──────────────────────────────────────────────────────────────────────────── */

const RealDate = Date;
const NOON = RealDate.parse('2026-12-03T11:00:00Z');
const MIN = 60_000;
let clock = NOON;
const FakeDate = class extends RealDate {
	constructor(...args: unknown[]) {
		super(...((args.length ? args : [clock]) as [number]));
	}
	static override now() {
		return clock;
	}
};

const YESTERDAY = '2026-12-02';
const TODAY = '2026-12-03';
const TOMORROW = '2026-12-04';

/* ── Where it starts ───────────────────────────────────────────────────────────────── */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const Q = id(1);
const SERIES = id(2);
const T = {
	a: id(11),
	b: id(12),
	c: id(13),
	old: id(14),
	older: id(15),
	again: id(16),
	later: id(17)
};

const at = (minutes: number) => `'${new RealDate(NOON + minutes * MIN).toISOString()}'`;
const WIPE = ['sessions', 'pomodoro_runs', 'blocks', 'tasks', 'task_series', 'quests', 'settings']
	.map((table) => `delete from ${table};`)
	.join(' ');
const LISTS = `insert into quests (id, name) values ('${Q}', 'Q');
	insert into tasks (id, quest_id, kind, title, day, sort_order) values
	('${T.a}', '${Q}', 'quest', 'a', '${TODAY}', 0), ('${T.b}', '${Q}', 'quest', 'b', '${TODAY}', 1),
	('${T.c}', '${Q}', 'quest', 'c', '${TODAY}', 2);`;
const session = (task: string, source: string, from: number, state = 'running', to = 'null') =>
	`insert into sessions (task_id, state, started_at, duration_min, source, ended_at)
	values ('${task}', '${state}', ${at(from)}, 25, '${source}', ${to});`;
const run = (phase: string, from: number, min: number) =>
	`insert into pomodoro_runs (task_id, phase, phase_started_at, phase_min)
	values ('${T.a}', '${phase}', ${at(from)}, ${min});`;

const STARTS = {
	'no timer': LISTS,
	'a focus timer on a': LISTS + session(T.a, 'focus', -10),
	'a pomodoro on a': LISTS + run('focus', -10, 25) + session(T.a, 'pomodoro', -10),
	'a pomodoro on a whose round is over':
		LISTS + run('focus', -26, 25) + session(T.a, 'pomodoro', -26),
	'a pomodoro break': LISTS + run('short_break', -2, 5),
	'overdue tasks':
		LISTS +
		`insert into tasks (id, kind, title, day, sort_order) values
		('${T.old}', 'other', 'old', '${YESTERDAY}', 0), ('${T.older}', 'other', 'older', '${YESTERDAY}', 1);`,
	'a repeating task':
		LISTS +
		`insert into task_series (id, kind, title, recurrence_rule, start_day)
		values ('${SERIES}', 'other', 'again', 'FREQ=DAILY', '${TODAY}');
		insert into tasks (id, kind, title, day, series_id, occurrence_day)
		values ('${T.again}', 'other', 'again', '${TODAY}', '${SERIES}', '${TODAY}');`,
	'a repeating task, tomorrow too':
		LISTS +
		`insert into task_series (id, kind, title, recurrence_rule, start_day)
		values ('${SERIES}', 'other', 'again', 'FREQ=DAILY', '${TODAY}');
		insert into tasks (id, kind, title, day, series_id, occurrence_day)
		values ('${T.again}', 'other', 'again', '${TODAY}', '${SERIES}', '${TODAY}'),
		('${T.later}', 'other', 'later', '${TOMORROW}', '${SERIES}', '${TOMORROW}');`
} as const;
export type Start = keyof typeof STARTS;

/* ── What a device can do ──────────────────────────────────────────────────────────── */

/** Refused: the person is told that nothing happened. */
const REFUSED = Symbol('refused');
const refusedIf = <V>(refused: (value: V) => boolean, p: Promise<V>) =>
	p.then((v) => (refused(v) ? REFUSED : v));

const start =
	(task: string, mode: 'focus' | 'pomodoro', replace = false) =>
	() =>
		timer.startTimer({ taskId: task, mode, replace });

export const OPS = {
	'start b': start(T.b, 'focus'),
	'start a pomodoro on b': start(T.b, 'pomodoro'),
	'switch to b': start(T.b, 'focus', true),
	pause: () => timer.pauseTimer(),
	stop: () => timer.stopTimer(),
	complete: () => timer.completeTimer(),
	discard: () => timer.discardTimer(),
	'skip the break': () => timer.skipPhase(),
	'read the timer': () => timer.getTimerSnapshot(),
	'check a': () => tasks.setTaskDone(T.a, true),
	'check b': () => tasks.setTaskDone(T.b, true),
	'add x': () => tasks.createTask({ kind: 'quest', questId: Q }, { title: 'x', day: TODAY }),
	'add x on top': () =>
		tasks.createTask({ kind: 'quest', questId: Q }, { title: 'x', day: TODAY }, 'top'),
	'move c up': () => tasks.moveTask(T.c, 'up'),
	'move a down': () => tasks.moveTask(T.a, 'down'),
	'drop c before a': () => tasks.moveTaskTo(T.c, TODAY, T.a),
	'drop a on tomorrow': () => tasks.moveTaskTo(T.a, TOMORROW, null),
	'send a to the backlog': () => tasks.moveTaskToDay(T.a, null),
	'make a an Other task': () =>
		tasks.updateTask(T.a, { title: 'a', description: '', durationMin: null, questId: null }),
	'delete b': () => refusedIf((r) => !r.deleted, tasks.deleteTaskGuarded(T.b, false)),
	'delete a for good': () => tasks.deleteTaskGuarded(T.a, true),
	'delete the quest': () => quests.deleteQuest(Q),
	'start the later one': start(T.later, 'focus'),
	'delete the later one': () =>
		refusedIf((r) => !r.deleted, tasks.deleteTaskGuarded(T.later, false)),
	'all overdue to today': () => tasks.rescheduleOverdue('all', TODAY, TODAY),
	'check old': () => tasks.setTaskDone(T.old, true),
	'open Plan': () => recurrence.ensureOccurrences(TODAY, TOMORROW, TODAY),
	'delete the repeating task': () =>
		refusedIf((r) => !r.deleted, tasks.deleteTaskGuarded(T.again, false)),
	'add a repeating task': () =>
		recurrence.createRepeatingTask(
			{ kind: 'other' },
			{ title: 'daily', durationMin: null },
			TODAY,
			'FREQ=DAILY'
		),
	'stop repeating': () => refusedIf((ok) => !ok, recurrence.stopRepeating(T.again)),
	'log b as planned': () => {
		const span = { start: new RealDate(NOON - 60 * MIN), end: new RealDate(NOON - 30 * MIN) };
		const input = { taskId: T.b, startedAt: span.start, endedAt: span.end, durationMin: 30 };
		return refusedIf((r) => !r.ok, logged.createSessionIfUnlogged(input, span));
	}
} satisfies Record<string, () => Promise<unknown>>;
export type Op = keyof typeof OPS;
/** A page opens its timer stream (the route itself). */
const OPENS = 'a page connects';
type Move = Op | typeof OPENS;

/* ── What can be seen ──────────────────────────────────────────────────────────────── */

interface Stored {
	/** Rows per list, in order: `day|kind` → titles (`✓` = done). */
	lists: Record<string, string[]>;
	sessions: { task: string; state: string; source: string; min: number | null }[];
	run: { task: string; phase: string; round: number; started: boolean } | null;
	series: {
		title: string;
		end: string | null;
		skipped: string[];
		occurrences: { day: string; touched: boolean }[];
	}[];
}

const LOOK = `select
	(select coalesce(json_agg(json_build_array(coalesce(day::text, 'backlog') || '|' || kind,
		title || case when done_at is null then '' else '✓' end) order by day, kind, sort_order, created_at), '[]')
		from tasks) as rows,
	(select coalesce(json_agg(json_build_object('task', t.title, 'state', s.state, 'source', s.source,
		'min', round(extract(epoch from s.ended_at - s.started_at) / 60)) order by t.title, s.state, s.source, s.started_at), '[]')
		from sessions s join tasks t on t.id = s.task_id) as sessions,
	(select json_build_object('task', t.title, 'phase', r.phase, 'round', r.round,
		'started', r.phase_started_at is not null)
		from pomodoro_runs r join tasks t on t.id = r.task_id where r.ended_at is null) as run,
	(select coalesce(json_agg(json_build_object('title', title, 'end', end_day, 'skipped', skipped_days,
		'occurrences', (select coalesce(json_agg(json_build_object('day', occurrence_day, 'touched',
			done_at is not null or exists (select from sessions where task_id = tasks.id)) order by occurrence_day), '[]')
			from tasks where series_id = task_series.id)) order by title), '[]') from task_series) as series`;

async function look(db: Db): Promise<Stored> {
	const [row] = await db.sql.unsafe(LOOK);
	const lists: Stored['lists'] = {};
	for (const [list, title] of row.rows as [string, string][]) (lists[list] ??= []).push(title);
	return { ...(row as unknown as Stored), lists };
}

type TimerShown = { task: string; state: string | null; phase: string | null } | null;
const shownOf = (s: Stored): TimerShown => {
	const active = s.sessions.find((x) => x.state !== 'completed');
	const task = s.run?.task ?? active?.task;
	return task ? { task, state: active?.state ?? null, phase: s.run?.phase ?? null } : null;
};

/* ── The rules ─────────────────────────────────────────────────────────────────────── */

export interface ServerState {
	ops: readonly Move[];
	/** What each operation answered. */
	answers: ('done' | 'refused' | 'crashed')[];
	stored: Stored;
	/** The operations that weren't refused, one after another, in each order. */
	serial: { stored: Stored; pages: TimerShown[] }[];
	/** What each connected page shows as the timer. */
	pages: TimerShown[];
}

export const SERVER_RULES: Rule<ServerState>[] = [
	{
		id: 'server.serial',
		when: 'finally',
		says: '∀ σ ∃ π ∈ Sym({ o ∈ ops : ¬refused(o) }): stored(σ) = stored(π)',
		means:
			'Two devices at once give the same result as one after the other, and what was refused did nothing.',
		holds: (s) =>
			implies(!s.answers.includes('crashed'), () =>
				exists(s.serial, (r) => same(r.stored, s.stored))
			)
	},
	{
		id: 'server.works',
		when: 'finally',
		says: '∀ o ∈ ops: answer(o) ≠ crashed',
		means: 'No operation fails with a server error (a deadlock, a violated constraint).',
		holds: (s) => forall(s.answers, (a) => a !== 'crashed')
	},
	{
		id: 'server.pomodoro',
		when: 'finally',
		says: '(run ≠ ∅ ∧ run.phase = focus ∧ run.started) ⇔ ∃ s ∈ sessions: active(s) ∧ s.source = pomodoro',
		means: 'A pomodoro round has a running session and the other way round; neither is orphaned.',
		holds: ({ stored: { run, sessions } }) =>
			iff(
				run !== null && run.phase === 'focus' && run.started,
				exists(sessions, (s) => s.state !== 'completed' && s.source === 'pomodoro')
			)
	},
	{
		id: 'server.time',
		when: 'finally',
		says: '∀ o ∈ { log b, start b, switch to b }: done(o) ∧ ¬done(delete the quest) ⇒ ∃ s ∈ sessions: s.task = b',
		means: 'Logged time never disappears without the question whether it may.',
		holds: (s) =>
			implies(
				!exists(s.ops.keys(), (i) => s.ops[i] === 'delete the quest' && s.answers[i] === 'done') &&
					exists(
						s.ops.keys(),
						(i) => /^(log b|start b|switch to b)/.test(s.ops[i]) && s.answers[i] === 'done'
					),
				() => exists(s.stored.sessions, (x) => x.task === 'b')
			)
	},
	{
		id: 'server.repeat',
		when: 'finally',
		says: '∀ r ∈ series ∀ d ∈ r.occurrences: d ∉ r.skipped ∧ (r.end = ∅ ∨ d ≤ r.end ∨ touched(d))',
		means:
			'A deleted occurrence and a stopped series stay gone (later ones with work in them are kept).',
		holds: ({ stored }) =>
			forall(stored.series, (r) =>
				forall(
					r.occurrences,
					({ day, touched }) =>
						!r.skipped.includes(day) && (r.end === null || day <= r.end || touched)
				)
			)
	},
	{
		id: 'server.told',
		when: 'finally',
		says: '∀ π ∈ Sym(ops) ∀ p ∈ pages(π): shown(p) = timer(stored(π))',
		means: 'Without any overlap, every change of the timer reaches every open page.',
		holds: (s) => forall(s.serial, (r) => forall(r.pages, (p) => same(p, shownOf(r.stored))))
	},
	{
		id: 'server.shown',
		when: 'finally',
		says: '∀ p ∈ pages: shown(p) = timer(stored)',
		means: 'Every open page ends up with the timer the server has.',
		holds: (s) => forall(s.pages, (p) => same(p, shownOf(s.stored)))
	}
];

/* ── The world ─────────────────────────────────────────────────────────────────────── */

export interface ServerSetup {
	start: Start;
	ops: Move[];
}
export const nameOf = (s: ServerSetup) => `${s.start}: ${s.ops.join(' ∥ ')}`;

/** Every unordered pair of `ops`, each also with itself. */
const pairs = (start: Start, ops: readonly Move[]): ServerSetup[] =>
	ops.flatMap((a, i) => ops.slice(i).map((b) => ({ start, ops: [a, b] })));
const each = (start: Start, ...list: [Move, Move][]): ServerSetup[] =>
	list.map((ops) => ({ start, ops }));

export const SERVER_SETUPS: ServerSetup[] = [
	// Every pair of list changes.
	...pairs('no timer', [
		'add x',
		'add x on top',
		'move c up',
		'move a down',
		'drop c before a',
		'drop a on tomorrow',
		'send a to the backlog',
		'make a an Other task',
		'check a',
		'delete b',
		'log b as planned'
	]),
	...each(
		'overdue tasks',
		['all overdue to today', 'all overdue to today'],
		['all overdue to today', 'check old'],
		['all overdue to today', 'add x'],
		['all overdue to today', 'drop c before a']
	),
	...each(
		'a repeating task',
		['open Plan', 'open Plan'],
		['open Plan', 'delete the repeating task'],
		['open Plan', 'stop repeating'],
		['open Plan', 'add a repeating task'],
		['delete the repeating task', 'stop repeating']
	),
	...each(
		'a repeating task, tomorrow too',
		['stop repeating', 'start the later one'],
		['stop repeating', 'delete the later one']
	),
	...each('no timer', ['delete the quest', 'move c up'], ['delete the quest', 'log b as planned']),
	// The timer: the pairs that differ in what they lock (all of them would take minutes).
	...each(
		'no timer',
		['start b', 'start b'],
		['start b', 'start a pomodoro on b'],
		['start b', 'stop'],
		['start b', 'delete b'],
		['start b', 'a page connects'],
		['start a pomodoro on b', 'check b']
	),
	...each(
		'a focus timer on a',
		['pause', 'stop'],
		['pause', 'check a'],
		['stop', 'stop'],
		['check a', 'check a'],
		['switch to b', 'a page connects'],
		['complete', 'delete a for good'],
		['complete', 'delete the quest']
	),
	...each(
		'a pomodoro on a',
		['pause', 'stop'],
		['pause', 'pause'],
		['complete', 'check a'],
		['discard', 'check a'],
		['stop', 'a page connects']
	),
	...each(
		'a pomodoro on a whose round is over',
		['read the timer', 'read the timer'],
		['pause', 'a page connects'],
		['stop', 'read the timer'],
		['stop', 'stop']
	),
	...each(
		'a pomodoro break',
		['skip the break', 'skip the break'],
		['skip the break', 'stop'],
		['stop', 'check a']
	)
];

/** A page with an open timer stream: the real route on one end, the real store on the other. */
function openPage() {
	const store = new TimerStore({ rev: 0, now: 0, timer: null, settings: {} as never }, {} as never);
	const abort = new AbortController();
	void Promise.resolve(
		stream.GET({
			request: new Request('http://libe/api/timer/stream', { signal: abort.signal }),
			locals: { device: { id: id(99) } }
		} as never)
	).then(async (response) => {
		const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			for (const [, data] of value.matchAll(/event: timer\ndata: (.*)\n/g))
				store.apply(JSON.parse(data));
		}
	});
	return {
		/** Its first snapshot is on the page. */
		async connected() {
			while (store.snapshot.now === 0) await breathe();
		},
		shown: (): TimerShown => {
			const t = store.snapshot.timer;
			return (
				t && { task: t.task.title, state: t.session?.state ?? null, phase: t.run?.phase ?? null }
			);
		},
		close: () => abort.abort()
	};
}

const breathe = async () => {
	for (let i = 0; i < 4; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

export function serverWorld(db: Db, setup: ServerSetup): () => Promise<World> {
	const serial = new Map<string, Promise<ServerState['serial']>>();

	/** Every order of `ops`, one after another. */
	const oneByOne = (ops: readonly Move[]) => {
		const key = ops.join();
		if (!serial.has(key))
			serial.set(
				key,
				(async () => {
					const results: ServerState['serial'] = [];
					for (const order of orders(ops)) {
						const world = await open(order);
						for (const [i] of order.entries())
							while (!world.actors[i].outcome) await world.step(world.actors[i].name);
						await breathe();
						results.push({
							stored: await look(db),
							pages: world.pages.map((p) => p.shown())
						});
						await world.close();
					}
					return results;
				})()
			);
		return serial.get(key)!;
	};

	async function open(ops: readonly Move[]) {
		globalThis.Date = FakeDate as DateConstructor;
		await db.sql.unsafe(`begin; ${WIPE} ${STARTS[setup.start]} commit;`);
		// One page has been open for a while: from before the round that is over now ended.
		clock = NOON - 5 * MIN;
		const pages = [openPage()];
		await pages[0].connected();
		clock = NOON;
		let published = false;
		const unsubscribe = hub.subscribeTimer(() => (published = true));
		const actors: Actor[] = [];
		for (const [i, op] of ops.entries()) {
			const actor = db.actor(i, `${i + 1}`);
			actors.push(actor);
			actor.start(async () => {
				if (op !== OPENS) return OPS[op]();
				const page = openPage();
				pages.push(page);
				// Until its own first read is through, whatever it was sent meanwhile.
				while (actor.transactions === 0) await breathe();
				await page.connected();
			});
			await actor.rest();
		}
		/** Everyone waits for everyone: Postgres soon ends one of them with an error. */
		const deadlock = async () => {
			const left = actors.filter((a) => !a.outcome);
			while (left.length > 0 && left.every((a) => a.blocked)) for (const a of left) await a.rest();
		};

		return {
			actors,
			pages,
			async step(name: string) {
				const actor = actors.find((a) => a.name === name)!;
				const waiting = actors.filter((a) => a.blocked);
				clock++;
				published = false;
				actor.go();
				await actor.rest();
				const moved = [actor];
				for (const other of waiting) {
					await other.rest();
					if (!other.blocked) moved.push(other);
				}
				await deadlock();
				await breathe();
				const touch = merged(moved.map((a) => a.touch));
				if (published) (touch.writes as Set<string>).add('hub');
				if (actor.blocked) return { ...touch, all: true };
				return touch;
			},
			async close() {
				// An order that was cut short leaves transactions open: let them finish.
				while (actors.some((a) => !a.outcome)) {
					actors.find((a) => !a.outcome && !a.blocked)?.go();
					for (const a of actors) if (!a.outcome) await a.rest();
					await deadlock();
				}
				unsubscribe();
				for (const page of pages) page.close();
				globalThis.Date = RealDate;
			}
		};
	}

	return async () => {
		const world = await open(setup.ops);
		return {
			enabled: () => {
				const ready = world.actors.filter((a) => !a.outcome && !a.blocked);
				// Waiting in vain for a lock changes nothing: it is not their turn yet.
				const next = ready.filter((a) => !world.actors.some((b) => a.waitsFor(b)));
				// Unless nobody else can go on: then it is a deadlock, and Postgres has to say so.
				return (next.length > 0 ? next : ready).map((a) => a.name);
			},
			step: world.step,
			describe: (name) => {
				const i = world.actors.findIndex((a) => a.name === name);
				return `${setup.ops[i]}: ${world.actors[i].label()}`;
			},
			broken: () => [],
			async brokenAtEnd() {
				const answers = world.actors.map(({ outcome }) => {
					if (!outcome) throw new Error('an operation never ended');
					if (outcome.ok) return outcome.value === REFUSED ? 'refused' : 'done';
					return outcome.error instanceof timer.TimerError ? 'refused' : 'crashed';
				});
				await breathe();
				const stored = await look(db);
				const pages = world.pages.map((p) => p.shown());
				const done = setup.ops.filter((_, i) => answers[i] === 'done');
				return broken(SERVER_RULES, 'finally', {
					ops: setup.ops,
					answers,
					stored,
					pages,
					serial: await oneByOne(done)
				});
			},
			close: () => world.close()
		};
	};
}
