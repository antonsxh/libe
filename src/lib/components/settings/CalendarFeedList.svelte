<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { CalendarDays, ChevronRight, Plus, RefreshCw, Trash2 } from '@lucide/svelte';
	import Button from '#lib/components/Button.svelte';
	import ColorSwatches from '#lib/components/ColorSwatches.svelte';
	import Dialog from '#lib/components/Dialog.svelte';
	import GroupedList from '#lib/components/GroupedList.svelte';
	import GroupedRow from '#lib/components/GroupedRow.svelte';
	import Switch from '#lib/components/Switch.svelte';
	import NoJsSave from './NoJsSave.svelte';
	import SaveStatus from './SaveStatus.svelte';
	import SettingsTile from './SettingsTile.svelte';
	import { createAutosave } from '#lib/autosave.svelte.ts';
	import { formAction } from '#lib/form-action.ts';
	import { formatAgo } from '#lib/auth.ts';
	import {
		CALENDAR_NAME_MAX,
		CALENDAR_URL_MAX,
		DEFAULT_CALENDAR_COLOR
	} from '#lib/calendar-feeds.ts';
	import { questColorVar } from '#lib/quest-colors.ts';
	import type { ErrorCode } from '#lib/i18n/index.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	/**
	 * Settings → Calendars (#46): one row per subscribed calendar (its colour as the tile, the
	 * last update below the name); a row opens its sheet — name, "Show in Calendar" and the
	 * colour save themselves (`updateCalendar`), "Update now" fetches it again, "Remove
	 * calendar…" asks first — and "Add calendar" opens a dialog that takes the link and checks
	 * it on the server before anything is stored (`addCalendar`).
	 */
	type Feed = {
		id: string;
		name: string;
		url: string;
		color: string;
		enabled: boolean;
		syncedAt: Date | null;
		error: ErrorCode | null;
	};
	type Props = {
		feeds: Feed[];
		now: Date;
		/** A rejected update / refresh of one feed (the action's `form`). */
		feedError: { id: string | null; error: string } | null;
		header?: string;
	};
	let { feeds, now, feedError, header }: Props = $props();
	const t = useI18n();
	const c = $derived(t.settings.calendars);
	const id = $props.id();

	const status = (f: Feed) =>
		!f.enabled
			? c.hidden
			: f.error
				? c.failed
				: f.syncedAt
					? c.updatedAgo(formatAgo(f.syncedAt, now, t))
					: c.never;

	/* ── A feed's sheet ── */
	let selectedId = $state<string | null>(null);
	let sheetOpen = $state(false);
	const selected = $derived(feeds.find((f) => f.id === selectedId) ?? null);
	function open(feed: Feed) {
		selectedId = feed.id;
		sheetOpen = true;
	}
	let name = $derived(selected?.name ?? '');
	let enabled = $derived(selected?.enabled ?? true);
	let color = $derived(selected?.color ?? DEFAULT_CALENDAR_COLOR);
	const save = createAutosave();

	let refreshing = $state(false);
	const onRefresh: SubmitFunction = () => {
		refreshing = true;
		return async ({ update }) => {
			await update({ reset: false });
			refreshing = false;
		};
	};

	/* ── Remove (asks first, once the sheet is gone) ── */
	let confirm = $state<{ id: string; name: string } | null>(null);
	let confirmOpen = $state(false);
	let pendingConfirm: { id: string; name: string } | null = null;
	function askRemove(feed: Feed) {
		pendingConfirm = { id: feed.id, name: feed.name };
		sheetOpen = false;
	}
	function sheetClosed() {
		selectedId = null;
		if (pendingConfirm) {
			confirm = pendingConfirm;
			pendingConfirm = null;
			confirmOpen = true;
		}
	}
	const onRemove: SubmitFunction = () => {
		return async ({ update }) => {
			await update();
			confirmOpen = false;
		};
	};

	/* ── Add ── */
	let addOpen = $state(false);
	let addKey = $state(0);
	let adding = $state(false);
	let addError = $state<string | null>(null);
	let addColor = $state<string>(DEFAULT_CALENDAR_COLOR);
	function openAdd() {
		addKey++;
		addError = null;
		addColor = DEFAULT_CALENDAR_COLOR;
		addOpen = true;
	}
	const onAdd: SubmitFunction = () => {
		adding = true;
		addError = null;
		return async ({ result, update }) => {
			adding = false;
			if (result.type === 'success') {
				addOpen = false;
				await update();
				return;
			}
			if (result.type === 'failure')
				addError = (result.data as { error?: string } | undefined)?.error ?? null;
			else await update();
		};
	};
