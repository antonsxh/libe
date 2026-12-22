/**
 * The optimistic overlay (`#lib/optimistic.ts`) for the two task pages: their server lists as
 * {@link ScopedList}s — with the same membership rules as the queries that built them
 * (`+page.server.ts` of Home and Plan) — the pending mutations applied, and the lists put
 * back in the page's shape. Without pending mutations the data passes through unchanged.
 */
import {
	applyMutations,
	type ListScope,
	type ScopedList,
	type TaskLike,
	type TaskMutation
} from '#lib/optimistic.ts';

/* ── Home ─────────────────────────────────────────────────────────────────────── */

export interface HomeLists<T extends TaskLike> {
	day: string;
	questFilter: string[] | null;
	hideDone: boolean;
	dayCounts: { total: number; open: number };
	questTasks: T[];
	otherTasks: T[];
	backlog: T[];
	otherBacklog: T[];
	overdue: T[];
}

export type HomeView<T extends TaskLike> = Pick<
	HomeLists<T>,
	'dayCounts' | 'questTasks' | 'otherTasks' | 'backlog' | 'otherBacklog' | 'overdue'
>;

const openCount = (tasks: readonly TaskLike[]) => tasks.filter((t) => t.doneAt === null).length;

export function overlayHome<T extends TaskLike>(
	data: HomeLists<T>,
	mutations: readonly TaskMutation<T>[]
): HomeView<T> {
	if (mutations.length === 0) return data;
	// Today's lists take done rows in here even with `?hideDone=1`: they are counted, then hidden.
	const scopes: ListScope[] = [
		{ day: data.day, kind: 'quest', questIds: data.questFilter, doneLast: true },
		{ day: data.day, kind: 'other', doneLast: true },
		{ day: null, kind: 'quest' },
		{ day: null, kind: 'other' },
		{ overdueBefore: data.day }
	];
	const lists: ScopedList<T>[] = [
		data.questTasks,
		data.otherTasks,
		data.backlog,
		data.otherBacklog,
		data.overdue
	].map((tasks, i) => ({ scope: scopes[i], tasks }));
	const [quest, other, backlog, otherBacklog, overdue] = applyMutations(lists, mutations).map(
		(l) => l.tasks
	);
	const before = [...data.questTasks, ...data.otherTasks];
	const after = [...quest, ...other];
	const visible = (tasks: T[]) => (data.hideDone ? tasks.filter((t) => t.doneAt === null) : tasks);
	return {
		dayCounts: {
			total: Math.max(0, data.dayCounts.total + after.length - before.length),
			open: Math.max(0, data.dayCounts.open + openCount(after) - openCount(before))
		},
		questTasks: visible(quest),
		otherTasks: visible(other),
		backlog,
		otherBacklog,
		overdue
	};
}

/* ── Plan ─────────────────────────────────────────────────────────────────────── */

export interface PlanColumnLists<T extends TaskLike> {
	day: string;
	questTasks: T[];
	questDone: T[];
	otherTasks: T[];
	otherDone: T[];
}

export interface PlanBacklogGroup<T extends TaskLike> {
	/** A quest id, or `'other'`. */
	key: string;
	open: T[];
	done: T[];
}

export interface PlanLists<
	T extends TaskLike,
	C extends PlanColumnLists<T>,
	G extends PlanBacklogGroup<T>
> {
	today: string;
	questFilter: string[] | null;
	hideDone: boolean;
	columns: C[];
	/** Every backlog group, empty ones too (a task may move into one). */
	backlogGroups: G[];
	overdue: T[];
}

export interface PlanView<T extends TaskLike, C, G> {
	columns: C[];
	/** Groups with at least one row. */
	backlogGroups: G[];
	overdue: T[];
	/** Open backlog tasks (the rail's / phone button's count). */
	backlogCount: number;
}

export function overlayPlan<
	T extends TaskLike,
	C extends PlanColumnLists<T>,
	G extends PlanBacklogGroup<T>
>(data: PlanLists<T, C, G>, mutations: readonly TaskMutation<T>[]): PlanView<T, C, G> {
	const shown = (groups: G[]) => groups.filter((g) => g.open.length + g.done.length > 0);
	const count = (groups: G[]) => groups.reduce((n, g) => n + g.open.length, 0);
	if (mutations.length === 0)
		return {
			columns: data.columns,
			backlogGroups: shown(data.backlogGroups),
			overdue: data.overdue,
			backlogCount: count(data.backlogGroups)
		};
	const lists: ScopedList<T>[] = [];
	const q = data.questFilter;
	const closed = data.hideDone;
	for (const col of data.columns) {
		const day = col.day;
		lists.push(
			{ scope: { day, kind: 'quest', questIds: q, done: false }, tasks: col.questTasks },
			{ scope: { day, kind: 'quest', questIds: q, done: true, closed }, tasks: col.questDone },
			{ scope: { day, kind: 'other', done: false }, tasks: col.otherTasks },
			{ scope: { day, kind: 'other', done: true, closed }, tasks: col.otherDone }
		);
	}
	for (const g of data.backlogGroups) {
		const scope: ListScope =
			g.key === 'other'
				? { day: null, kind: 'other' }
				: { day: null, kind: 'quest', questId: g.key };
		lists.push(
			{ scope: { ...scope, done: false }, tasks: g.open },
			{ scope: { ...scope, done: true, closed }, tasks: g.done }
		);
	}
	lists.push({ scope: { overdueBefore: data.today }, tasks: data.overdue });

	const out = applyMutations(lists, mutations).map((l) => l.tasks);
	let i = 0;
	const columns = data.columns.map((col) => ({
		...col,
		questTasks: out[i++],
		questDone: out[i++],
		otherTasks: out[i++],
		otherDone: out[i++]
	}));
	const groups = data.backlogGroups.map((g) => ({ ...g, open: out[i++], done: out[i++] }));
	return {
		columns,
		backlogGroups: shown(groups),
		overdue: out[i],
		backlogCount: count(groups)
	};
}
