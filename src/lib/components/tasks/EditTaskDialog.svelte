<script lang="ts">
	import { refreshAll } from '$app/navigation';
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
	 * and saves through `PATCH /api/tasks/[id]`; the server's field errors show inline. Notes are
	 * always visible: a multi-line row under title, quest and duration that grows with its text
	 * (like Reminders' "Notes").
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

	/** Grows the notes field with its text where CSS `field-sizing` is missing (older Safari). */
	function autogrow(el: HTMLTextAreaElement) {
		if (CSS.supports('field-sizing', 'content')) return;
		const fit = () => {
			el.style.height = 'auto';
			el.style.height = `${el.scrollHeight}px`;
		};
		fit();
		el.addEventListener('input', fit);
		return () => el.removeEventListener('input', fit);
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
				<div class="notes-row">
					<textarea
						name="description"
						rows="3"
						maxlength={TASK_NOTES_MAX}
						aria-label={e.notes}
						aria-invalid={errors.description ? true : undefined}
						placeholder={e.notesPlaceholder}
						bind:value={notes}
						{@attach autogrow}></textarea>
				</div>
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

	/* Notes: a borderless multi-line field filling its row (the row is the field). */
	.notes-row {
		display: flex;
		min-height: var(--grouped-row-h);
		padding: var(--space-3) var(--grouped-inset);
	}
	.notes-row:has(:focus-visible) {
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
		max-height: 12lh; /* then it scrolls, so the sheet keeps its Save button in reach */
		font-family: inherit;
		line-height: 1.4;
		/* The focused field scrolls clear of the keyboard and the sticky button row. */
		scroll-margin-block: var(--space-6);
	}
	textarea::placeholder {
		color: var(--text-faint);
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
