/**
 * The checker: runs a {@link World} through **every** order its events can happen in.
 *
 * A world is real code plus an environment (a server, a network, a person tapping) that only
 * moves when told to. At any moment some events are possible (`enabled`); the checker picks one,
 * looks at the state, and goes on until nothing is left. Then it starts over and picks
 * differently at the last point where it could, until every choice was made (depth-first; the
 * code under test can't be rewound, so each order replays its beginning).
 *
 * Two ways to skip work without missing an outcome:
 * - `fingerprint()`: a state seen before has a future seen before.
 * - `Touch` (sleep sets, Godefroid 1996): two neighbouring steps of different actors that touch
 *   nothing in common give the same result in both orders, so one order is enough.
 * A world uses one of them, never both (together they are unsound).
 *
 * "Every order" is meant within the world: its actors and its events. A bug that needs more
 * actors than a world has is not found.
 */

/** What a step touched. Two steps conflict when one writes what the other reads or writes. */
export interface Touch {
	reads: ReadonlySet<string>;
	writes: ReadonlySet<string>;
	/** Conflicts with everything (e.g. it woke up another actor). */
	all?: boolean;
}

export interface World {
	/** Names of the events possible now; the same state always lists them in the same order. */
	enabled(): string[];
	/** Let one happen. Only worlds without a `fingerprint` have to say what it touched. */
	step(event: string): Promise<Touch | void>;
	fingerprint?(): string;
	/** The event in words, for the trace (default: its name). */
	describe?(event: string): string;
	/** Ids of the rules broken in this state. */
	broken(): string[];
	/** Ids of the rules broken once nothing is left to happen. */
	brokenAtEnd(): string[] | Promise<string[]>;
	close?(): void | Promise<void>;
}

export interface Violation {
	rule: string;
	/** The shortest order that breaks it, among those seen. */
	trace: string[];
}

export interface Report {
	/** Orders run to their end (or to a state seen before). */
	orders: number;
	steps: number;
	violations: Violation[];
}

export function independent(a: Touch, b: Touch): boolean {
	if (a.all || b.all) return false;
	for (const w of a.writes) if (b.writes.has(w) || b.reads.has(w)) return false;
	for (const w of b.writes) if (a.reads.has(w)) return false;
	return true;
}

interface Node {
	todo: string[];
	chosen: string;
	says: string;
	touch?: Touch;
	/** Steps that need no visit from here: their orders are covered elsewhere. */
	asleep: Map<string, Touch>;
}

export interface Options {
	/** Stop at the first broken rule (one of these, if given). */
	until?: readonly string[] | true;
	/** More orders than this is an error, never a silent "all fine". */
	max?: number;
}

export async function explore(
	make: () => World | Promise<World>,
	{ until, max = 200_000 }: Options = {}
): Promise<Report> {
	const path: Node[] = [];
	const seen = new Set<string>();
	const found = new Map<string, string[]>();
	let orders = 0;
	let steps = 0;

	const note = (rules: readonly string[]) => {
		const trace = path.map((n) => n.says);
		for (const rule of rules) {
			const known = found.get(rule);
			if (!known || trace.length < known.length) found.set(rule, trace);
		}
	};
	const enough = () =>
		until === true ? found.size > 0 : !!until && until.some((rule) => found.has(rule));

	for (;;) {
		const world = await make();
		try {
			for (const node of path) {
				if (!world.enabled().includes(node.chosen))
					throw new Error(
						`not repeatable: "${node.chosen}" is not possible any more after ${path
							.slice(0, path.indexOf(node))
							.map((n) => n.chosen)
							.join(' → ')}`
					);
				node.says = world.describe?.(node.chosen) ?? node.chosen;
				node.touch = (await world.step(node.chosen)) ?? undefined;
				steps++;
			}
			for (;;) {
				note(world.broken());
				if (world.fingerprint) {
					const state = world.fingerprint();
					if (seen.has(state)) break;
					seen.add(state);
				}
				const enabled = world.enabled();
				if (enabled.length === 0) {
					note(await world.brokenAtEnd());
					break;
				}
				const parent = path.at(-1);
				const asleep = new Map(
					[...(parent?.asleep ?? [])].filter(
						([, touch]) => parent!.touch && independent(touch, parent!.touch)
					)
				);
				const todo = enabled.filter((e) => !asleep.has(e));
				if (todo.length === 0) break;
				const chosen = todo.shift()!;
				const says = world.describe?.(chosen) ?? chosen;
				const node: Node = { chosen, says, todo, asleep };
				path.push(node);
				node.touch = (await world.step(node.chosen)) ?? undefined;
				steps++;
			}
		} finally {
			await world.close?.();
		}
		if (++orders > max) throw new Error(`more than ${max} orders: make the world smaller`);
		if (enough()) break;

		// Back to the last point with a choice left.
		while (path.length > 0 && path.at(-1)!.todo.length === 0) path.pop();
		const last = path.at(-1);
		if (!last) break;
		if (last.touch) last.asleep.set(last.chosen, last.touch);
		last.chosen = last.todo.shift()!;
	}
	return {
		orders,
		steps,
		violations: [...found].map(([rule, trace]) => ({ rule, trace }))
	};
}
