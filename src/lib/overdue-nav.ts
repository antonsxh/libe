/**
 * "Show all" on an overdue list that holds only the first `OVERDUE_LOAD` tasks: the same page
 * with `?overdue=all` (its data then has every overdue task), in place — no scroll, no new
 * history entry.
 */
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { OVERDUE_ALL_PARAM } from '#lib/overdue.ts';

export function loadAllOverdue(): Promise<void> {
	const url = new URL(page.url.href);
	url.searchParams.set(OVERDUE_ALL_PARAM, 'all');
	return goto(url.pathname + url.search, { replace: true, reset: false });
}
