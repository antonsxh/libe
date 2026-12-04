/**
 * `<path>?<params>&/name` for a form action, keeping the page's own query params.
 *
 * Kit 3 lands a submission — enhanced or native — on the action URL minus its `/name`
 * param. A bare `?/add` resolves to the path *without* the page's params, so every
 * mutation would drop `?week=`, `?q=`, `?hideDone=`… and navigate away from the view.
 * Any previous action param (`/x`) in `search` is dropped.
 *
 * The path is absolute on purpose: a pathless `?…&/name` is resolved against the
 * *document* URL when the form submits. On a history Back the browser changes that URL
 * at once while Kit still shows the old page until the new one has loaded, so a tap in
 * that window posted the old page's form to the new route (no such action → 405 → error
 * page). `pathname` must be the route that rendered the form (`page.url.pathname`, which
 * Kit swaps together with the component tree).
 */
export function actionWithQuery(pathname: string, search: string, name: string): string {
	const params = new URLSearchParams(search);
	for (const key of [...params.keys()]) if (key.startsWith('/')) params.delete(key);
	const qs = params.toString();
	return qs ? `${pathname}?${qs}&/${name}` : `${pathname}?/${name}`;
}
