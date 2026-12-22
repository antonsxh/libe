/**
 * The link preview images (`public/og.jpg`, `public/og-de.jpg`, 1200 × 630): the hero's title
 * over the sample week, drawn as a page and shot with Playwright. Rerun it after changing the
 * hero title or `src/lib/week.ts`:
 *
 *   bun site/scripts/og.ts            # from the repository root (Playwright is a root dependency)
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { en } from '../src/i18n/en.ts';
import { de } from '../src/i18n/de.ts';
import { QUESTS, SCALE, SESSIONS, hoursBefore, type Quest } from '../src/lib/week.ts';

const site = new URL('..', import.meta.url).pathname;
const dataUri = (file: string, type: string) =>
	`data:${type};base64,${readFileSync(file).toString('base64')}`;
const font = dataUri(
	`${site}node_modules/@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2`,
	'font/woff2'
);
// The mark from src/components/Logo.astro.
const logo = `<svg width="52" height="52" viewBox="0 0 32 32"><g transform="translate(16 16) translate(-16.4 -16)"><path d="M11 7v14.5a3.5 3.5 0 0 0 3.5 3.5H22" fill="none" stroke="#0071e3" stroke-width="3.2" stroke-linecap="round"/><circle cx="21.5" cy="10.5" r="2.6" fill="#0b0b0c"/></g></svg>`;

/** The sample week by quest, wall to wall like in the hero (src/components/Week.astro). */
const COLORS: Record<Quest, string> = {
	red: '#ff4245',
	lime: '#b4e34a',
	orange: '#ff9230',
	green: '#30d158'
};
const blocks = SESSIONS.map((s, i) => {
	const row = QUESTS.findIndex((q) => q.id === s.quest);
	return `<i style="left:${(hoursBefore(i) / SCALE) * 1200}px;width:${(s.hours / SCALE) * 1200 - 3}px;top:${330 + row * 75}px;background:${COLORS[s.quest]}"></i>`;
}).join('');

const page = (title: string) => `<!doctype html>
<meta charset="utf-8">
<style>
	@font-face { font-family: Familjen; src: url(${font}) format('woff2'); font-weight: 400 700; }
	* { margin: 0; box-sizing: border-box; }
	body {
		width: 1200px; height: 630px; overflow: hidden; position: relative;
		background: #fff; color: #0b0b0c; font-family: Familjen, sans-serif; font-weight: 600;
	}
	.brand { position: absolute; left: 48px; top: 40px; display: flex; align-items: center; gap: 6px;
		font-size: 40px; letter-spacing: -0.02em; }
	h1 { position: absolute; left: 60px; top: 122px; width: 1040px;
		font-size: 88px; font-weight: 600; letter-spacing: -0.04em; line-height: 0.96; text-wrap: balance; }
	i { position: absolute; height: 72px; border-radius: 6px; }
</style>
<div class="brand">${logo}libe</div>
<h1>${title}</h1>
${blocks}`;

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
