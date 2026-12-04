<script lang="ts">
	import { formAction } from '#lib/form-action.ts';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import Dialog from '#lib/components/Dialog.svelte';
	import Button from '#lib/components/Button.svelte';
	import { formatMinutes } from '#lib/dates.ts';
	import { parseClock, type BlockEditor, type BlockFormResult } from '#lib/timeline.ts';
	import type { PlannedLogState } from '#lib/server/planned-log.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	type Props = {
		editor: BlockEditor;
		/** `data.form` — re-shows a validation error while the dialog stays open. */
		form: BlockFormResult | null | undefined;
		onclose: () => void;
	};

	let { editor, form, onclose }: Props = $props();
	const t = useI18n();

	let open = $state(true);
	// svelte-ignore state_referenced_locally — initial values; the dialog remounts per editor.
	let start = $state(editor.start);
	// svelte-ignore state_referenced_locally
	let duration = $state(editor.duration);
	// svelte-ignore state_referenced_locally
	let day = $state(editor.day ?? '');

	const isEdit = $derived(editor.blockId !== undefined);
	const failed = $derived(
		form != null &&
			form.ok === false &&
			form.intent === (isEdit ? 'blockUpdate' : 'block') &&
			(isEdit ? form.blockId === editor.blockId : form.taskId === editor.taskId)
	);
	const errorMessage = $derived(failed ? (form?.errors?.time ?? t.home.block.fallbackError) : '');

	/** Live “7:45 PM → 8:15 PM” preview mirroring the server-side span check. */
	const preview = $derived.by(() => {
		const startMin = parseClock(start);
		const dur = Math.round(Number(duration));
		if (startMin === null || !Number.isFinite(dur) || dur <= 0 || startMin + dur > 1440)
			return null;
		return `${formatMinutes(startMin)} – ${formatMinutes(startMin + dur)}`;
	});

	/* ── "Log as planned": the stored block → a logged session ─────────────── */
	/** What the server would log (null until it answered, and for new blocks). */
	let planned = $state<PlannedLogState | null>(null);
	let logging = $state(false);
	let logError = $state('');
	const dirty = $derived(
		start !== editor.start ||
			// A number input binds a number.
			String(duration) !== editor.duration ||
			day !== (editor.day ?? '')
	);

	async function loadPlanned(blockId: string) {
		const res = await fetch(`/api/sessions?blockId=${blockId}`).catch(() => null);
		const body = res?.ok ? await res.json().catch(() => null) : null;
		planned = body?.planned ?? null;
	}
	$effect(() => {
		if (editor.blockId !== undefined) void loadPlanned(editor.blockId);
	});

	async function logPlanned() {
		if (logging) return;
		logging = true;
		logError = '';
		try {
			const res = await fetch('/api/sessions', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ blockId: editor.blockId })
			});
			const body = (await res.json().catch(() => null)) as {
				ok?: boolean;
				errors?: Record<string, string>;
			} | null;
			if (!body?.ok) {
				logError = Object.values(body?.errors ?? {})[0] ?? t.common.couldNotSave(res.status);
				if (editor.blockId !== undefined) await loadPlanned(editor.blockId);
				return;
			}
			// Reload first, so the logged time is there when the dialog disappears.
			await refreshAll();
			open = false;
		} catch {
			logError = t.common.networkError;
		} finally {
			logging = false;
		}
	}

	function close() {
		open = false;
	}
</script>

<Dialog
	bind:open
	onclosed={onclose}
	title={isEdit ? t.home.block.titleEdit : t.home.block.titleNew}
