import { describe, expect, test } from 'bun:test';
import { preloadAsset } from './preload.ts';

describe('preloadAsset', () => {
	test("keeps SvelteKit's default: the page's JS and CSS", () => {
		expect(preloadAsset({ type: 'js', path: '/_app/immutable/entry/start.abc.js' })).toBe(true);
		expect(preloadAsset({ type: 'css', path: '/_app/immutable/assets/0.abc.css' })).toBe(true);
		expect(preloadAsset({ type: 'asset', path: '/_app/immutable/assets/logo.abc.png' })).toBe(
			false
		);
	});

	test('preloads only the Latin Geist font, which the first paint waits for', () => {
		const font = (name: string) => ({
			type: 'font' as const,
			path: `./_app/immutable/assets/${name}`,
			filename: 'node_modules/@fontsource-variable/geist/files/x.woff2'
		});
		expect(preloadAsset(font('geist-latin-wght-normal.BgDaEnEv.woff2'))).toBe(true);
		expect(preloadAsset(font('geist-latin-ext-wght-normal.DC-KSUi6.woff2'))).toBe(false);
		expect(preloadAsset(font('geist-cyrillic-wght-normal.BEAKL7Jp.woff2'))).toBe(false);
		expect(preloadAsset(font('geist-latin-wght-normal.BgDaEnEv.woff'))).toBe(false);
	});
});
