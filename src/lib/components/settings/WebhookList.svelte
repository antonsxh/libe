<script module lang="ts">
	import type { DeliveryEvent, WebhookEvent } from '#lib/webhooks.ts';
	import type { ErrorCode } from '#lib/i18n/index.ts';

	export type Delivery = {
		id: string;
		event: DeliveryEvent;
		status: 'pending' | 'delivered' | 'failed';
		lastStatus: number | null;
		error: ErrorCode | null;
		createdAt: Date;
		deliveredAt: Date | null;
	};
	export type Hook = {
		id: string;
		name: string;
		url: string;
		secret: string;
		events: WebhookEvent[];
		enabled: boolean;
		deliveries: Delivery[];
	};
	/** The last webhook action's answer for one webhook (the action's `form`). */
	export type HookResult = {
		id: string | null;
		intent: string;
		error: string | null;
		status: number | null;
	};
</script>

<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { ChevronRight, Copy, KeyRound, Plus, Send, Trash2, Webhook } from '@lucide/svelte';
	import Button from '#lib/components/Button.svelte';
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
		HEADER_DELIVERY,
		HEADER_SIGNATURE,
		SIGNATURE_PREFIX,
		WEBHOOK_EVENTS,
		WEBHOOK_NAME_MAX,
		WEBHOOK_URL_MAX,
		maskWebhookUrl
	} from '#lib/webhooks.ts';
	import { useI18n } from '#lib/i18n/context.svelte.ts';

	/**
	 * Settings → Labs → Webhooks (#48): one row per webhook (its host, the last delivery below
	 * the name); a row opens its sheet — name, URL, the switch and the reviews it gets save
	 * themselves (`updateWebhook`), the signing secret with the values a receiver such as T3 Code
	 * needs, "Send test", the latest deliveries and "Remove webhook…" (asks first). "Add webhook"
	 * opens a dialog that checks the URL on the server before anything is stored.
	 */
	type Props = { webhooks: Hook[]; now: Date; hookResult: HookResult | null };
	let { webhooks, now, hookResult }: Props = $props();
	const t = useI18n();
	const l = $derived(t.settings.labs);
	const id = $props.id();
	const eventOptions = $derived(WEBHOOK_EVENTS.map((e) => ({ value: e, label: l.eventNames[e] })));

	const status = (h: Hook) => {
		if (!h.enabled) return l.paused;
		const last = h.deliveries[0];
		if (!last) return l.never;
		if (last.status === 'delivered' && last.deliveredAt)
			return l.sentAgo(formatAgo(last.deliveredAt, now, t));
		return last.error ? l.lastFailed : l.never;
	};
	const failedRow = (h: Hook) => h.enabled && !!h.deliveries[0]?.error;
	const deliveryText = (d: Delivery) => {
		const http = d.lastStatus ? ` · ${l.httpStatus(d.lastStatus)}` : '';
		return `${l.status[d.status]}${http}`;
	};

	/* ── A webhook's sheet ── */
	let selectedId = $state<string | null>(null);
	let sheetOpen = $state(false);
	const selected = $derived(webhooks.find((h) => h.id === selectedId) ?? null);
	function open(hook: Hook) {
		selectedId = hook.id;
		sheetOpen = true;
	}
	let name = $derived(selected?.name ?? '');
	let url = $derived(selected?.url ?? '');
	let enabled = $derived(selected?.enabled ?? true);
	let events = $derived<string[]>(selected ? [...selected.events] : []);
	const save = createAutosave();

	const result = $derived(
		hookResult && selected && hookResult.id === selected.id ? hookResult : null
	);
	const updateError = $derived(result?.intent === 'updateWebhook' ? result.error : null);
	const testResult = $derived(result?.intent === 'testWebhook' ? result : null);

	let testing = $state(false);
	const onTest: SubmitFunction = () => {
		testing = true;
		return async ({ update }) => {
			await update({ reset: false });
			testing = false;
		};
	};
	const onRotate: SubmitFunction = () => {
		return async ({ update }) => {
			await update({ reset: false });
		};
	};

	let copied = $state(false);
	async function copySecret(secret: string) {
		try {
			await navigator.clipboard.writeText(secret);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			// No clipboard (insecure context): the secret stays selectable.
		}
	}

	/* ── Remove (asks first, once the sheet is gone) ── */
	let confirm = $state<{ id: string; name: string } | null>(null);
	let confirmOpen = $state(false);
	let pendingConfirm: { id: string; name: string } | null = null;
	function askRemove(hook: Hook) {
		pendingConfirm = { id: hook.id, name: hook.name };
		sheetOpen = false;
	}
	function sheetClosed() {
		selectedId = null;
		copied = false;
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
	let addEvents = $state<string[]>([...WEBHOOK_EVENTS]);
	function openAdd() {
		addKey++;
		addError = null;
		addEvents = [...WEBHOOK_EVENTS];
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
				const newId = (result.data as { id?: string } | undefined)?.id;
				const added = newId ? webhooks.find((h) => h.id === newId) : null;
				// The new webhook's sheet: its secret goes to the receiver next.
				if (added) open(added);
				return;
			}
			if (result.type === 'failure')
				addError = (result.data as { error?: string } | undefined)?.error ?? null;
			else await update();
		};
	};
