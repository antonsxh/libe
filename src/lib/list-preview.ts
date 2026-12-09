/**
 * Long lists show their first rows and a "Show N more" (like Home's Overdue): a list that grows
 * with the user's history — a backlog of hundreds, a quest's past — would otherwise put every
 * row into the page, and render, hydrate and re-render it after every tap. The rest is one tap
 * away.
 *
 * The command palette's jump to a task shows it even past a folded list's preview
 * (`#lib/reveal.svelte.ts`).
 */

/** Rows a folded list shows (Plan's backlog rail per quest, Focus's backlog, Home's backlog). */
export const LIST_PREVIEW = 8;

/**
 * The first `limit` rows unless `expanded`, plus any row `keep` asks for (the selected one, the
 * one the palette reveals) in its place; `hidden` = rows left out.
 */
export function previewList<T>(
	items: readonly T[],
	expanded: boolean,
	limit = LIST_PREVIEW,
	keep: (item: T) => boolean = () => false
): { shown: T[]; hidden: number } {
	if (expanded || items.length <= limit) return { shown: items.slice(), hidden: 0 };
	const shown = items.filter((item, i) => i < limit || keep(item));
	return { shown, hidden: items.length - shown.length };
}

/**
 * `previewList` for one flat list made of runs (a backlog in quest order): the first `limit`
 * rows of each run (`groupOf`) unless `expanded`, in list order.
 */
export function previewRuns<T>(
	items: readonly T[],
	groupOf: (item: T) => string,
	expanded: boolean,
	limit = LIST_PREVIEW,
	keep: (item: T) => boolean = () => false
): { shown: T[]; hidden: number } {
	if (expanded) return { shown: items.slice(), hidden: 0 };
	const seen = new Map<string, number>();
	const shown = items.filter((item) => {
		const key = groupOf(item);
		const n = seen.get(key) ?? 0;
		seen.set(key, n + 1);
		return n < limit || keep(item);
	});
	return { shown, hidden: items.length - shown.length };
}
