import { describe, expect, test } from 'bun:test';
import {
	activeMutations,
	addMutation,
	applyMutation,
	applyMutations,
	inScope,
	unsettled,
	type PendingEntry,
	type ScopedList,
	type TaskLike,
	type TaskMutation
} from './optimistic.ts';
import { isUuid } from './ids.ts';
import { overlayHome, overlayPlan } from './optimistic-views.ts';

type T = TaskLike & { title: string };
const DAY = '2026-12-03';
const NEXT = '2026-12-04';
const DONE = new Date('2026-12-03T10:00:00Z');

function task(id: string, over: Partial<T> = {}): T {
	return {
		id,
		title: id,
		kind: 'quest',
		questId: 'q1',
		day: DAY,
		doneAt: null,
		order: 0,
		...over
	};
}
const ids = (list: ScopedList<T>) => list.tasks.map((t) => t.id);

describe('inScope', () => {
	test('day, kind, quest, filter and done must all match', () => {
		const t = task('a');
		expect(inScope({ day: DAY, kind: 'quest' }, t)).toBe(true);
		expect(inScope({ day: NEXT }, t)).toBe(false);
		expect(inScope({ day: null }, t)).toBe(false);
		expect(inScope({ kind: 'other' }, t)).toBe(false);
		expect(inScope({ questId: 'q2' }, t)).toBe(false);
		expect(inScope({ questIds: ['q2'] }, t)).toBe(false);
		expect(inScope({ questIds: ['q2'] }, task('o', { kind: 'other', questId: null }))).toBe(true);
		expect(inScope({ done: true }, t)).toBe(false);
		expect(inScope({ done: true }, task('d', { doneAt: DONE }))).toBe(true);
	});

	test('overdue: open and planned before the day', () => {
		const scope = { overdueBefore: DAY };
		expect(inScope(scope, task('a', { day: '2026-12-01' }))).toBe(true);
		expect(inScope(scope, task('a', { day: DAY }))).toBe(false);
		expect(inScope(scope, task('a', { day: null }))).toBe(false);
		expect(inScope(scope, task('a', { day: '2026-12-01', doneAt: DONE }))).toBe(false);
	});
});

