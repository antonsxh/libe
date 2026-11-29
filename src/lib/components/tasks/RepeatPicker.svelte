<script lang="ts">
	import { Repeat } from '@lucide/svelte';
	import Menu from '#lib/components/Menu.svelte';
	import { REPEAT_PRESETS, type RepeatPreset } from '#lib/recurrence.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	/**
	 * The add row's repeat choice (`#lib/recurrence.ts` presets): a ↻ button — with the choice
	 * next to it once the task repeats — opening a menu like `QuestPicker`. The value is posted by
	 * the form's hidden `repeat` field.
	 */
	type Props = { value?: RepeatPreset };
	let { value = $bindable('none') }: Props = $props();

	const t = useI18n();
	const label = $derived(t.tasks.repeat[value]);
</script>

<Menu label={t.tasks.repeat.picker(label)}>
	{#snippet trigger()}
		<span class="picker" class:on={value !== 'none'} title={t.tasks.repeat.label}>
			<Repeat size={14} />
			{#if value !== 'none'}<span class="choice">{label}</span>{/if}
		</span>
	{/snippet}
	{#snippet children(close)}
		{#each REPEAT_PRESETS as preset (preset)}
			{#if preset === 'daily'}<span class="sep" aria-hidden="true"></span>{/if}
			<button
				type="button"
				class="item"
				role="menuitemradio"
				aria-checked={preset === value}
				onclick={() => {
					value = preset;
					close();
				}}
			>
				<span class="name">{t.tasks.repeat[preset]}</span>
				{#if preset === value}<span class="tick" aria-hidden="true">✓</span>{/if}
			</button>
		{/each}
	{/snippet}
</Menu>

<style>
	.picker {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		height: 28px;
		padding: 0 var(--space-1);
		border-radius: var(--radius-sm);
		color: var(--text-faint);
		font-size: var(--fs-sm);
		white-space: nowrap;
	}
	.picker:hover {
		background: var(--surface-hover);
	}
	.picker.on {
		color: var(--accent-text);
	}
	.picker :global(svg) {
		flex: none;
	}
	.choice {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sep {
		display: block;
		height: 1px;
		margin: var(--space-1) var(--space-2);
		background: var(--border);
	}
	.item {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		padding: var(--space-2) var(--space-3);
		border: none;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		font-size: var(--fs-sm);
		text-align: left;
	}
	.item:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
	.name {
		flex: 1;
		white-space: nowrap;
	}
	.tick {
		color: var(--accent-text);
	}
</style>
