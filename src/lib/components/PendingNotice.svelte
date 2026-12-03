<script lang="ts">
	import { usePending } from '#lib/pending.svelte.ts';
	import { rise } from '#lib/motion.ts';

	/**
	 * The quiet notice after the server refused an optimistic change (the rows already show the
	 * server's state again): one line at the bottom, above the phone tab bar and mini-player,
	 * gone after a few seconds (`PendingStore.say`). Rendered once by the root layout.
	 */
	const pending = usePending();
</script>

<div class="notices" aria-live="assertive">
	{#if pending.notice}
		<p class="notice" role="alert" data-testid="pending-notice" transition:rise>
			{pending.notice}
		</p>
	{/if}
</div>

<style>
	.notices {
		position: fixed;
		left: 0;
		right: 0;
		bottom: calc(var(--safe-bottom) + var(--space-6));
		display: flex;
		justify-content: center;
		padding-inline: var(--space-4);
		pointer-events: none;
		z-index: 30; /* over the tab bar (20), under menus (40) and dialogs (top layer) */
	}
	.notice {
		margin: 0;
		max-width: 28rem;
		padding: var(--space-2) var(--space-4);
		border-radius: var(--radius-pill);
		background: var(--surface-2);
		color: var(--text);
		font-size: var(--fs-sm);
		box-shadow: var(--shadow-float);
		pointer-events: auto;
	}
	@media (max-width: 720px) {
		.notices {
			bottom: calc(var(--tabbar-lift) + var(--tabbar-h) + var(--player-h) + var(--space-4));
		}
	}
</style>
