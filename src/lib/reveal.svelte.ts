/**
 * The task the command palette is about to scroll to: lists that fold their rows behind
 * "Show N more" (`#lib/list-preview.ts`) keep its row shown, so the palette finds it.
 */
let revealed = $state<string | null>(null);

/** The palette jumps to `id`; its row stays shown until the next jump (`null` = none). */
export function revealTask(id: string | null): void {
	revealed = id;
}

/** Whether `id` is the task the palette is revealing (reactive). */
export function isRevealed(id: string): boolean {
	return revealed === id;
}
