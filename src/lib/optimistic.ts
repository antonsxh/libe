/**
 * Optimistic task lists — the pure part. A tap (check, add, ↑/↓, move, delete, edit) becomes a
 * {@link TaskMutation} that the page applies **on top of** its server data at once
 * (`applyMutations`), while the request runs in the background. The server stays the source of
 * truth: each mutation lives only until data arrives that already contains it (its `seq`, see
 * `server/data-seq.ts` and `#lib/pending.svelte.ts`), or is dropped again when the server
 * refuses it (rollback). Nothing here is ever stored on the client.
 *
 * Every list a page shows is a {@link ScopedList}: its tasks plus the rule that says which
 * tasks belong in it (day or backlog, kind, quest, quest filter, open/done, overdue). A
 * mutation changes a task; the task then leaves every list it no longer matches and enters the
 * ones it newly matches — the same rules the server's queries use, so a checked task moves to
 * Plan's done group, a task moved to tomorrow leaves Home's "Today", and so on.
 */
import { moveWithinGroup } from '#lib/ordering.ts';
import { parseTaskDuration, validateTaskTitle } from '#lib/task-form.ts';
import { parseRepeatPreset, presetRule } from '#lib/recurrence.ts';
import type { TaskWithQuest } from '#lib/server/tasks.ts';

/** The fields of a task row the overlay reads or changes (`TaskWithQuest` has them all). */
export interface TaskLike {
	id: string;
	kind: 'quest' | 'other';
	questId: string | null;
	day: string | null;
	doneAt: Date | string | null;
	order: number;
}

/** Fields an edit or a check may change. */
export type TaskPatch<T extends TaskLike> = Partial<Omit<T, 'id' | 'day' | 'order'>>;

export type TaskMutation<T extends TaskLike = TaskLike> =
	/**
	 * Check/uncheck (`doneAt`), or the edit dialog (title, minutes, quest/kind, notes).
	 * `doneDay`: a check of a backlog task plans it for this day, like the server does.
	 */
	| { type: 'patch'; id: string; patch: TaskPatch<T>; doneDay?: string }
	/** Another day (`null` = backlog): before `beforeId` when it is in the list, else at the end. */
	| { type: 'move'; id: string; day: string | null; beforeId?: string | null }
	/** ↑/↓ inside its list and open/done group. */
	| { type: 'reorder'; id: string; dir: 'up' | 'down' }
	| { type: 'delete'; id: string }
	/** A new task (a temporary id until the server answers) at the top or bottom of its list. */
	| { type: 'add'; task: T; position: 'top' | 'bottom' };

/** Which tasks a list holds — every given field must match (see {@link inScope}). */
export interface ListScope {
	/** Planned day; `null` = the backlog. Ignored when `overdueBefore` is set. */
	day?: string | null;
	kind?: 'quest' | 'other';
	/** One quest's tasks (a backlog group). */
	questId?: string | null;
	/** `?q=` filter: quest tasks only of these quests (Other tasks are not filtered). */
	questIds?: readonly string[] | null;
	/** Open (`false`) or done (`true`) tasks only; unset = both. */
	done?: boolean;
	/** Overdue list: open tasks planned before this day. */
	overdueBefore?: string;
	/** Never takes in a task (e.g. a hidden done group) — rows can still change or leave. */
	closed?: boolean;
}

export interface ScopedList<T extends TaskLike> {
	scope: ListScope;
	tasks: T[];
}

/** Does `task` belong in a list with `scope`? */
export function inScope(scope: ListScope, task: TaskLike): boolean {
	if (scope.overdueBefore !== undefined) {
		if (task.day === null || task.day >= scope.overdueBefore || task.doneAt !== null) return false;
	} else if (scope.day !== undefined && task.day !== scope.day) return false;
	if (scope.kind !== undefined && task.kind !== scope.kind) return false;
	if (scope.questId !== undefined && task.questId !== scope.questId) return false;
	if (
		scope.questIds &&
		task.kind === 'quest' &&
		(task.questId === null || !scope.questIds.includes(task.questId))
	)
		return false;
	if (scope.done !== undefined && (task.doneAt !== null) !== scope.done) return false;
	return true;
}