</script>

<GroupedList header={l.hooksHeader} footer={l.hooksDesc}>
	{#each webhooks as hook (hook.id)}
		<button
			type="button"
			class="row press"
			aria-haspopup="dialog"
			data-testid="webhook-row"
			onclick={() => open(hook)}
		>
			<SettingsTile color={hook.enabled ? 'var(--tile-labs)' : 'var(--tile-neutral)'}>
				<Webhook size={16} strokeWidth={2} />
			</SettingsTile>
			<span class="text">
				<span class="name">{hook.name}</span>
				<span class="sub" class:warn={failedRow(hook)}>
					{maskWebhookUrl(hook.url)} · {status(hook)}
				</span>
			</span>
			<ChevronRight size={16} class="chev" aria-hidden="true" />
		</button>
	{/each}
	<button type="button" class="row add press" aria-haspopup="dialog" onclick={openAdd}>
		<span class="plus" aria-hidden="true"><Plus size={14} strokeWidth={3} /></span>
		<span class="text">{l.add}</span>
	</button>
</GroupedList>

{#if selected}
	<Dialog bind:open={sheetOpen} onclosed={sheetClosed} title={selected.name}>
		<div class="sheet" data-testid="webhook-sheet">
			<form
				method="POST"
				action={formAction('updateWebhook')}
				novalidate
				use:enhance={save.enhance}
				{@attach save.form}
			>
				<input type="hidden" name="id" value={selected.id} />
				<GroupedList>
					<GroupedRow label={l.name} for="{id}-name">
						<input
							id="{id}-name"
							name="name"
							value={name}
							oninput={(e) => (name = e.currentTarget.value)}
							maxlength={WEBHOOK_NAME_MAX}
							enterkeyhint="done"
							autocomplete="off"
						/>
					</GroupedRow>
					<GroupedRow label={l.url} for="{id}-url">
						<input
							id="{id}-url"
							name="url"
							type="url"
							inputmode="url"
							value={url}
							oninput={(e) => (url = e.currentTarget.value)}
							maxlength={WEBHOOK_URL_MAX}
							enterkeyhint="done"
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							aria-invalid={updateError ? 'true' : undefined}
							data-testid="webhook-url-edit"
						/>
					</GroupedRow>
					<div class="switch-row">
						<label class="switch-label" for="{id}-enabled">{l.enabled}</label>
						<Switch
							id="{id}-enabled"
							name="enabled"
							bind:checked={enabled}
							testid="webhook-enabled"
						/>
					</div>
				</GroupedList>
				<GroupedList
					header={l.events}
					name="event"
					multiple
					options={eventOptions}
					bind:values={events}
				/>
				<NoJsSave />
			</form>
			{#if updateError}<p class="error" role="alert">{updateError}</p>{/if}

			<GroupedList header={l.secret} footer={l.secretHint}>
				<div class="secret-row">
					<code class="secret" data-testid="webhook-secret">{selected.secret}</code>
					<button
						type="button"
						class="copy"
						aria-label={l.copy}
						title={l.copy}
						onclick={() => copySecret(selected.secret)}
					>
						<Copy size={16} aria-hidden="true" />
						<span class="copy-text" aria-live="polite">{copied ? l.copied : l.copy}</span>
					</button>
				</div>
				<form method="POST" action={formAction('rotateWebhookSecret')} use:enhance={onRotate}>
					<input type="hidden" name="id" value={selected.id} />
					<button type="submit" class="row action" title={l.newSecretHint}>
						<KeyRound size={16} aria-hidden="true" />
						{l.newSecret}
					</button>
				</form>
			</GroupedList>

			<GroupedList header={l.setup} footer={l.setupHint}>
				<GroupedRow label={l.setupSignature}><code>{HEADER_SIGNATURE}</code></GroupedRow>
				<GroupedRow label={l.setupPrefix}><code>{SIGNATURE_PREFIX}</code></GroupedRow>
				<GroupedRow label={l.setupEncoding}><code>hex</code></GroupedRow>
				<GroupedRow label={l.setupDedupe}>
					<code>{`{{headers.${HEADER_DELIVERY}}}`}</code>
				</GroupedRow>
			</GroupedList>

			{#if selected.deliveries.length > 0}
				<GroupedList header={l.deliveries}>
					{#each selected.deliveries as d (d.id)}
						<div class="delivery" data-testid="webhook-delivery">
							<span class="d-event">{l.eventNames[d.event]}</span>
							<span class="d-time">{formatAgo(d.deliveredAt ?? d.createdAt, now, t)}</span>
							<span class="d-status" class:warn={d.status !== 'delivered'}>{deliveryText(d)}</span>
						</div>
					{/each}
				</GroupedList>
			{/if}

			<GroupedList label={l.sendTest}>
				<form method="POST" action={formAction('testWebhook')} use:enhance={onTest}>
					<input type="hidden" name="id" value={selected.id} />
					<button type="submit" class="row action" disabled={testing} data-testid="webhook-test">
						<Send size={16} aria-hidden="true" />
						{testing ? l.sending : l.sendTest}
					</button>
				</form>
				<button type="button" class="row danger" onclick={() => askRemove(selected)}>
					<Trash2 size={16} aria-hidden="true" />
					{l.remove}
				</button>
			</GroupedList>
			{#if testResult && !testing}
				<p
					class={testResult.error ? 'error' : 'ok'}
					role={testResult.error ? 'alert' : 'status'}
					data-testid="webhook-test-result"
				>
					{testResult.error ?? l.testSent}
					{#if testResult.status}({l.httpStatus(testResult.status)}){/if}
				</p>
			{/if}
			<SaveStatus />
		</div>
	</Dialog>
{/if}

{#if confirm}
	<Dialog bind:open={confirmOpen} onclosed={() => (confirm = null)} title={l.removeTitle}>
		<p class="confirm-text"><strong>{confirm.name}</strong>{l.removeText}</p>
		<form
			method="POST"
			action={formAction('deleteWebhook')}
			use:enhance={onRemove}
			class="confirm-actions dialog-actions"
		>
			<input type="hidden" name="id" value={confirm.id} />
			<Button variant="secondary" onclick={() => (confirmOpen = false)}>{t.common.cancel}</Button>
			<Button variant="primary" type="submit">{l.removeConfirm}</Button>
		</form>
	</Dialog>
{/if}

{#if addOpen || addKey > 0}
	{#key addKey}
		<Dialog bind:open={addOpen} title={l.addTitle}>
			<form
				class="sheet add-form"
				method="POST"
				action={formAction('addWebhook')}
				novalidate
				use:enhance={onAdd}
			>
				<GroupedList footer={l.addHint}>
					<GroupedRow>
						<input
							name="url"
							type="url"
							inputmode="url"
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							maxlength={WEBHOOK_URL_MAX}
							placeholder={l.urlPlaceholder}
							aria-label={l.url}
							aria-invalid={addError ? 'true' : undefined}
							data-testid="webhook-url"
						/>
					</GroupedRow>
					<GroupedRow>
						<input
							name="name"
							maxlength={WEBHOOK_NAME_MAX}
							autocomplete="off"
							placeholder={l.namePlaceholder}
							aria-label={l.name}
						/>
					</GroupedRow>
				</GroupedList>
				<GroupedList
					header={l.events}
					name="event"
					multiple
					options={eventOptions}
					bind:values={addEvents}
				/>
				{#if addError}<p class="error" role="alert">{addError}</p>{/if}
				<div class="add-actions dialog-actions">
					<Button variant="primary" type="submit" disabled={adding}>
						{adding ? l.adding : l.add}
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
	code {
		font-family: var(--font-mono);
		font-size: var(--fs-sm);
		color: var(--text-2);
		user-select: all;
		overflow-wrap: anywhere;
	}
	.secret-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: var(--grouped-row-h);
		padding: var(--space-2) var(--space-3) var(--space-2) var(--grouped-inset);
	}
	.secret {
		flex: 1;
		min-width: 0;
		color: var(--text);
	}
	.copy {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		flex: none;
		padding: var(--space-1) var(--space-2);
		border: 0;
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--accent-text);
		font-size: var(--fs-sm);
	}
	@media (hover: hover) {
		.copy:hover {
			background: var(--surface-hover);
		}
	}
	.delivery {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0 var(--space-3);
		padding: var(--space-2) var(--grouped-inset);
		font-size: var(--fs-sm);
	}
	.d-time,
	.d-status {
		color: var(--text-muted);
		font-size: var(--fs-xs);
	}
	.d-time {
		text-align: right;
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
	.error,
	.ok {
		padding: 0 var(--grouped-inset);
		font-size: var(--fs-xs);
	}
	.error {
		color: var(--danger);
	}
	.ok {
		color: var(--text-muted);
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