describe('applyMutation', () => {
	const open = (): ScopedList<T> => ({
		scope: { day: DAY, kind: 'quest', done: false },
		tasks: [task('a', { order: 0 }), task('b', { order: 1 }), task('c', { order: 2 })]
	});
	const done = (): ScopedList<T> => ({
		scope: { day: DAY, kind: 'quest', done: true },
		tasks: [task('x', { order: 1, doneAt: DONE })]
	});
	const tomorrow = (): ScopedList<T> => ({
		scope: { day: NEXT, kind: 'quest' },
		tasks: [task('t', { day: NEXT })]
	});
	const backlog = (): ScopedList<T> => ({ scope: { day: null, kind: 'quest' }, tasks: [] });

	test('a check moves the task to the done group at its stored place', () => {
		const [o, d] = applyMutation([open(), done()], {
			type: 'patch',
			id: 'c',
			patch: { doneAt: DONE }
		});
		expect(ids(o)).toEqual(['a', 'b']);
		expect(ids(d)).toEqual(['x', 'c']);
		const [o2, d2] = applyMutation([open(), done()], {
			type: 'patch',
			id: 'a',
			patch: { doneAt: DONE }
		});
		expect(ids(o2)).toEqual(['b', 'c']);
		expect(ids(d2)).toEqual(['a', 'x']); // order 0 sorts before order 1
	});

	test('a patch inside a list that keeps the task changes it in place', () => {
		const list: ScopedList<T> = { scope: { day: DAY }, tasks: open().tasks };
		const [out] = applyMutation([list], { type: 'patch', id: 'b', patch: { title: 'B!' } });
		expect(out.tasks.map((t) => t.title)).toEqual(['a', 'B!', 'c']);
	});

	test('quest ↔ Other moves the task to the bottom of the other list', () => {
		const other: ScopedList<T> = {
			scope: { day: DAY, kind: 'other' },
			tasks: [task('o', { kind: 'other', questId: null, order: 5 })]
		};
		const [o, oth] = applyMutation([open(), other], {
			type: 'patch',
			id: 'a',
			patch: { kind: 'other', questId: null }
		});
		expect(ids(o)).toEqual(['b', 'c']);
		expect(ids(oth)).toEqual(['o', 'a']);
	});

	test('a move leaves its day and lands at the end, or before a row', () => {
		const [o, t] = applyMutation([open(), tomorrow()], { type: 'move', id: 'a', day: NEXT });
		expect(ids(o)).toEqual(['b', 'c']);
		expect(ids(t)).toEqual(['t', 'a']);
		expect(t.tasks[1].day).toBe(NEXT);
		const [, t2] = applyMutation([open(), tomorrow()], {
			type: 'move',
			id: 'a',
			day: NEXT,
			beforeId: 't'
		});
		expect(ids(t2)).toEqual(['a', 't']);
	});

	test('drag & drop inside one list reorders it', () => {
		const [o] = applyMutation([open()], { type: 'move', id: 'c', day: DAY, beforeId: 'a' });
		expect(ids(o)).toEqual(['c', 'a', 'b']);
	});

	test('moving to the day it already has is a no-op (like the server)', () => {
		const lists = [open()];
		expect(ids(applyMutation(lists, { type: 'move', id: 'b', day: DAY })[0])).toEqual([
			'a',
			'b',
			'c'
		]);
	});

	test('to the backlog', () => {
		const [o, , b] = applyMutation([open(), tomorrow(), backlog()], {
			type: 'move',
			id: 'b',
			day: null
		});
		expect(ids(o)).toEqual(['a', 'c']);
		expect(ids(b)).toEqual(['b']);
	});

	test('checking a backlog task off plans it for the done day, at the bottom', () => {
		const lists = (): ScopedList<T>[] => [
			{ scope: { day: null, kind: 'quest', done: false }, tasks: [task('k', { day: null })] },
			{ scope: { day: null, kind: 'quest', done: true }, tasks: [] },
			{
				scope: { day: DAY, kind: 'quest', done: true },
				tasks: [task('x', { order: 9, doneAt: DONE })]
			},
			{ scope: { day: DAY, kind: 'quest', done: false }, tasks: [] }
		];
		const check = { type: 'patch', id: 'k', patch: { doneAt: DONE }, doneDay: DAY } as const;
		const [bo, bd, d] = applyMutation(lists(), check);
		expect(ids(bo)).toEqual([]);
		expect(ids(bd)).toEqual([]);
		expect(ids(d)).toEqual(['x', 'k']);
		expect(d.tasks[1].day).toBe(DAY);
		// Unchecking keeps it on that day; a planned task's check never moves it.
		const [b2, , d2, o2] = applyMutations(lists(), [
			check,
			{ type: 'patch', id: 'k', patch: { doneAt: null }, doneDay: NEXT }
		]);
		expect([ids(b2), ids(d2), ids(o2)]).toEqual([[], ['x'], ['k']]);
		const [day] = applyMutation([{ scope: { day: DAY }, tasks: open().tasks }], {
			type: 'patch',
			id: 'a',
			patch: { doneAt: DONE },
			doneDay: NEXT
		});
		expect(day.tasks.map((t) => [t.id, t.day])).toEqual([
			['a', DAY],
			['b', DAY],
			['c', DAY]
		]);
	});

	test('↑/↓ swap inside the open/done group only', () => {
		const mixed: ScopedList<T> = {
			scope: { day: DAY },
			tasks: [task('a'), task('b', { order: 1 }), task('d', { doneAt: DONE, order: 2 })]
		};
		expect(
			ids(applyMutation([mixed], { type: 'reorder', id: 'b', dir: 'up', past: 'a' })[0])
		).toEqual(['b', 'a', 'd']);
		expect(
			ids(applyMutation([mixed], { type: 'reorder', id: 'b', dir: 'down', past: null })[0])
		).toEqual(['a', 'b', 'd']);
	});

	test('delete removes the task everywhere; unknown ids change nothing', () => {
		const [o] = applyMutation([open()], { type: 'delete', id: 'b' });
		expect(ids(o)).toEqual(['a', 'c']);
		expect(ids(applyMutation([open()], { type: 'patch', id: 'zz', patch: {} })[0])).toEqual([
			'a',
			'b',
			'c'
		]);
	});

	test('add: top or bottom of the matching list only', () => {
		const n = task('tmp-1', { day: NEXT });
		const [o, t] = applyMutation([open(), tomorrow()], { type: 'add', task: n, position: 'top' });
		expect(ids(o)).toEqual(['a', 'b', 'c']);
		expect(ids(t)).toEqual(['tmp-1', 't']);
		const [, t2] = applyMutation([open(), tomorrow()], {
			type: 'add',
			task: n,
			position: 'bottom'
		});
		expect(ids(t2)).toEqual(['t', 'tmp-1']);
	});

	test('a closed list never takes a task in (hidden done group)', () => {
		const hidden: ScopedList<T> = { scope: { day: DAY, done: true, closed: true }, tasks: [] };
		const [o, h] = applyMutation([open(), hidden], {
			type: 'patch',
			id: 'a',
			patch: { doneAt: DONE }
		});
		expect(ids(o)).toEqual(['b', 'c']);
		expect(ids(h)).toEqual([]);
	});

	test('mutations apply in order: two quick checks cancel out', () => {
		const out = applyMutations(
			[open(), done()],
			[
				{ type: 'patch', id: 'b', patch: { doneAt: DONE } },
				{ type: 'patch', id: 'b', patch: { doneAt: null } }
			]
		);
		expect(ids(out[0])).toEqual(['a', 'b', 'c']);
		expect(ids(out[1])).toEqual(['x']);
	});

	test('data that already contains a change is not changed again', () => {
		const list = (): ScopedList<T> => ({
			scope: { day: DAY },
			tasks: [task('a', { doneAt: DONE }), task('b', { order: 1 }), task('c', { order: 2 })]
		});
		const all: TaskMutation<T>[] = [
			{ type: 'add', task: task('n'), position: 'top' },
			{ type: 'reorder', id: 'c', dir: 'up', past: 'b' },
			{ type: 'patch', id: 'a', patch: { doneAt: null } },
			{ type: 'move', id: 'b', day: DAY, beforeId: 'n' },
			{ type: 'delete', id: 'c' }
		];
		for (const m of all) {
			const once = applyMutation([list()], m);
			expect(ids(applyMutation(once, m)[0])).toEqual(ids(once[0]));
		}
	});

	test('an unchecked row goes back to its stored place, also after ↑/↓', () => {
		const home: ScopedList<T> = {
			scope: { day: DAY, doneLast: true },
			tasks: [task('b', { order: 1 }), task('c', { order: 2 }), task('a', { doneAt: DONE })]
		};
		const uncheck: TaskMutation<T> = { type: 'patch', id: 'a', patch: { doneAt: null } };
		expect(ids(applyMutation([home], uncheck)[0])).toEqual(['a', 'b', 'c']);
		const moved = applyMutations(
			[home],
			[{ type: 'reorder', id: 'c', dir: 'up', past: 'b' }, uncheck]
		);
		expect(ids(moved[0])).toEqual(['a', 'c', 'b']);
	});

	test('the input lists are never changed', () => {
		const lists = [open(), done()];
		applyMutations(lists, [
			{ type: 'patch', id: 'a', patch: { doneAt: DONE } },
			{ type: 'move', id: 'b', day: NEXT }
		]);
		expect(ids(lists[0])).toEqual(['a', 'b', 'c']);
		expect(lists[0].tasks[0].doneAt).toBeNull();
	});
});

