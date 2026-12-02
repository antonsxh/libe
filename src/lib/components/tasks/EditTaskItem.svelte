<script lang="ts">
	import { Pencil } from '@lucide/svelte';
	import { useTimer, type TaskRef } from '#lib/timer-store.svelte.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	/** The "Edit…" item of every task ⋯ menu: opens the app-wide edit dialog (`timer.editTarget`). */
	type Props = { task: TaskRef; close: () => void };
	let { task, close }: Props = $props();
	const timer = useTimer();
	const t = useI18n();
</script>

<button
	type="button"
	class="item"
	role="menuitem"
	onclick={() => {
		close();
		timer.editTarget = { id: task.id, title: task.title };
	}}
>
	<Pencil size={14} />
	{t.tasks.edit.menu}
</button>

<style>
	.item {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		padding: var(--space-2) var(--space-3);
		background: transparent;
		border: none;
		border-radius: var(--radius-sm);
		color: var(--text-2);
		font-size: var(--fs-sm);
		text-align: left;
		white-space: nowrap;
	}
	.item:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
</style>