/** The task's current version in any of the lists. */
function findTask<T extends TaskLike>(lists: readonly ScopedList<T>[], id: string): T | undefined {
	for (const list of lists) {
		const task = list.tasks.find((t) => t.id === id);
		if (task) return task;
	}
	return undefined;
}

/** Where a changed task goes in a list that newly takes it in. */
type Placement = 'order' | 'top' | 'bottom' | { before: string | null };

function insert<T extends TaskLike>(tasks: T[], task: T, placement: Placement): T[] {
	const next = tasks.slice();
	if (placement === 'top') next.unshift(task);
	else if (placement === 'bottom') next.push(task);
	else if (placement === 'order') {
		// Its stored place (a check keeps `order`): before the first row sorted after it.
		const at = next.findIndex((t) => t.order > task.order);
		next.splice(at < 0 ? next.length : at, 0, task);
	} else {
		const at = placement.before === null ? -1 : next.findIndex((t) => t.id === placement.before);
		next.splice(at < 0 ? next.length : at, 0, task);
	}
	return next;
}

/**
 * Put `task` (changed) into every list it matches and take it out of every other one. A list
 * that already holds it keeps its place (`order` placement) or re-inserts it (a move).
 */
function place<T extends TaskLike>(
	lists: readonly ScopedList<T>[],
	task: T,
	placement: Placement
): ScopedList<T>[] {
	return lists.map((list) => {
		const at = list.tasks.findIndex((t) => t.id === task.id);
		const fits = inScope(list.scope, task);
		if (at >= 0 && !fits) return { ...list, tasks: list.tasks.filter((t) => t.id !== task.id) };
		if (at >= 0 && placement === 'order') {
			const tasks = list.tasks.slice();
			tasks[at] = task;
			return { ...list, tasks };
		}
		if (at >= 0) {
			const rest = list.tasks.filter((t) => t.id !== task.id);
			return { ...list, tasks: insert(rest, task, placement) };
		}
		if (fits && !list.scope.closed) return { ...list, tasks: insert(list.tasks, task, placement) };
		return list;
	});
}

/** Apply one mutation to the lists (unknown tasks: no change, like the server's no-op). */
export function applyMutation<T extends TaskLike>(
	lists: readonly ScopedList<T>[],
	m: TaskMutation<T>
): ScopedList<T>[] {
	switch (m.type) {
		case 'add':
			if (findTask(lists, m.task.id)) return lists.slice();
			return place(lists, m.task, m.position);
		case 'delete':
			return lists.map((list) =>
				list.tasks.some((t) => t.id === m.id)
					? { ...list, tasks: list.tasks.filter((t) => t.id !== m.id) }
					: list
			);
		case 'patch': {
			const task = findTask(lists, m.id);
			if (!task) return lists.slice();
			const next = { ...task, ...m.patch } as T;
			// Checking a backlog task off plans it for the day it was done.
			const doneDay = m.doneDay ?? null;
			const planned =
				doneDay !== null && task.day === null && task.doneAt === null && next.doneAt !== null;
			if (planned) next.day = doneDay;
			// A task that changes its list (quest ↔ Other, backlog → day) lands at the bottom of it.
			const moved =
				planned || next.kind !== task.kind || (next.day === null && next.questId !== task.questId);
			return place(lists, next, moved ? 'bottom' : 'order');
		}
		case 'move': {
			const task = findTask(lists, m.id);
			if (!task) return lists.slice();
			if (task.day === m.day && !m.beforeId) return lists.slice(); // the server's no-op
			return place(lists, { ...task, day: m.day }, { before: m.beforeId ?? null });
		}
		case 'reorder':
			return lists.map((list) => {
				if (!list.tasks.some((t) => t.id === m.id)) return list;
				const next = moveWithinGroup(
					list.tasks,
					m.id,
					m.dir,
					(a, b) => (a.doneAt === null) === (b.doneAt === null)
				);
				return next ? { ...list, tasks: next } : list;
			});
	}
}

/** Apply the pending mutations in the order they were made. */
export function applyMutations<T extends TaskLike>(
	lists: readonly ScopedList<T>[],
	mutations: readonly TaskMutation<T>[]
): ScopedList<T>[] {
	let next = lists.slice();
	for (const m of mutations) next = applyMutation(next, m);
	return next;
}