describe('pending entries', () => {
	const m = (id: string): TaskMutation => ({ type: 'delete', id });
	const entries: PendingEntry[] = [
		{ key: 1, mutations: [m('a')], seq: 10 },
		{ key: 2, mutations: [m('b')], seq: 12 },
		{ key: 3, mutations: [m('c')], seq: null }
	];

	test('data stamped with a seq leaves out what it already contains', () => {
		expect(activeMutations(entries, 9).map((x) => x.type === 'delete' && x.id)).toEqual([
			'a',
			'b',
			'c'
		]);
		expect(activeMutations(entries, 10).map((x) => x.type === 'delete' && x.id)).toEqual([
			'b',
			'c'
		]);
		expect(activeMutations(entries, 99).map((x) => x.type === 'delete' && x.id)).toEqual(['c']);
		expect(unsettled(entries, 12).map((e) => e.key)).toEqual([3]);
	});

	test('a running request always stays', () => {
		expect(unsettled(entries, Number.MAX_SAFE_INTEGER).map((e) => e.key)).toEqual([3]);
	});
});

describe('addMutation', () => {
	const quests = [{ id: 'q1', name: 'Write', color: 'blue' }];
	const form = (fields: Record<string, string>) => {
		const f = new FormData();
		for (const [k, v] of Object.entries(fields)) f.set(k, v);
		return f;
	};

	test('reads the add form like the server does', () => {
		const m = addMutation(form({ title: '  Draft  ', duration: '25', questId: 'q1' }), DAY, quests);
		expect(m?.position).toBe('bottom');
		expect(m?.task).toMatchObject({
			title: 'Draft',
			durationMin: 25,
			kind: 'quest',
			questId: 'q1',
			questName: 'Write',
			questColor: 'blue',
			day: DAY,
			doneAt: null,
			repeat: null,
			hasTime: false
		});
	});

	test('Other, top, repeat and the backlog', () => {
		const m = addMutation(
			form({ title: 'x', questId: 'other', pos: 'top', repeat: 'daily' }),
			DAY,
			quests
		);
		expect(m?.position).toBe('top');
		expect(m?.task).toMatchObject({ kind: 'other', questId: null, questName: null });
		expect(m?.task.repeat?.startDay).toBe(DAY);
		const b = addMutation(form({ title: 'x', questId: '', repeat: 'daily' }), null, quests);
		expect(b?.task.day).toBeNull();
		expect(b?.task.repeat).toBeNull(); // a backlog add ignores repeat
	});

	test('input the server would refuse is not optimistic', () => {
		expect(addMutation(form({ title: '   ' }), DAY, quests)).toBeNull();
		expect(addMutation(form({ title: 'x', duration: '0' }), DAY, quests)).toBeNull();
		expect(addMutation(form({ title: 'x', repeat: 'hourly' }), DAY, quests)).toBeNull();
		expect(addMutation(form({ title: 'x', questId: 'unknown' }), DAY, quests)).toBeNull();
	});

	test('the form sends the id the row already has', () => {
		const fields = form({ title: 'x' });
		const add = addMutation(fields, DAY, quests)!;
		expect(isUuid(add.task.id)).toBe(true);
		expect(fields.get('id')).toBe(add.task.id);
	});
});

