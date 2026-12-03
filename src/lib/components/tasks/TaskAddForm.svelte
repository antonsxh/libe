<script lang="ts">
	import { Plus } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { formAction } from '#lib/form-action.ts';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/Button.svelte';
	import QuestPicker, {
		OTHER_VALUE,
		type QuestOption
	} from '#lib/components/tasks/QuestPicker.svelte';
	import RepeatPicker from '#lib/components/tasks/RepeatPicker.svelte';
	import type { TaskFormResult } from '#lib/task-form.ts';
	import { parseRepeatPreset, type RepeatPreset } from '#lib/recurrence.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';
	import { addMutation } from '#lib/optimistic.ts';
	import { usePending } from '#lib/pending.svelte.ts';

	let {
		action,
		placeholder,
		otherOption = false,
		day,
		compact = false,
		showDuration = false,
		repeat = false,
		row = false,
		quests,
		listDay,
		form
	}: {
		/** Form action name (e.g. `addQuest`, `add`). */
		action: string;
		placeholder: string;
		/** Adds an "Other" choice and allows submitting without a quest. */
		otherOption?: boolean;
		/** Hidden `day` field value — plan columns pass their day, echo matching uses it. */
		day?: string;
		/** Narrow board columns: one row with a dot-only quest picker and an icon-only Add. */
		compact?: boolean;
		showDuration?: boolean;
		/** Day lists (not backlogs): a repeat choice (`RepeatPicker`, posts `repeat`). */
		repeat?: boolean;
		/**
		 * The last row of an inset grouped list (Home's "Today"): "+ placeholder" only (a click
		 * anywhere on it, the "+" included, focuses the title). While the row is in use (focused,
		 * the picker's menu open, or holding a title) the quest picker — a circle in the quest's
		 * colour — replaces the "+", and repeat, duration and Add unfold under the title — on
		 * every width.
		 */
		row?: boolean;
		/** Omitted for backlog / "other" forms — then no picker is rendered. */
		quests?: QuestOption[];
		/**
		 * The list the task lands in, for the optimistic row (`#lib/pending.svelte.ts`): a day,
		 * `null` = the backlog. Omitted = not optimistic (the form waits for the server).
		 */
		listDay?: string | null;
		/** Page form data — used to re-show values after a no-JS validation failure. */
		form?: TaskFormResult | null;
	} = $props();

	const t = useI18n();
	const titleId = $props.id();
	let el: HTMLFormElement | undefined = $state();
	let topButton: HTMLButtonElement | undefined = $state();

	/**
	 * Enter (implicit submit, the visible Add) appends at the bottom; Shift+Enter adds at the
	 * top — a keyboard shortcut only, no extra control (↑/↓ reorder afterwards).
	 */
	function onTitleKeydown(e: KeyboardEvent) {
		if (e.key !== 'Enter' || !e.shiftKey || e.isComposing || !el || !topButton) return;
		e.preventDefault();
		el.requestSubmit(topButton);
	}

	/** A failed submit of *this* form (same action and, on the plan board, same day). */
	const echo = $derived(
		form?.intent === action && form.errors && (form.day ?? '') === (day ?? '') ? form : undefined
	);

	// Restore the picked quest after a no-JS validation failure (fresh page render).
	let questId = $state(untrack(() => echo?.questId ?? ''));
	let repeatChoice = $state<RepeatPreset>(untrack(() => parseRepeatPreset(echo?.repeat) ?? 'none'));

	// Keep the picker selection valid (e.g. when the quest filter removes the current one).
	$effect(() => {
		if (!quests) return;
		if (questId === OTHER_VALUE && !otherOption) questId = quests[0]?.id ?? '';
		else if (!quests.some((q) => q.id === questId) && questId !== (otherOption ? OTHER_VALUE : ''))
			questId = quests[0]?.id ?? '';
	});

	/**
	 * Optimistic where the page shows the overlay (`listDay` given): the row appears and the
	 * field empties on Enter/Add — focus stays, so the next task can be typed at once, even
	 * while the request runs (a success never resets the form then). Input the server would
	 * refuse isn't optimistic: the form waits and shows the server's error as before; a refusal
	 * of an optimistic add puts the title back. Elsewhere the default reset after a success
	 * applies. Focus is kept without scrolling (a scrolled plan board must not jump).
	 */
	const pending = usePending();
	let optimistic = false;
	const titleField = () => el?.querySelector<HTMLInputElement>('input[name=title]');
	function cleared() {
		hasTitle = false;
		repeatChoice = 'none';
		titleField()?.focus({ preventScroll: true });
	}
	const onSubmit = pending.enhance(
		(formData) => {
			const add = listDay === undefined ? null : addMutation(formData, listDay, quests ?? []);
			optimistic = add !== null;
			return add ? [add] : null;
		},
		{
			reset: false,
			ontap: () => {
				if (!optimistic || !el) return;
				const field = titleField();
				if (field) field.value = '';
				const minutes = el.querySelector<HTMLInputElement>('input[name=duration]');
				if (minutes) minutes.value = '';
				cleared();
			},
			// The server's echo shows the error and puts the title back into the emptied field.
			onfailure: () => true,
			onsuccess: () => {
				if (optimistic) return;
				el?.reset();
				cleared();
			}
		}
	);

	/* `row`: unfolded while focus is inside the form or its picker menu (portalled to <body>). */
	let active = $state(false);
	let hasTitle = $state(untrack(() => Boolean(echo?.title)));
	const unfolded = $derived(active || hasTitle || echo !== undefined);
	/*
	 * Folding moves what is below (and re-centres a dialog): a click that took the focus away
	 * would land on a moved target between mousedown and mouseup. So while a pointer is down,
	 * fold only after it is released (and its click has run).
	 */
	let pointerDown = false;
	/*
	 * Safari (iOS above all) doesn't focus a tapped button: tapping the quest circle (or the
	 * repeat picker, Add) moves the focus to nowhere — a focusout without a `relatedTarget`, and
	 * on iOS only after the finger has lifted. Folding then would hide the very control that was
	 * tapped (the picker's menu opened detached, or its tap was dropped). So the target of the
	 * last pointer press decides too: a press inside the form or its menu keeps it in use.
	 */
	let lastPress: Element | null = null;
	const pressedInside = () =>
		lastPress !== null &&
		lastPress.isConnected &&
		(el?.contains(lastPress) || lastPress.closest('[role=menu]') !== null);
	$effect(() => {
		if (!row || !active) return;
		const down = (e: PointerEvent) => {
			pointerDown = true;
			lastPress = e.target instanceof Element ? e.target : null;
		};
		const up = () => setTimeout(() => (pointerDown = false));
		window.addEventListener('pointerdown', down, true);
		window.addEventListener('pointerup', up, true);
		window.addEventListener('pointercancel', up, true);
		return () => {
			window.removeEventListener('pointerdown', down, true);
			window.removeEventListener('pointerup', up, true);
			window.removeEventListener('pointercancel', up, true);
			pointerDown = false;
			lastPress = null;
		};
	});
	function onFocusOut(e: FocusEvent) {
		const next = e.relatedTarget instanceof Element ? e.relatedTarget : null;
		if (next && (el?.contains(next) || next.closest('[role=menu]'))) return;
		if (!next && pressedInside()) return;
		if (!pointerDown) {
			active = false;
			return;
		}
		const fold = () => setTimeout(() => (active = el?.contains(document.activeElement) ?? false));
		window.addEventListener('pointerup', fold, { once: true, capture: true });
		window.addEventListener('pointercancel', fold, { once: true, capture: true });
	}

	/** `row`: a click on the row's own padding (not on a control) focuses the title too. */
	function onRowClick(e: MouseEvent) {
		if (e.target === el || (e.target instanceof Element && e.target.matches('.extras'))) {
			el?.querySelector<HTMLInputElement>('input[name=title]')?.focus();
		}
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions
	(a pointer shortcut to the title field, which is in the tab order itself) -->
<form
	class="add"
	class:compact
	class:row
	class:unfolded={row && unfolded}
	data-intent={action}
	method="POST"
	action={formAction(action)}
	use:enhance={onSubmit}
	bind:this={el}
	onfocusin={row ? () => (active = true) : undefined}
	onfocusout={row ? onFocusOut : undefined}
	onclick={row ? onRowClick : undefined}
>
	{#if row}
		<!--
			The leading circle: "+" (a label — a click anywhere on the row focuses the title) while
			folded; once unfolded the quest picker takes its place, a circle in the quest's colour.
		-->
		<span class="lead">
			<label class="plus" for={titleId} aria-hidden="true">
				<Plus size={14} strokeWidth={2.5} />
			</label>
			{#if quests}{@render questPicker(true)}{/if}
		</span>
		{@render titleInput()}
		<div class="extras">
			{@render repeatPicker()}
			{@render durationInput()}
			{@render addButton()}
		</div>
	{:else}
		{#if quests}{@render questPicker(false)}{/if}
		{@render repeatPicker()}
		{@render titleInput()}
		{@render durationInput()}
		{@render addButton()}
	{/if}
	{#if quests}
		<input
			type="hidden"
			name="questId"
			value={questId || quests[0]?.id || (otherOption ? OTHER_VALUE : '')}
		/>
	{/if}
	{#if repeat}
		<input type="hidden" name="repeat" value={repeatChoice === 'none' ? '' : repeatChoice} />
	{/if}
	{#if day !== undefined}<input type="hidden" name="day" value={day} />{/if}
	<!-- After the Add button: the form's default (Enter) button must stay "bottom". -->
	<button
		bind:this={topButton}
		type="submit"
		name="pos"
		value="top"
		hidden
		tabindex="-1"
		aria-hidden="true"
	></button>
</form>

{#snippet questPicker(circle: boolean)}
	{#if quests}
		<span class="pick">
			<QuestPicker {quests} {otherOption} {compact} {circle} bind:value={questId} />
		</span>
	{/if}
{/snippet}

{#snippet repeatPicker()}
	{#if repeat}<span class="rep"><RepeatPicker bind:value={repeatChoice} /></span>{/if}
{/snippet}

{#snippet titleInput()}
	<input
		class="title"
		id={titleId}
		name="title"
		type="text"
		maxlength="200"
		{placeholder}
		autocomplete="off"
		value={echo?.title ?? ''}
		aria-label={row ? placeholder : undefined}
		onkeydown={onTitleKeydown}
		oninput={(e) => (hasTitle = e.currentTarget.value !== '')}
	/>
{/snippet}

{#snippet durationInput()}
	{#if showDuration}
		<input
			class="duration"
			name="duration"
			type="number"
			min="1"
			max="1440"
			step="1"
			placeholder={t.common.durationPlaceholder}
			aria-label={t.common.durationOptional}
			value={echo?.duration ?? ''}
		/>
	{/if}
{/snippet}

{#snippet addButton()}
	<Button size="sm" type="submit" icon={compact} aria-label={compact ? t.common.add : undefined}>
		<Plus size={16} />
		{#if !compact}{t.common.add}{/if}
	</Button>
{/snippet}

{#if echo?.errors?.title}<p class="error">{echo.errors.title}</p>{/if}
{#if echo?.errors?.duration}<p class="error">{echo.errors.duration}</p>{/if}

<style>
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
		border: 1px dashed var(--border-dashed);
		border-radius: var(--radius-md);
		margin-bottom: var(--space-3);
	}
	.add.compact {
		flex-wrap: nowrap;
		gap: var(--space-1);
		padding: var(--space-1) var(--space-1) var(--space-1) var(--space-2);
	}
	.add.compact .title {
		flex-basis: 0;
		padding-left: var(--space-1);
		font-size: var(--fs-sm);
	}
	.add:focus-within {
		border-color: var(--border-strong);
	}
	.pick,
	.rep {
		display: contents;
	}
	.add .title {
		flex: 1 1 140px;
		min-width: 0;
		background: transparent;
		border: none;
		padding: var(--space-2) 0;
		color: var(--text);
		font-size: var(--fs-md);
	}
	.add .duration {
		flex: none;
		width: 64px;
		padding: var(--space-2);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text-2);
		font-size: var(--fs-sm);
		text-align: right;
	}

	/*
	 * Phones: progressive disclosure — the idle form is just the picker and the input; the
	 * duration and Add appear once the form is in use (focused or holding a title).
	 */
	@media (max-width: 720px) {
		.add:not(.compact, .row, :focus-within, :has(.title:not(:placeholder-shown))) > .duration,
		.add:not(.compact, .row, :focus-within, :has(.title:not(:placeholder-shown))) > :global(.btn) {
			display: none;
		}
		.add:not(.compact, .row) > .duration,
		.add:not(.compact, .row) > :global(.btn) {
			animation: fade-in var(--dur) var(--ease-out);
		}
	}

	.error {
		color: var(--danger);
		font-size: var(--fs-xs);
		margin-bottom: var(--space-3);
	}

	/*
	 * `row`: a grouped-list row — the leading circle and the title on line 1 (like a task row);
	 * repeat, duration and Add on line 2 under the title while unfolded (Add at the right).
	 * Without JS, focus unfolds it (CSS).
	 */
	.add.row {
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
		min-height: var(--grouped-row-h);
		margin: 0;
		padding: var(--space-2) var(--grouped-inset);
		border: 0;
		border-radius: 0;
		cursor: text;
	}
	/* The focused field marks its row (like `GroupedRow`): a ring just inside the row. */
	.add.row:has(:focus-visible) {
		outline: 2px solid var(--focus-ring);
		outline-offset: -4px;
		border-radius: var(--radius-md);
	}
	.add.row .title:focus-visible {
		box-shadow: none;
		outline: none;
	}
	.lead {
		flex: none;
		display: grid;
		width: var(--row-check);
		height: var(--row-check);
	}
	.lead > * {
		grid-area: 1 / 1;
	}
	.plus {
		display: grid;
		place-items: center;
		width: var(--row-check);
		height: var(--row-check);
		border-radius: 50%;
		background: var(--accent);
		color: var(--accent-ink);
		cursor: pointer;
	}
	.lead > .pick {
		display: grid;
		place-items: center;
	}
	.lead > .pick :global(.trigger-custom) {
		border-radius: 50%;
	}
	.add.row .title {
		flex: 1 1 0;
		padding: var(--space-1) 0;
	}
	.add.row .title::placeholder {
		color: var(--accent-text);
		opacity: 1;
	}
	.add.row .title:focus::placeholder {
		color: var(--text-faint);
	}
	.extras {
		flex: 1 0 100%;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-2);
		/* Aligned with the title. */
		padding-left: calc(var(--row-check) + var(--space-3));
		cursor: default;
	}
	.extras > .rep {
		display: flex;
		margin-right: auto; /* repeat on the left, the rest to the right */
		margin-left: calc(-1 * var(--space-1)); /* its icon lines up with the title text */
	}
	.add.row .duration {
		width: 56px;
		background: var(--surface-2);
		border-color: transparent;
	}

	/* Folded: "+ placeholder" only. Unfolded: the quest circle replaces the "+". */
	.add.row:not(.unfolded, :focus-within) > .extras,
	.add.row:not(.unfolded, :focus-within) > .lead > .pick,
	.add.row:is(.unfolded, :focus-within) > .lead:has(> .pick) > .plus {
		display: none;
	}
	.add.row.unfolded > .extras,
	.add.row.unfolded > .lead > .pick {
		animation: fade-in var(--dur) var(--ease-out);
	}
	.add.row + .error,
	.add.row ~ .error {
		margin: 0;
		padding: 0 var(--grouped-inset) var(--space-2)
			calc(var(--grouped-inset) + var(--row-check) + var(--space-3));
	}
</style>