/** Mark for a temporary id of an optimistically added task (never a UUID). */
export const TEMP_ID_PREFIX = 'tmp-';

export function isTempId(id: string): boolean {
	return id.startsWith(TEMP_ID_PREFIX);
}

/** Replace a temporary id in the mutations once the server named the real one. */
export function swapId<T extends TaskLike>(
	mutations: readonly TaskMutation<T>[],
	tempId: string,
	realId: string
): TaskMutation<T>[] {
	return mutations.map((m) => {
		if (m.type === 'add')
			return m.task.id === tempId ? { ...m, task: { ...m.task, id: realId } } : m;
		const swapped = 'beforeId' in m && m.beforeId === tempId ? { ...m, beforeId: realId } : m;
		return swapped.id === tempId ? { ...swapped, id: realId } : swapped;
	});
}

/**
 * One pending entry of the client's store: the mutations of one request, and the server's
 * `seq` once it answered (null while it runs).
 */
export interface PendingEntry<T extends TaskLike = TaskLike> {
	key: number;
	mutations: TaskMutation<T>[];
	seq: number | null;
}

/**
 * The mutations a page shows over data stamped `dataSeq`: those still running, and those the
 * server confirmed with a later `seq` than the data (the refresh that contains them is still
 * on its way). An entry the data already contains is left out — never applied twice.
 */
export function activeMutations<T extends TaskLike>(
	entries: readonly PendingEntry<T>[],
	dataSeq: number | undefined
): TaskMutation<T>[] {
	return entries
		.filter((e) => e.seq === null || dataSeq === undefined || e.seq > dataSeq)
		.flatMap((e) => e.mutations);
}

/** Entries to keep once data stamped `dataSeq` is on screen (the rest are in it). */
export function unsettled<T extends TaskLike>(
	entries: readonly PendingEntry<T>[],
	dataSeq: number
): PendingEntry<T>[] {
	return entries.filter((e) => e.seq === null || e.seq > dataSeq);
}

let tempCounter = 0;

/** A quest the add row's picker offers. */
export interface QuestChoice {
	id: string;
	name: string;
	color: string | null;
}

/**
 * The optimistic row of an add form (`TaskAddForm`): the posted fields read like the server's
 * `addTaskAction` reads them — title, minutes, repeat, `questId` (`'other'`/empty = Other),
 * `pos` — into a task with a temporary id on `day` (`null` = the backlog). `null` when the
 * input would be refused (the form then waits for the server's error as before) or the quest
 * is unknown here.
 */
export function addMutation(
	form: FormData,
	day: string | null,
	quests: readonly QuestChoice[],
	{ now = new Date() }: { now?: Date } = {}
): Extract<TaskMutation<TaskWithQuest>, { type: 'add' }> | null {
	const title = validateTaskTitle(String(form.get('title') ?? ''));
	const duration = parseTaskDuration(String(form.get('duration') ?? ''));
	const repeat = parseRepeatPreset(form.get('repeat'));
	if (!title.ok || !duration.ok || !repeat) return null;
	const questId = String(form.get('questId') ?? '');
	const other = questId === '' || questId === 'other';
	const quest = other ? null : quests.find((q) => q.id === questId);
	if (!other && !quest) return null;
	const rule = day ? presetRule(repeat, day) : null;
	const position = form.get('pos') === 'top' ? 'top' : 'bottom';
	const task: TaskWithQuest = {
		id: `${TEMP_ID_PREFIX}${++tempCounter}`,
		kind: quest ? 'quest' : 'other',
		questId: quest?.id ?? null,
		questName: quest?.name ?? null,
		questColor: quest?.color ?? null,
		title: title.title,
		description: '',
		durationMin: duration.minutes,
		day,
		seriesId: null,
		occurrenceDay: null,
		doneAt: null,
		order: position === 'top' ? Number.MIN_SAFE_INTEGER : Number.MAX_SAFE_INTEGER,
		createdAt: now,
		repeat: rule && day ? { rule, startDay: day } : null,
		hasTime: false
	};
	return { type: 'add', task, position };
}