describe('overlayHome', () => {
	const base = () => ({
		day: DAY,
		questFilter: null,
		hideDone: false,
		dayCounts: { total: 3, open: 2 },
		questTasks: [task('a'), task('b', { order: 1 })],
		otherTasks: [task('o', { kind: 'other', questId: null })],
		backlog: [task('bl', { day: null })],
		otherBacklog: [],
		overdue: [task('od', { day: '2026-12-01' })]
	});

	test('no mutations: the data passes through', () => {
		const data = base();
		expect(overlayHome(data, [])).toBe(data);
	});

	test('the counts follow the overlay (the "All done" card)', () => {
		const v = overlayHome(base(), [
			{ type: 'patch', id: 'a', patch: { doneAt: DONE } },
			{ type: 'move', id: 'b', day: null }
		]);
		expect(v.questTasks.map((t) => t.id)).toEqual(['a']);
		expect(v.backlog.map((t) => t.id)).toEqual(['bl', 'b']);
		expect(v.dayCounts).toEqual({ total: 2, open: 0 });
	});

	test('an overdue task moved to today joins the list; hideDone hides a checked row', () => {
		const v = overlayHome({ ...base(), hideDone: true }, [
			{ type: 'move', id: 'od', day: DAY },
			{ type: 'patch', id: 'a', patch: { doneAt: DONE } }
		]);
		expect(v.overdue).toEqual([]);
		expect(v.questTasks.map((t) => t.id)).toEqual(['b', 'od']);
		expect(v.dayCounts).toEqual({ total: 4, open: 2 });
	});
});

describe('overlayPlan', () => {
	const col = (day: string, tasks: T[] = []) => ({
		day,
		questTasks: tasks,
		questDone: [] as T[],
		otherTasks: [] as T[],
		otherDone: [] as T[]
	});
	const data = () => ({
		today: DAY,
		questFilter: null,
		hideDone: false,
		columns: [col(DAY, [task('a'), task('b', { order: 1 })]), col(NEXT)],
		backlogGroups: [
			{ key: 'q1', open: [] as T[], done: [] as T[] },
			{ key: 'other', open: [] as T[], done: [] as T[] }
		],
		overdue: [] as T[]
	});

	test('empty backlog groups are hidden, the count is open rows', () => {
		const v = overlayPlan(data(), []);
		expect(v.backlogGroups).toEqual([]);
		expect(v.backlogCount).toBe(0);
	});

	test('drag & drop to another day, check, and into an empty backlog group', () => {
		const v = overlayPlan(data(), [
			{ type: 'move', id: 'a', day: NEXT },
			{ type: 'patch', id: 'b', patch: { doneAt: DONE } }
		]);
		expect(v.columns[0].questTasks).toEqual([]);
		expect(v.columns[0].questDone.map((t) => t.id)).toEqual(['b']);
		expect(v.columns[1].questTasks.map((t) => t.id)).toEqual(['a']);
		const b = overlayPlan(data(), [{ type: 'move', id: 'a', day: null }]);
		expect(b.backlogGroups.map((g) => g.key)).toEqual(['q1']);
		expect(b.backlogCount).toBe(1);
	});

	test('hideDone: a checked row leaves the board', () => {
		const v = overlayPlan({ ...data(), hideDone: true }, [
			{ type: 'patch', id: 'a', patch: { doneAt: DONE } }
		]);
		expect(v.columns[0].questTasks.map((t) => t.id)).toEqual(['b']);
		expect(v.columns[0].questDone).toEqual([]);
	});
});
