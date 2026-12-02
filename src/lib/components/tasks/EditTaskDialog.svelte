<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { ChevronDown } from '@lucide/svelte';
	import Button from '#lib/components/Button.svelte';
	import Dialog from '#lib/components/Dialog.svelte';
	import GroupedList from '#lib/components/GroupedList.svelte';
	import GroupedRow from '#lib/components/GroupedRow.svelte';
	import QuestPicker, {
		OTHER_VALUE,
		type QuestOption
	} from '#lib/components/tasks/QuestPicker.svelte';
	import { TASK_NOTES_MAX, type TaskEditData, type TaskEditField } from '#lib/task-edit.ts';
	import { TASK_DURATION_MAX_MIN, TASK_TITLE_MAX } from '#lib/task-form.ts';
	import { useTimer, type TaskRef } from '#lib/timer-store.svelte.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	/**
	 * The one app-wide "Edit task" dialog (opened by `timer.editTarget = task`, rendered by the
	 * root layout like Log time): loads the task and the open quests from `GET /api/tasks/[id]`
	 * and saves through `PATCH /api/tasks/[id]`; the server's field errors show inline. Notes
	 * sit behind a native "More options" disclosure, open when the task has notes.
	 */
	type Props = { task: TaskRef };
	let { task }: Props = $props();

	const timer = useTimer();
	const t = useI18n();
	const e = $derived(t.tasks.edit);
	const id = $props.id();
	let open = $state(true);

	let loaded = $state(false);
	let loadError = $state(false);
	let quests = $state<QuestOption[]>([]);
	let title = $state('');
	let quest = $state(OTHER_VALUE);
	let duration = $state<number | string | null>('');
	let notes = $state('');
	let more = $state(false);
	let errors = $state<Partial<Record<TaskEditField | 'form', string>>>({});
	let saving = $state(false);

	$effect(() => {
		let cancelled = false;
		(async () => {
			try {
				const res = await fetch(`/api/tasks/${task.id}`);
				if (!res.ok) throw new Error(String(res.status));
				const body = (await res.json()) as { task: TaskEditData; quests: QuestOption[] };
				if (cancelled) return;
				quests = body.quests;
				title = body.task.title;
				quest = body.task.questId ?? OTHER_VALUE;
				duration = body.task.durationMin ?? '';
				notes = body.task.description;
				more = body.task.description.trim() !== '';
				loaded = true;
			} catch {
				if (!cancelled) loadError = true;
			}
		})();
		return () => (cancelled = true);
	});

	async function submit(ev: SubmitEvent) {
		ev.preventDefault();
		saving = true;
		try {
			const res = await fetch(`/api/tasks/${task.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					title,
					quest,
					duration: duration === null ? '' : String(duration),
					description: notes
				})
			});
			const body = (await res.json().catch(() => null)) as {
				ok: boolean;
				errors?: typeof errors;
			} | null;
			if (!body?.ok) {
				errors = body?.errors ?? { form: t.common.couldNotSave(res.status) };
				// Folded notes with an error must be visible.
				if (errors.description) more = true;
				return;
			}
			errors = {};
			await refreshAll();
			open = false;
		} catch {
			errors = { form: t.common.networkError };
		} finally {
			saving = false;
		}
	}

	const errorList = $derived(Object.values(errors).filter(Boolean));
</script>

<Dialog bind:open title={e.title} onclosed={() => (timer.editTarget = null)}>
	{#if loadError}
		<p class="problem" role="alert">{e.loadFailed}</p>
	{:else if !loaded}
		<p class="muted">{t.common.loading}</p>
	{:else}
		<form class="edit-form" onsubmit={submit} novalidate>
			<GroupedList>
				<GroupedRow>
					<input
						name="title"
						type="text"
						required
						maxlength={TASK_TITLE_MAX}
						aria-label={e.titleLabel}
						aria-invalid={errors.title ? true : undefined}
						placeholder={e.titlePlaceholder}
						autocomplete="off"
						bind:value={title}
					/>
				</GroupedRow>
			</GroupedList>

			<GroupedList>
				<GroupedRow label={e.quest}>
					<QuestPicker {quests} otherOption bind:value={quest} />
				</GroupedRow>
				<GroupedRow label={e.duration} for="{id}-duration">
					<input
						id="{id}-duration"
						class="duration"
						name="duration"
						type="number"
						inputmode="numeric"
						min="1"
						max={TASK_DURATION_MAX_MIN}
						step="1"
						aria-invalid={errors.duration ? true : undefined}
						placeholder={t.common.durationPlaceholder}
						bind:value={duration}
					/>
				</GroupedRow>
			</GroupedList>

			<GroupedList>
				<details class="more" bind:open={more}>
					<summary class="disclosure">
						<span class="grow">{e.more}</span>
						{#if !more}<span class="trail">{e.moreHint}</span>{/if}
						<ChevronDown class="chev" size={18} aria-hidden="true" />
					</summary>
					<div class="more-rows">
						<div class="field-row">
							<textarea
								name="description"
								rows="3"
								maxlength={TASK_NOTES_MAX}
								aria-label={e.notes}
								aria-invalid={errors.description ? true : undefined}
								placeholder={e.notesPlaceholder}
								bind:value={notes}></textarea>
						</div>
					</div>
				</details>
			</GroupedList>

			{#if errorList.length > 0}
				<div class="errors" role="alert">
					{#each errorList as message (message)}<p>{message}</p>{/each}
				</div>
			{/if}

			<div class="foot dialog-actions">
				<Button variant="primary" type="submit" disabled={saving}>{t.common.save}</Button>
			</div>
		</form>
	{/if}
</Dialog>

<style>
	.edit-form {
		display: grid;
		gap: var(--space-5);
		/* Grouped rows sit on the dialog's surface: one step lighter. */
		--grouped-bg: var(--grouped-bg-raised);
		--grouped-separator: var(--grouped-separator-raised);
	}
	.problem {
		color: var(--danger);
	}

	/* "More options": a native disclosure styled as a grouped row (like the quest dialog). */
	.disclosure {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--grouped-row-h);
		padding: var(--space-2) var(--grouped-inset);
		cursor: pointer;
		list-style: none;
		color: var(--text);
		-webkit-tap-highlight-color: transparent;
		transition: background var(--dur) var(--ease);
	}
	.disclosure::-webkit-details-marker {
		display: none;
	}
	.disclosure:focus-visible {
		outline: 2px solid var(--focus-ring);
		outline-offset: -4px;
		border-radius: var(--radius-md);
		box-shadow: none;
	}
	@media (hover: hover) {
		.disclosure:hover {
			background: var(--surface-hover);
		}
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.trail {
		color: var(--text-muted);
		font-size: var(--fs-sm);
	}
	.disclosure :global(.chev) {
		flex: none;
		color: var(--text-faint);
		transition: rotate var(--dur) var(--ease);
	}
	.more[open] > .disclosure :global(.chev) {
		rotate: 180deg;
	}
	.more-rows > * {
		position: relative;
	}
	.more-rows > *::before {
		content: '';
		position: absolute;
		top: 0;
		left: var(--grouped-inset);
		right: 0;
		height: 1px;
		background: var(--grouped-separator);
		pointer-events: none;
	}
	.field-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--grouped-row-h);
		padding: var(--space-2) var(--grouped-inset);
	}
	.field-row:has(:focus-visible) {
		outline: 2px solid var(--focus-ring);
		outline-offset: -4px;
		border-radius: var(--radius-md);
	}
	textarea,
	.duration {
		min-width: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		color: var(--text);
		font-size: var(--fs-md);
	}
	textarea:focus-visible,
	.duration:focus-visible {
		box-shadow: none;
	}
	textarea {
		flex: 1;
		resize: none;
		field-sizing: content; /* grows with its text where supported */
		min-height: 3lh;
		font-family: inherit;
		line-height: 1.4;
	}
	.duration {
		width: 7ch;
		text-align: right;
	}
	[aria-invalid='true'] {
		color: var(--danger);
	}

	.errors {
		display: grid;
		gap: var(--space-1);
		color: var(--danger);
		font-size: var(--fs-sm);
	}
	.foot {
		display: flex;
		justify-content: flex-end;
	}
</style>
