/**
 * Quick capture (command palette, "Add task: …"): `Write report @Work` puts the task into the
 * open quest named like the text after `@`, else into the first whose name starts with it;
 * without a matching quest the whole text is the title of an "Other" task. Pure and client-safe.
 */
export interface QuickAdd<Q extends { name: string }> {
	title: string;
	quest: Q | null;
}

export function parseQuickAdd<Q extends { name: string }>(
	text: string,
	quests: readonly Q[]
): QuickAdd<Q> {
	const raw = text.trim();
	const at = raw.lastIndexOf('@');
	if (at < 0) return { title: raw, quest: null };
	const hint = raw
		.slice(at + 1)
		.trim()
		.toLowerCase();
	const title = raw.slice(0, at).trim();
	if (!hint || !title) return { title: raw, quest: null };
	const quest =
		quests.find((q) => q.name.toLowerCase() === hint) ??
		quests.find((q) => q.name.toLowerCase().startsWith(hint));
	return quest ? { title, quest } : { title: raw, quest: null };
}
