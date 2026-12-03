import { page } from '$app/state';
import { actionWithQuery } from '#lib/action-url.ts';

/**
 * Form `action` for the named action on the page that rendered the form, keeping its
 * query string (`/plan?week=…&q=…&/add`) — see {@link actionWithQuery}. Call it in markup
 * (it reads `page.url`, so it stays reactive). Every page form uses it, never a bare
 * `?/name`.
 */
export function formAction(name: string): string {
	return actionWithQuery(page.url.pathname, page.url.search, name);
}
