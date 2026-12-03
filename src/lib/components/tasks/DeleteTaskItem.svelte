<script lang="ts">
	import { enhance } from '$app/forms';
	import { Trash2 } from '@lucide/svelte';
	import Dialog from '#lib/components/Dialog.svelte';
	import { formatDurationMin } from '#lib/duration.ts';
	import { formAction } from '#lib/form-action.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';
	import { usePending } from '#lib/pending.svelte.ts';

	/**
	 * "Delete" for one task, shared by every task list. A task with logged time is only deleted
	 * with `confirm=1` (server guard, `deleteTaskAction`): the first post answers 409
	 * `confirmDelete` + `loggedMin`, and this item then asks — inline in the ⋯ menu (`menu`,
	 * like a quest's delete) or in a small dialog (`icon`, a bare trash button) — before it
	 * posts again with `confirm=1`. A task without logged time is deleted at once.
	 *
	 * Optimistic (`#lib/pending.svelte.ts`) where the answer is known: the row goes on the tap
	 * for a task without any session (`hasTime` false) and for the confirmed post; a task with
	 * time waits for the server's question (its menu must stay to ask it).
	 */
	type Props = {
		taskId: string;
		title: string;
		variant?: 'menu' | 'icon';
		/** Form action name: Home/Plan `deleteTask`, the quest detail `delete`. */
		action?: string;
		/** Closes the surrounding menu after a delete. */
		close?: () => void;
		/**
		 * The task has a session (`TaskWithQuest.hasTime`): the first post will ask. Unknown
		 * (omitted) = not optimistic.
		 */
		hasTime?: boolean;
	};
	let { taskId, title, variant = 'menu', action = 'deleteTask', close, hasTime }: Props = $props();

	const t = useI18n();
	const pending = usePending();
	/** Logged minutes the server reported; set = the confirmation is showing. */
	let loggedMin = $state<number | null>(null);
	let dialogOpen = $state(false);

	const sentence = $derived(
		loggedMin === null ? '' : t.tasks.deleteConfirm(title, formatDurationMin(loggedMin, t.intl))
	);

	function cancel() {
		loggedMin = null;
		dialogOpen = false;
	}

	const submit = pending.enhance(
		(formData) =>
			formData.get('confirm') === '1' || hasTime === false
				? [{ type: 'delete', id: taskId }]
				: null,
		{
			ontap: () => {
				// The row goes now: close its menu with it (a post that will ask keeps it open).
				if (hasTime === false) close?.();
			},
			onfailure: (data) => {
				if (data?.code !== 'confirmDelete') return false;
				loggedMin = Number(data.loggedMin);
				dialogOpen = variant === 'icon';
				// Removed on the tap after all (time logged meanwhile): its menu is gone — say so.
				return hasTime !== false;
			},
			onsuccess: () => {
				cancel();
				close?.();
			}
		}
	);
</script>

{#snippet confirmForm(cls: string)}
	<form method="POST" action={formAction(action)} use:enhance={submit}>
		<input type="hidden" name="taskId" value={taskId} />
		<input type="hidden" name="confirm" value="1" />
		<button type="submit" class={cls} role={variant === 'menu' ? 'menuitem' : undefined}>
			<Trash2 size={14} />
			{t.common.delete}
		</button>
	</form>
{/snippet}

{#if variant === 'menu'}
	{#if loggedMin !== null}
		<div class="confirm" data-testid="delete-confirm">
			<p>{sentence}</p>
			<div class="confirm-actions">
				<button type="button" class="item" role="menuitem" onclick={cancel}>
					{t.common.cancel}
				</button>
				{@render confirmForm('item danger')}
			</div>
		</div>
	{:else}
		<form method="POST" action={formAction(action)} use:enhance={submit}>
			<input type="hidden" name="taskId" value={taskId} />
			<button type="submit" class="item danger" role="menuitem">
				<Trash2 size={14} />
				{t.common.delete}
			</button>
		</form>
	{/if}
{:else}
	<form class="inline" method="POST" action={formAction(action)} use:enhance={submit}>
		<input type="hidden" name="taskId" value={taskId} />
		<button type="submit" class="op danger" aria-label={t.common.deleteTask}>
			<Trash2 size={15} />
		</button>
	</form>
	<Dialog bind:open={dialogOpen} title={t.common.deleteTask} onclosed={cancel}>
		<div class="confirm" data-testid="delete-confirm">
			<p>{sentence}</p>
			<div class="dialog-actions confirm-actions">
				<button type="button" class="item" onclick={cancel}>{t.common.cancel}</button>
				{@render confirmForm('item danger')}
			</div>
		</div>
	</Dialog>
{/if}

<style>
	.inline {
		display: contents;
	}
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
	.item:hover:not(:disabled) {
		background: var(--surface-hover);
		color: var(--text);
	}
	.item.danger {
		color: var(--danger);
	}
	.op {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		height: 30px;
		padding: 0 var(--space-2);
		border: none;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-muted);
		font-size: var(--fs-sm);
		white-space: nowrap;
	}
	@media (hover: hover) {
		.op.danger:hover {
			color: var(--danger);
			background: var(--surface-hover);
		}
	}
	.confirm p {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		color: var(--text-2);
		font-size: var(--fs-xs);
		max-width: 210px;
	}
	.confirm-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-1);
	}
	.confirm-actions form {
		margin: 0;
	}
</style>
