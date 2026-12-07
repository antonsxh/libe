/**
 * The link preview images (`public/og.jpg`, `public/og-de.jpg`, 1200 × 630): the hero's title
 * over the Home screenshot, drawn as a page and shot with Playwright. Rerun it after changing
 * the hero title or `docs/media/home-dark.png`:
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
const shot = dataUri(`${site}../docs/media/home-dark.png`, 'image/png');
// The mark from src/components/Logo.astro.
const logo = `<svg width="52" height="52" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#000"/><g transform="translate(16 16) translate(-16.4 -16)"><path d="M11 7v14.5a3.5 3.5 0 0 0 3.5 3.5H22" fill="none" stroke="#0071e3" stroke-width="3.2" stroke-linecap="round"/><circle cx="21.5" cy="10.5" r="2.6" fill="#f5f5f7"/></g></svg>`;

const page = (title: string) => `<!doctype html>
<meta charset="utf-8">
<style>
	@font-face { font-family: Geist; src: url(${font}) format('woff2'); font-weight: 100 900; }
	* { margin: 0; box-sizing: border-box; }
	body {
		width: 1200px; height: 630px; overflow: hidden; position: relative;
		background: #000; color: #f5f5f7; font-family: Geist, sans-serif;
		-webkit-font-smoothing: antialiased;
	}
	body::before {
		content: ''; position: absolute; inset: -200px 0 auto; height: 700px;
		background: radial-gradient(50% 45% at 50% 30%, rgb(0 113 227 / 0.24), transparent 70%);
	}
	.brand { position: absolute; left: 72px; top: 60px; display: flex; align-items: center; gap: 16px;
		font-size: 34px; font-weight: 600; letter-spacing: -0.02em; }
	.brand svg { border-radius: 12px; box-shadow: 0 0 0 1px rgb(255 255 255 / 0.13); }
	h1 { position: absolute; left: 72px; top: 146px; width: 980px;
		font-size: 64px; font-weight: 580; letter-spacing: -0.045em; line-height: 1.02;
		background: linear-gradient(180deg, #fff 30%, #b9bcc4); -webkit-background-clip: text; color: transparent; }
	.window { position: absolute; left: 72px; right: 72px; top: 330px; height: 420px; overflow: hidden;
		border: 1px solid rgb(255 255 255 / 0.13); border-radius: 18px; background: #0c0c0e; }
	.window img { width: 100%; display: block; }
	.window::after { content: ''; position: absolute; inset: 40% 0 0;
		background: linear-gradient(to bottom, transparent, #000 85%); }
</style>
<div class="brand">${logo}libe</div>
<h1>${title}</h1>
<div class="window"><img src="${shot}" alt=""></div>`;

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