>
	<!-- The delete form must stay outside the edit form (no nested <form>); buttons attach via
	     `form=`. -->
	<form
		id="block-form"
		method="POST"
		action={formAction(isEdit ? 'blockUpdate' : 'block')}
		use:enhance={() => {
			return async ({ result, update }) => {
				// Re-render with fresh data (and re-show errors on failure), then close on success.
				await update();
				if (result.type === 'success') open = false;
			};
		}}
	>
		<p class="muted task-name">{editor.taskTitle}</p>

		{#if failed}
			<p class="form-error" role="alert">{errorMessage}</p>
		{/if}

		{#if editor.day !== undefined}
			<label class="field day-field">
				<span class="label">{t.home.block.day}</span>
				<input name="day" type="date" required bind:value={day} />
			</label>
		{/if}

		<div class="fields">
			<label class="field">
				<span class="label">{t.common.start}</span>
				<input name="time" type="time" required bind:value={start} />
			</label>
			<label class="field">
				<span class="label">{t.home.block.duration}</span>
				<input
					name="duration"
					type="number"
					min="5"
					max="1440"
					step="5"
					required
					bind:value={duration}
				/>
			</label>
		</div>
		<p class="preview" class:bad={preview === null}>
			{preview ?? t.home.block.invalidSpan}
		</p>

		{#if isEdit}
			<input type="hidden" name="blockId" value={editor.blockId ?? ''} />
		{:else}
			<input type="hidden" name="taskId" value={editor.taskId} />
		{/if}
	</form>

	{#if isEdit}
		<form
			id="block-delete-form"
			method="POST"
			action={formAction('blockDelete')}
			use:enhance={() => {
				return async ({ result, update }) => {
					await update();
					if (result.type === 'success') open = false;
				};
			}}
		>
			<input type="hidden" name="blockId" value={editor.blockId ?? ''} />
		</form>
	{/if}

	{#if planned && planned.status !== 'future'}
		<div class="planned-log" data-testid="planned-log">
			{#if planned.status === 'ready'}
				<Button variant="secondary" type="button" disabled={logging || dirty} onclick={logPlanned}>
					{t.home.block.logPlanned}
				</Button>
				<p class="muted">
					{dirty
						? t.home.block.saveFirst
						: planned.upToNow
							? t.home.block.logUpToNow(planned.from, planned.to)
							: t.home.block.logSpan(planned.from, planned.to)}
				</p>
			{:else}
				<p class="muted">{t.home.block.logged}</p>
			{/if}
		</div>
	{/if}
	{#if logError}<p class="form-error log-error" role="alert">{logError}</p>{/if}

	<div class="actions dialog-actions">
		{#if isEdit}
			<Button variant="ghost" type="submit" form="block-delete-form">{t.common.delete}</Button>
		{/if}
		<span class="spacer"></span>
		<Button variant="secondary" type="button" onclick={close}>{t.common.cancel}</Button>
		<Button variant="primary" type="submit" form="block-form">
			{isEdit ? t.common.save : t.home.block.add}
		</Button>
	</div>
</Dialog>

<style>
	/* No negative top margin: the dialog body scrolls and would clip the name. */
	.task-name {
		margin: 0 0 var(--space-4);
		font-size: var(--fs-sm);
	}
	.day-field {
		margin-bottom: var(--space-3);
	}
	.fields {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-3);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.field input {
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		color: var(--text);
		font-size: var(--fs-md);
		padding: var(--space-2) var(--space-3);
	}
	.field input:hover {
		border-color: var(--border-strong);
	}
	.preview {
		color: var(--text-faint);
		font-size: var(--fs-sm);
		margin: var(--space-2) 0 0;
	}
	.preview.bad {
		color: var(--danger);
	}
	.form-error {
		color: var(--danger);
		font-size: var(--fs-sm);
		margin: 0 0 var(--space-3);
	}
	.planned-log {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		margin-top: var(--space-4);
		padding-top: var(--space-4);
		border-top: 1px solid var(--border);
		font-size: var(--fs-sm);
	}
	.planned-log p {
		margin: 0;
	}
	.log-error {
		margin: var(--space-2) 0 0;
	}
	.actions {
		align-items: center;
		display: flex;
		gap: var(--space-2);
		margin-top: var(--space-5);
	}
	.spacer {
		flex: 1;
	}
</style>
