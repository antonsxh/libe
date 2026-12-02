<script lang="ts">
	import { page } from '$app/state';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { i18n, isLocale } from '#lib/i18n/index.ts';

	/**
	 * Root error page. It may render when the root layout itself failed, so it uses no layout
	 * context: the language comes from the page data when there is any, else English.
	 */
	const t = $derived(i18n(isLocale(page.data.locale) ? page.data.locale : 'en').errorPage);
	const notFound = $derived(page.status === 404);
	const errorId = $derived(page.error?.errorId);
</script>

<svelte:head><title>{notFound ? t.notFoundTitle : t.title} · libe</title></svelte:head>

<AuthShell
	title={notFound ? t.notFoundTitle : t.title}
	subtitle={notFound ? t.notFoundSubtitle : t.subtitle}
>
	{#if errorId}<p class="id muted tabular" data-testid="error-id">{t.errorId(errorId)}</p>{/if}
	<p class="home"><a href="/">{t.home}</a></p>
</AuthShell>

<style>
	.id {
		margin-top: var(--space-4);
		font-size: var(--fs-sm);
		user-select: all;
	}
	.home {
		margin-top: var(--space-6);
	}
	.home a {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 48px;
		border-radius: var(--radius-md);
		background: var(--accent);
		color: var(--accent-ink);
		font-weight: var(--fw-medium);
	}
	.home a:hover {
		background: var(--accent-hover);
	}
</style>