</script>

<GroupedList {header} label={header ? undefined : t.settings.sections.calendars} footer={c.desc}>
	{#each feeds as feed (feed.id)}
		<button
			type="button"
			class="row press"
			aria-haspopup="dialog"
			data-testid="calendar-row"
			onclick={() => open(feed)}
		>
			<SettingsTile color={feed.enabled ? questColorVar(feed.color) : 'var(--tile-neutral)'}>
				<CalendarDays size={16} strokeWidth={2} />
			</SettingsTile>
			<span class="text">
				<span class="name">{feed.name}</span>
				<span class="sub" class:warn={feed.enabled && !!feed.error}>{status(feed)}</span>
			</span>
			<ChevronRight size={16} class="chev" aria-hidden="true" />
		</button>
	{/each}
	<button type="button" class="row add press" aria-haspopup="dialog" onclick={openAdd}>
		<span class="plus" aria-hidden="true"><Plus size={14} strokeWidth={3} /></span>
		<span class="text">{c.add}</span>
	</button>
</GroupedList>

{#if selected}
	{@const err = feedError && feedError.id === selected.id ? feedError.error : null}
	<Dialog bind:open={sheetOpen} onclosed={sheetClosed} title={selected.name}>
		<div class="sheet">
			<form
				method="POST"
				action={formAction('updateCalendar')}
				novalidate
				use:enhance={save.enhance}
				{@attach save.form}
			>
				<input type="hidden" name="id" value={selected.id} />
				<GroupedList>
					<GroupedRow label={c.name} for="{id}-name">
						<input
							id="{id}-name"
							name="name"
							value={name}
							oninput={(e) => (name = e.currentTarget.value)}
							maxlength={CALENDAR_NAME_MAX}
							enterkeyhint="done"
							autocomplete="off"
							aria-invalid={err ? 'true' : undefined}
						/>
					</GroupedRow>
					<div class="switch-row">
						<label class="switch-label" for="{id}-enabled">{c.show}</label>
						<Switch
							id="{id}-enabled"
							name="enabled"
							bind:checked={enabled}
							testid="calendar-enabled"
						/>
					</div>
				</GroupedList>
				<GroupedList label={c.colour}>
					<div class="swatch-row">
						<ColorSwatches name="color" bind:value={color} label={c.colour} />
					</div>
				</GroupedList>
				<NoJsSave />
			</form>
			{#if err}<p class="error" role="alert">{err}</p>{/if}

			<GroupedList label={selected.name}>
				<GroupedRow label={c.url}>
					<span class="url" title={selected.url}>{selected.url}</span>
				</GroupedRow>
				<GroupedRow label={c.updated}>
					<span class:warn={!!selected.error}>
						{selected.syncedAt ? formatAgo(selected.syncedAt, now, t) : c.never}
					</span>
				</GroupedRow>
			</GroupedList>
			{#if selected.error && !err}
				<p class="error" role="status">{t.errors[selected.error]}</p>
			{/if}

			<GroupedList label={c.updateNow}>
				<form method="POST" action={formAction('refreshCalendar')} use:enhance={onRefresh}>
					<input type="hidden" name="id" value={selected.id} />
					<button type="submit" class="row action" disabled={refreshing}>
						<RefreshCw size={16} aria-hidden="true" />
						{refreshing ? c.updating : c.updateNow}
					</button>
				</form>
				<button type="button" class="row danger" onclick={() => askRemove(selected)}>
					<Trash2 size={16} aria-hidden="true" />
					{c.remove}
				</button>
			</GroupedList>
			<SaveStatus />
		</div>
	</Dialog>
{/if}

{#if confirm}
	<Dialog bind:open={confirmOpen} onclosed={() => (confirm = null)} title={c.removeTitle}>
		<p class="confirm-text"><strong>{confirm.name}</strong>{c.removeText}</p>
		<form
			method="POST"
			action={formAction('deleteCalendar')}
			use:enhance={onRemove}
			class="confirm-actions dialog-actions"
		>
			<input type="hidden" name="id" value={confirm.id} />
			<Button variant="secondary" onclick={() => (confirmOpen = false)}>{t.common.cancel}</Button>
			<Button variant="primary" type="submit">{c.removeConfirm}</Button>
		</form>
	</Dialog>
{/if}

{#if addOpen || addKey > 0}
	{#key addKey}
		<Dialog bind:open={addOpen} title={c.addTitle}>
			<form
				class="sheet add-form"
				method="POST"
				action={formAction('addCalendar')}
				novalidate
				use:enhance={onAdd}
			>
				<GroupedList footer={c.addHint}>
					<GroupedRow>
						<input
							name="url"
							type="url"
							inputmode="url"
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							maxlength={CALENDAR_URL_MAX}
							placeholder={c.urlPlaceholder}
							aria-label={c.url}
							aria-invalid={addError ? 'true' : undefined}
							data-testid="calendar-url"
						/>
					</GroupedRow>
					<GroupedRow>
						<input
							name="name"
							maxlength={CALENDAR_NAME_MAX}
							autocomplete="off"
							placeholder={c.namePlaceholder}
							aria-label={c.name}
						/>
					</GroupedRow>
				</GroupedList>
				<GroupedList label={c.colour}>
					<div class="swatch-row">
						<ColorSwatches name="color" bind:value={addColor} label={c.colour} />
					</div>
				</GroupedList>
				{#if addError}<p class="error" role="alert">{addError}</p>{/if}
				<div class="add-actions dialog-actions">
					<Button variant="primary" type="submit" disabled={adding}>
						{adding ? c.adding : c.add}
					</Button>
				</div>
			</form>
		</Dialog>
	{/key}
{/if}

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		width: 100%;
		min-height: var(--grouped-row-h);
		padding: var(--space-2) var(--space-3) var(--space-2) var(--grouped-inset);
		border: 0;
		background: transparent;
		color: var(--text);
		font-size: var(--fs-md);
		text-align: left;
		-webkit-tap-highlight-color: transparent;
		transition: background var(--dur) var(--ease);
	}
	@media (hover: hover) {
		.row:hover:not(:disabled) {
			background: var(--surface-hover);
		}
	}
	.row:active:not(:disabled) {
		background: var(--surface-2);
	}
	.row:disabled {
		color: var(--text-muted);
	}
	.text {
		flex: 1;
		min-width: 0;
		display: grid;
	}
	.name,
	.sub {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.sub {
		color: var(--text-muted);
		font-size: var(--fs-xs);
	}
	.warn {
		color: var(--danger);
	}
	.row :global(.chev) {
		flex: none;
		color: var(--text-faint);
	}
	.add,
	.action {
		color: var(--accent-text);
		font-weight: var(--fw-medium);
	}
	.plus {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--row-check);
		height: var(--row-check);
		margin-inline: calc((var(--row-icon) - var(--row-check)) / 2);
		border-radius: 50%;
		background: var(--accent);
		color: var(--accent-ink);
	}
	.danger {
		color: var(--danger);
	}
	.switch-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--grouped-row-h);
		padding: var(--space-2) var(--grouped-inset);
	}
	.switch-label {
		flex: 1;
		min-width: 0;
		cursor: pointer;
	}
	.swatch-row {
		padding: var(--space-3) var(--grouped-inset);
	}
	.url {
		display: block;
		max-width: 100%;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		user-select: all;
	}
	.sheet {
		--grouped-bg: var(--grouped-bg-raised);
		--grouped-separator: var(--grouped-separator-raised);
		display: grid;
		gap: var(--space-5);
	}
	.sheet form {
		display: grid;
		gap: var(--space-5);
	}
	.error {
		padding: 0 var(--grouped-inset);
		color: var(--danger);
		font-size: var(--fs-xs);
	}
	.add-actions {
		display: flex;
		justify-content: flex-end;
	}
	.confirm-text {
		color: var(--text-2);
	}
	.confirm-actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-top: var(--space-6);
	}
</style>
