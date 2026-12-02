<script lang="ts">
	import { enhance } from '$app/forms';
	import { Webhook } from '@lucide/svelte';
	import GroupedList from '#lib/components/GroupedList.svelte';
	import Switch from '#lib/components/Switch.svelte';
	import NoJsSave from './NoJsSave.svelte';
	import SettingsTile from './SettingsTile.svelte';
	import WebhookList, { type Hook, type HookResult } from './WebhookList.svelte';
	import { createAutosave } from '#lib/autosave.svelte.ts';
	import { formAction } from '#lib/form-action.ts';
	import type { LabFeature } from '#lib/labs.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	/**
	 * Settings → Labs (#48): one switch per experimental feature (the `labs` action, autosave),
	 * then what a feature that is on brings along — the accountability webhooks' list.
	 */
	type Props = {
		labs: LabFeature[];
		webhooks: Hook[];
		now: Date;
		/** The last webhook action's answer (an error, a test result). */
		hookResult: HookResult | null;
		/** Phones: the group header in the one list. */
		header?: string;
	};
	let { labs, webhooks, now, hookResult, header }: Props = $props();
	const t = useI18n();
	const l = $derived(t.settings.labs);
	const id = $props.id();
	let webhooksOn = $derived(labs.includes('webhooks'));
	const save = createAutosave();
</script>

<form method="POST" action={formAction('labs')} use:enhance={save.enhance} {@attach save.form}>
	<GroupedList {header} label={header ? undefined : t.settings.sections.labs} footer={l.desc}>
		<div class="switch-row">
			<SettingsTile color="var(--tile-labs)"><Webhook size={16} strokeWidth={2} /></SettingsTile>
			<label class="text" for="{id}-webhooks">
				<span id="{id}-webhooks-name">{l.webhooks}</span>
				<span class="sub" id="{id}-webhooks-desc">{l.webhooksDesc}</span>
			</label>
			<Switch
				id="{id}-webhooks"
				name="webhooks"
				bind:checked={webhooksOn}
				labelledby="{id}-webhooks-name"
				describedby="{id}-webhooks-desc"
				testid="lab-webhooks"
			/>
		</div>
	</GroupedList>
	<NoJsSave />
</form>

{#if labs.includes('webhooks')}
	<WebhookList {webhooks} {now} {hookResult} />
{/if}

<style>
	form {
		display: grid;
	}
	.switch-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--grouped-row-h);
		padding: var(--space-2) var(--grouped-inset);
	}
	.text {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 2px;
		cursor: pointer;
	}
	.sub {
		color: var(--text-muted);
		font-size: var(--fs-xs);
	}
</style>
