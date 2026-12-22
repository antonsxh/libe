/**
 * The link preview images (`public/og.jpg`, `public/og-de.jpg`, 1200 × 630): the hero's title
 * over the landscape, drawn as a page and shot with Playwright. Rerun it after changing the hero
 * title or `src/assets/landscape-day.webp`:
 *
 *   bun site/scripts/og.ts            # from the repository root (Playwright is a root dependency)
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { en } from '../src/i18n/en.ts';
import { de } from '../src/i18n/de.ts';

const site = new URL('..', import.meta.url).pathname;
const dataUri = (file: string, type: string) =>
	`data:${type};base64,${readFileSync(file).toString('base64')}`;
const font = dataUri(
	`${site}node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2`,
	'font/woff2'
);
const scene = dataUri(`${site}src/assets/landscape-day.webp`, 'image/webp');
// The mark from src/components/Logo.astro.
const logo = `<svg width="52" height="52" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#000"/><g transform="translate(16 16) translate(-16.4 -16)"><path d="M11 7v14.5a3.5 3.5 0 0 0 3.5 3.5H22" fill="none" stroke="#0071e3" stroke-width="3.2" stroke-linecap="round"/><circle cx="21.5" cy="10.5" r="2.6" fill="#f5f5f7"/></g></svg>`;

const page = (title: string) => `<!doctype html>
<meta charset="utf-8">
<style>
	@font-face { font-family: Geist; src: url(${font}) format('woff2'); font-weight: 100 900; }
	* { margin: 0; box-sizing: border-box; }
	body { width: 1200px; height: 630px; overflow: hidden; position: relative;
		background: url(${scene}) 50% 100% / cover; color: #fff; font-family: Geist, sans-serif; }
	.brand { position: absolute; left: 60px; top: 44px; display: flex; align-items: center; gap: 14px;
		font-size: 34px; font-weight: 680; letter-spacing: -0.02em; }
	h1 { position: absolute; left: 60px; top: 122px; width: 640px; text-wrap: balance;
		font-size: 76px; font-weight: 720; letter-spacing: -0.045em; line-height: 0.97; }
</style>
<div class="brand">${logo}libe</div>
<h1>${title}</h1>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [file, t] of [
	['og.jpg', en],
	['og-de.jpg', de]
] as const) {
	await tab.setContent(page(t.hero.title));
	await tab.evaluate(() => document.fonts.ready);
	await tab.screenshot({ path: `${site}public/${file}`, type: 'jpeg', quality: 86 });
	console.log(`site/public/${file}`);
}
await browser.close();
