/**
 * Which files a server-rendered page asks the browser to fetch early (`resolve`'s `preload`
 * in `hooks.server.ts`): SvelteKit's default (the page's JS and CSS) plus the one font file
 * every page paints its first text with — Geist's Latin subset. Without it the font is only
 * requested once the first layout needs it, and WebKit (the desktop app, Safari) holds the
 * first paint until it arrives. The other subsets (latin-ext, cyrillic, …) load on demand.
 */
export type PreloadInput =
	| { type: 'css' | 'js' | 'asset'; path: string }
	| { type: 'font'; path: string; filename?: string };

const FIRST_FONT = /\/geist-latin-wght-normal\.[\w-]+\.woff2$/;

export function preloadAsset(input: PreloadInput): boolean {
	if (input.type === 'js' || input.type === 'css') return true;
	return input.type === 'font' && FIRST_FONT.test(input.path);
}
