/**
 * Where the site is served, for the tags that want absolute URLs (canonical, hreflang, Open
 * Graph, JSON-LD, llms.txt). The build doesn't know the host, so `SITE_URL` names it
 * (`SITE_URL=https://libe.example.com bun run build`); without it these URLs stay relative,
 * which browsers and most crawlers accept and link previews may not. The image
 * (`site/Dockerfile`) builds with the placeholder `https://site-url.libe.invalid` and
 * `site/docker-entrypoint.sh` swaps it for the container's own `SITE_URL` at start.
 */

/** `https://libe.example.com` (no trailing slash), or '' when the build wasn't told. */
export function siteOrigin(env: string | undefined = process.env.SITE_URL): string {
	if (!env?.trim()) return '';
	const url = new URL(env.trim());
	if (url.protocol !== 'https:' && url.protocol !== 'http:')
		throw new Error(`SITE_URL must be an http(s) URL, got ${env}`);
	return url.origin;
}

const ORIGIN = siteOrigin();

/** `/de/download/` as `https://libe.example.com/de/download/` (or as it is, without an origin). */
export const absolute = (path: string): string => `${ORIGIN}${path}`;
