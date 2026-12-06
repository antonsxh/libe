import { describe, expect, test } from 'bun:test';
import {
	detectPlatform,
	fromGithubRelease,
	fromManifest,
	isChannelVersion,
	newestOf,
	releaseUrl
} from './releases.ts';

const base = 'https://github.com/antonsxh/libe/releases/download';
const entry = (tag: string, file: string) => ({ signature: 'x', url: `${base}/${tag}/${file}` });
// What `scripts/release.ts updater-manifest` writes (stable: plain keys for macOS and Windows too).
const stableManifest = {
	version: '0.3.0',
	notes: 'libe 0.3.0',
	pub_date: '2026-12-05T16:29:47.111Z',
	platforms: {
		'windows-x86_64-nsis': entry('v0.3.0', 'libe-desktop-0.3.0-windows-x64-setup.exe'),
		'windows-x86_64': entry('v0.3.0', 'libe-desktop-0.3.0-windows-x64-setup.exe'),
		'linux-x86_64-deb': entry('v0.3.0', 'libe-desktop-0.3.0-linux-x64.deb'),
		'linux-aarch64-appimage': entry('v0.3.0', 'libe-desktop-0.3.0-linux-arm64.AppImage'),
		'linux-x86_64-appimage': entry('v0.3.0', 'libe-desktop-0.3.0-linux-x64.AppImage'),
		'darwin-x86_64-app': entry('v0.3.0', 'libe-desktop-0.3.0-macos-x64.app.tar.gz'),
		'darwin-aarch64-app': entry('v0.3.0', 'libe-desktop-0.3.0-macos-arm64.app.tar.gz')
	}
};

describe('fromManifest', () => {
	test('turns the updater payloads into the installers people download', () => {
		const r = fromManifest('stable', stableManifest)!;
		expect(r.version).toBe('0.3.0');
		expect(r.tag).toBe('v0.3.0');
		expect(r.date).toBe('2026-12-05T16:29:47.111Z');
		// The .dmg is no updater payload: it is the .app.tar.gz's sibling.
		expect(r.installers['mac-arm64']).toBe(`${base}/v0.3.0/libe-desktop-0.3.0-macos-arm64.dmg`);
		expect(r.installers['win-x64']).toBe(`${base}/v0.3.0/libe-desktop-0.3.0-windows-x64-setup.exe`);
		expect(r.installers['linux-x64-deb']).toBe(`${base}/v0.3.0/libe-desktop-0.3.0-linux-x64.deb`);
		// Not in this manifest, so not offered.
		expect(r.installers['linux-arm64-deb']).toBeUndefined();
	});

	test('keeps a nightly tag with its dots', () => {
		const tag = 'v0.3.1-nightly.20261205.128';
		const r = fromManifest('nightly', {
			version: '0.3.1-nightly.20261205.128',
			pub_date: '2026-12-06T00:03:50Z',
			platforms: {
				'linux-x86_64-appimage': entry(
					tag,
					'libe-desktop-0.3.1-nightly.20261205.128-linux-x64.AppImage'
				)
			}
		})!;
		expect(r.tag).toBe(tag);
		expect(releaseUrl(r)).toBe('https://github.com/antonsxh/libe/releases/tag/' + tag);
	});

	test('rejects a manifest of the other channel or without installers', () => {
		expect(fromManifest('nightly', stableManifest)).toBeNull();
		expect(fromManifest('stable', { ...stableManifest, platforms: {} })).toBeNull();
		expect(fromManifest('stable', { ...stableManifest, pub_date: 'yesterday' })).toBeNull();
		expect(fromManifest('stable', null)).toBeNull();
		expect(fromManifest('stable', '<html>')).toBeNull();
	});
});

const api = (tag: string, files: string[], extra = {}) => ({
	tag_name: tag,
	published_at: '2026-12-05T16:29:56Z',
	draft: false,
	assets: files.map((name) => ({ name })),
	...extra
});

describe('fromGithubRelease', () => {
	test('lists the installers a release really has', () => {
		const r = fromGithubRelease(
			'stable',
			api('v0.3.0', [
				'libe-desktop-0.3.0-macos-arm64.dmg',
				'libe-desktop-0.3.0-macos-arm64.dmg.sig',
				'libe-desktop-0.3.0-windows-x64-setup.exe',
				'latest.json'
			])
		)!;
		expect(Object.keys(r.installers).sort()).toEqual(['mac-arm64', 'win-x64']);
		expect(r.version).toBe('0.3.0');
	});

	test('agrees with the manifest of the same release', () => {
		const files = Object.values(stableManifest.platforms).flatMap((p) => {
			const file = decodeURIComponent(p.url.split('/').pop()!);
			return [file, file.replace('.app.tar.gz', '.dmg')];
		});
		expect(fromGithubRelease('stable', api('v0.3.0', files))!.installers).toEqual(
			fromManifest('stable', stableManifest)!.installers
		);
	});

	test('skips drafts, release candidates and other channels', () => {
		const files = ['libe-desktop-0.4.0-rc.1-linux-x64.deb'];
		expect(fromGithubRelease('stable', api('v0.4.0-rc.1', files))).toBeNull();
		expect(fromGithubRelease('stable', api('v0.3.0', ['x.deb'], { draft: true }))).toBeNull();
		expect(
			fromGithubRelease('nightly', api('v0.3.0', ['libe-desktop-0.3.0-linux-x64.deb']))
		).toBeNull();
		expect(fromGithubRelease('stable', api('v0.3.0', ['notes.txt']))).toBeNull();
	});
});

describe('newestOf', () => {
	test('takes the newest nightly, not the stable release in between', () => {
		const nightly = (n: string, d: string) =>
			api(`v${n}`, [`libe-desktop-${n}-linux-x64.deb`], { published_at: d });
		const list = [
			nightly('0.3.1-nightly.20261205.128', '2026-12-06T00:03:50Z'),
			api('v0.3.0', ['libe-desktop-0.3.0-linux-x64.deb']),
			nightly('0.2.1-nightly.20261205.124', '2026-12-05T16:13:06Z')
		];
		expect(newestOf('nightly', list)!.version).toBe('0.3.1-nightly.20261205.128');
		expect(newestOf('stable', list)!.version).toBe('0.3.0');
		expect(newestOf('stable', [])).toBeNull();
		expect(newestOf('stable', { message: 'API rate limit exceeded' })).toBeNull();
	});
});

test('isChannelVersion', () => {
	expect(isChannelVersion('stable', '0.3.0')).toBe(true);
	expect(isChannelVersion('stable', '0.3.0-rc.1')).toBe(false);
	expect(isChannelVersion('nightly', '0.3.1-nightly.20261205.128')).toBe(true);
	expect(isChannelVersion('nightly', '0.3.1-preview.20261205.128')).toBe(false);
});

test('detectPlatform', () => {
	const ua = (s: string) => detectPlatform(s);
	expect(ua('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari')).toBe('mac');
	expect(detectPlatform('Mozilla/5.0 (Macintosh)', 'MacIntel', 5)).toBe('ios'); // iPadOS
	expect(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('ios');
	expect(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
	expect(ua('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
	expect(ua('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('android');
});
