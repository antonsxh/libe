/**
 * Bugs placed on purpose, one at a time: does the checker notice? Each is a small, plausible
 * edit of the real code (a forgotten lock, a missing refresh) that a review could miss. The run
 * fails when one gets through, and when a rule has no bug (and no real finding, `known.ts`) that
 * breaks it: a rule nothing breaks proves nothing.
 *
 * The text in `find` must be in the file exactly once. When the code changes and it isn't any
 * more, `bun run test` says so: write the bug down again for the new code.
 */
export interface Bug {
	id: string;
	/** What was "forgotten". */
	story: string;
	file: string;
	find: string;
	replace: string;
	world: 'taps' | 'saves' | 'server';
	/** The rule that must notice. */
	rule: string;
	/** Setups to look in (by name). */
	where: RegExp;
}

const PENDING = 'src/lib/pending.svelte.ts';
const OVERLAY = 'src/lib/optimistic.ts';
const QUEUE = 'src/lib/autosave.ts';
const TIMER = 'src/lib/server/timer.ts';

export const BUGS: readonly Bug[] = [
	{
		id: 'requests-overtake',
		story: 'Requests no longer wait for the one before.',
		file: PENDING,
		find: 'const { ready, done } = pending.turn();\n\t\tawait ready;',
		replace: 'const { done } = pending.turn();',
		world: 'taps',
		rule: 'taps.intent',
		where: /check a, then uncheck a \+ request 0/
	},
	{
		id: 'confirmed-is-shown',
		story: 'A confirmed change leaves the overlay at once, before data with it is on screen.',
		file: OVERLAY,
		find: '.filter((e) => e.seq === null || dataSeq === undefined || e.seq > dataSeq)',
		replace: '.filter((e) => e.seq === null)',
		world: 'taps',
		rule: 'taps.instant',
		where: /check a, then delete b/
	},
	{
		id: 'old-data-settles',
		story: 'Any fresh data drops every confirmed change, also data read before it.',
		file: OVERLAY,
		find: 'return entries.filter((e) => e.seq === null || e.seq > dataSeq);',
		replace: 'return entries.filter((e) => e.seq === null);',
		world: 'taps',
		rule: 'taps.instant',
		where: /check a, then add x at the top \+ a refresh/
	},
	{
		id: 'never-settles',
		story: 'Off by one: data with the same stamp does not count as containing the change.',
		file: OVERLAY,
		find: 'return entries.filter((e) => e.seq === null || e.seq > dataSeq);',
		replace: 'return entries.filter((e) => e.seq === null || e.seq >= dataSeq);',
		world: 'taps',
		rule: 'taps.clean',
		where: /check a, then delete b/
	},
	{
		id: 'left-in-old-list',
		story: 'A moved task stays in the list it left.',
		file: OVERLAY,
		find: 'if (at >= 0 && !fits) return { ...list, tasks: list.tasks.filter((t) => t.id !== task.id) };',
		replace: 'if (at >= 0 && !fits) return list;',
		world: 'taps',
		rule: 'taps.once',
		where: /move b to backlog, then check a/
	},
	{
		id: 'added-at-the-wrong-end',
		story: 'A task added at the top shows at the bottom until the data arrives.',
		file: OVERLAY,
		find: 'next.unshift({ ...task,',
		replace: 'next.push({ ...task,',
		world: 'taps',
		rule: 'taps.place',
		where: /check a, then add x at the top/
	},
	{
		id: 'arrow-applied-twice',
		story: '↑/↓ moves a row that is already past its neighbour once more.',
		file: OVERLAY,
		find: "if (from < 0 || past < 0 || (m.dir === 'up' ? from < past : from > past)) return list;",
		replace: 'if (from < 0 || past < 0) return list;',
		world: 'taps',
		rule: 'taps.place',
		where: /check a, then up c/
	},
	{
		id: 'unchecked-row-jumps',
		story: 'An unchecked row stays below the open ones until the data arrives.',
		file: OVERLAY,
		find: "placement === 'order' && !regrouped) {",
		replace: "placement === 'order') {",
		world: 'taps',
		rule: 'taps.place',
		where: /check a, then uncheck a/
	},
	{
		id: 'lost-answer-not-reloaded',
		story: 'After a lost answer the change is undone on the page, though the server has it.',
		file: PENDING,
		find: 'if (!pending.busy) await refreshAll().catch(() => {});',
		replace: '',
		world: 'taps',
		rule: 'taps.converge',
		where: /^check a \+ a refresh \+ answer 0 may get lost/
	},
	{
		id: 'undone-silently',
		story: 'A refused change disappears without a word.',
		file: PENDING,
		find: '\t\t\tpending.say(opts.notice);\n\t\t\tif (!pending.busy)',
		replace: '\t\t\tif (!pending.busy)',
		world: 'taps',
		rule: 'taps.told',
		where: /request 0 may be refused/
	},
	{
		id: 'saves-overlap',
		story: 'A change during a save is sent at once instead of after it.',
		file: QUEUE,
		find: 'if (this.#inFlight) {\n\t\t\tthis.#again = true;\n\t\t\treturn false;\n\t\t}',
		replace: '',
		world: 'saves',
		rule: 'saves.one',
		where: /./
	},
	{
		id: 'second-change-forgotten',
		story: 'A change during a save is neither sent nor remembered.',
		file: QUEUE,
		find: '\t\t\tthis.#again = true;\n',
		replace: '',
		world: 'saves',
		rule: 'saves.last',
		where: /hands off/
	},
	{
		id: 'answer-interrupts-typing',
		story: 'An answer is applied while someone types: the field loses its focus half-typed.',
		file: 'src/lib/autosave.svelte.ts',
		find: 'if (typing) waiting = apply;\n\t\t\telse await apply();',
		replace: 'await apply();',
		world: 'saves',
		rule: 'saves.focus',
		where: /./
	},
	{
		id: 'data-replaces-text',
		story: 'New page data overwrites the text someone is typing.',
		file: 'src/lib/autosave.svelte.ts',
		find: 'if (!field.isConnected || field.value === text) continue;',
		replace: 'continue;',
		world: 'saves',
		rule: 'saves.typed',
		where: /a refresh/
	},
	{
		id: 'logged-twice',
		story: 'Two taps on "Log as planned" are not told apart any more.',
		file: 'src/lib/server/sessions.ts',
		find: ".where(eq(tasks.id, id)).for('update');",
		replace: '.where(eq(tasks.id, id));',
		world: 'server',
		rule: 'server.serial',
		where: /log b as planned ∥ log b as planned/
	},
	{
		id: 'lists-not-locked',
		story: 'Two moves read the list at the same time, and the second one overwrites the first.',
		file: 'src/lib/server/locks.ts',
		find: 'select pg_advisory_xact_lock(1818845797, 2)',
		replace: 'select 2',
		world: 'server',
		rule: 'server.serial',
		where: /move c up ∥ move a down/
	},
	{
		id: 'delete-asks-too-early',
		story: 'Deleting looks for logged time without locking the task: time logged meanwhile goes.',
		file: 'src/lib/server/tasks.ts',
		find: 'const task = await lockTask(tx, id);\n\t\tif (!task) return { deleted: true };',
		replace:
			'const [task] = await tx.select().from(tasks).where(eq(tasks.id, id));\n\t\tif (!task) return { deleted: true };',
		world: 'server',
		rule: 'server.time',
		where: /delete b ∥ log b as planned/
	},
	{
		id: 'series-not-locked',
		story: 'A page looks for missing occurrences without locking their series.',
		file: 'src/lib/server/recurrence.ts',
		find: ".orderBy(taskSeries.id)\n\t\t\t.for('update');",
		replace: '.orderBy(taskSeries.id);',
		world: 'server',
		rule: 'server.repeat',
		where: /open Plan ∥ (delete the repeating task|stop repeating)/
	},
	{
		id: 'first-occurrence-twice',
		story: 'A series is visible before its first occurrence is there: an open page makes it, too.',
		file: 'src/lib/server/recurrence.ts',
		find: 'return db.transaction(async (tx) => {\n\t\tconst [series]',
		replace:
			'return (<T>(run: (tx: typeof db) => Promise<T>) => run(db))(async (tx) => {\n\t\tconst [series]',
		world: 'server',
		rule: 'server.works',
		where: /open Plan ∥ add a repeating task/
	},
	{
		id: 'idle-timer-not-locked',
		story: 'Only the rows of a running timer are locked: with none, a start slips in between.',
		file: 'src/lib/server/locks.ts',
		find: 'select pg_advisory_xact_lock(1818845797, 1)',
		replace: 'select 1',
		world: 'server',
		rule: 'server.pomodoro',
		where: /start a pomodoro on b ∥ check b/
	},
	{
		id: 'old-snapshot-wins',
		story: 'A page takes any snapshot that arrives, also one read before the one it shows.',
		file: 'src/lib/timer-store.svelte.ts',
		find: 'if (snap.rev < prev.rev) return;',
		replace: '',
		world: 'server',
		rule: 'server.shown',
		where: /no timer: start b ∥ a page connects/
	},
	{
		id: 'old-snapshot-published',
		story: 'Snapshots are numbered when they are sent, not when they are read.',
		file: TIMER,
		find: 'if (changed) publishTimer(snapshot);\n\treturn snapshot;\n}\n\n/** Read the fresh',
		replace:
			'if (changed) publishTimer(snapshot);\n\treturn { ...snapshot, rev: nextTimerRev() };\n}\n\n/** Read the fresh',
		world: 'server',
		rule: 'server.shown',
		where: /no timer: start b ∥ stop/
	},
	{
		id: 'round-not-closed',
		story: 'When a round is over the run moves on, but its session keeps running.',
		file: TIMER,
		find: 'if (result.completedCurrentAt !== null && rows.session) {',
		replace: 'if (result.completedCurrentAt === null && rows.session) {',
		world: 'server',
		rule: 'server.pomodoro',
		where: /round is over: read the timer ∥ read the timer/
	},
	{
		id: 'check-not-told',
		story: 'Checking a task stops its timer, but no page hears of it.',
		file: TIMER,
		find: 'if (changed || stoppedMin !== null) await broadcastTimer();',
		replace: 'if (changed) await broadcastTimer();',
		world: 'server',
		rule: 'server.told',
		where: /a focus timer on a: check a ∥ check a/
	}
];

/** `source` with the bug in it. */
export function patched(bug: Bug, source: string): string {
	const times = source.split(bug.find).length - 1;
	if (times !== 1)
		throw new Error(`bug "${bug.id}": its \`find\` text is ${times}× in ${bug.file}, not once`);
	return source.replace(bug.find, () => bug.replace);
}
