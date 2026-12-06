/**
 * Release data for the download page, from two sources that describe the same releases:
 *
 * - the desktop update feed (`update-feed/stable.json` / `nightly.json`, written by
 *   `scripts/release.ts updater-manifest`): read at build time, where there is no CORS. GitHub's
 *   release downloads send no `Access-Control-Allow-Origin` on any hop, so a browser can't read
 *   the manifests;
 * - GitHub's releases API (`/releases/latest`, `/releases`): read in the browser to refresh the
 *   build-time snapshot. It carries the same installers under the same names.
 *
 * Both end up as a `Release`. Installer names follow `libe-desktop-<version>-<target><ext>`
 * (`.github/workflows/desktop.yml`); the macOS `.dmg` is no updater payload, so it is derived
 * from the `.app.tar.gz` next to it.
 */

export const REPO = 'antonsxh/libe';
export const REPO_URL = `https://github.com/${REPO}`;
export const RELEASES_URL = `${REPO_URL}/releases`;
export const FEED_URL = `${RELEASES_URL}/download/update-feed`;
export const API_URL = `https://api.github.com/repos/${REPO}/releases`;

export const CHANNELS = ['stable', 'nightly'] as const;
export type Channel = (typeof CHANNELS)[number];

/** One downloadable installer: where it sits in `desktop.yml`'s names and in the updater manifest. */
export const INSTALLERS = [
	{ id: 'mac-arm64', target: 'macos-arm64', ext: '.dmg', feed: 'darwin-aarch64-app' },
	{ id: 'mac-x64', target: 'macos-x64', ext: '.dmg', feed: 'darwin-x86_64-app' },
	{ id: 'win-x64', target: 'windows-x64', ext: '-setup.exe', feed: 'windows-x86_64-nsis' },
	{
		id: 'linux-x64-appimage',
		target: 'linux-x64',
		ext: '.AppImage',
		feed: 'linux-x86_64-appimage'
	},
	{ id: 'linux-x64-deb', target: 'linux-x64', ext: '.deb', feed: 'linux-x86_64-deb' },
	{
		id: 'linux-arm64-appimage',
		target: 'linux-arm64',
		ext: '.AppImage',
		feed: 'linux-aarch64-appimage'
	},
	{ id: 'linux-arm64-deb', target: 'linux-arm64', ext: '.deb', feed: 'linux-aarch64-deb' }
] as const;
export type InstallerId = (typeof INSTALLERS)[number]['id'];

export interface Release {
	/** `0.3.0`, `0.3.1-nightly.20261205.128` */
	version: string;
	/** Git tag of the GitHub release, `v0.3.0` */
	tag: string;
	/** ISO date the release was published. */
	date: string;
	/** Installers this release has, by id. */
	installers: Partial<Record<InstallerId, string>>;
}

export const releaseUrl = (r: Pick<Release, 'tag'>) => `${RELEASES_URL}/tag/${r.tag}`;

const fileName = (version: string, i: (typeof INSTALLERS)[number]) =>
	`libe-desktop-${version}-${i.target}${i.ext}`;
const downloadUrl = (tag: string, file: string) =>
	`${RELEASES_URL}/download/${encodeURIComponent(tag)}/${encodeURIComponent(file)}`;

/** `stable` → `0.3.0` only; `nightly` → `-nightly.` builds only (no `-rc`, no previews). */
export function isChannelVersion(channel: Channel, version: string): boolean {
	return channel === 'stable'
		? /^\d+\.\d+\.\d+$/.test(version)
		: /^\d+\.\d+\.\d+-nightly\.\d+\.\d+$/.test(version);
}

type Manifest = {
	version?: unknown;
	pub_date?: unknown;
	platforms?: Record<string, { url?: unknown } | undefined>;
};

/** An updater manifest (`stable.json` / `nightly.json`); `null` when it doesn't look like one. */
export function fromManifest(channel: Channel, raw: unknown): Release | null {
	const m = raw as Manifest | null;
	if (!m || typeof m.version !== 'string' || !isChannelVersion(channel, m.version)) return null;
	if (typeof m.pub_date !== 'string' || Number.isNaN(Date.parse(m.pub_date))) return null;
	let tag: string | undefined;
	const installers: Release['installers'] = {};
	for (const i of INSTALLERS) {
		const url = m.platforms?.[i.feed]?.url;
		if (typeof url !== 'string') continue;
		// …/releases/download/<tag>/<file>
		const t = /\/releases\/download\/([^/]+)\//.exec(url)?.[1];
		if (!t) continue;
		tag = decodeURIComponent(t);
		installers[i.id] = downloadUrl(tag, fileName(m.version, i));
	}
	if (!tag) return null;
	return { version: m.version, tag, date: new Date(m.pub_date).toISOString(), installers };
}

type ApiRelease = {
	tag_name?: unknown;
	published_at?: unknown;
	draft?: unknown;
	assets?: { name?: unknown }[];
};

/** A GitHub API release object; `null` for drafts and releases of another channel. */
export function fromGithubRelease(channel: Channel, raw: unknown): Release | null {
	const r = raw as ApiRelease | null;
	if (!r || r.draft || typeof r.tag_name !== 'string' || typeof r.published_at !== 'string')
		return null;
	const version = r.tag_name.replace(/^v/, '');
	if (!isChannelVersion(channel, version)) return null;
	const names = new Set((r.assets ?? []).map((a) => a.name));
	const installers: Release['installers'] = {};
	for (const i of INSTALLERS) {
		const file = fileName(version, i);
		if (names.has(file)) installers[i.id] = downloadUrl(r.tag_name, file);
	}
	if (!Object.keys(installers).length) return null;
	return { version, tag: r.tag_name, date: r.published_at, installers };
}

/** The newest release of a channel in `GET /releases` (newest first; the first match wins). */
export function newestOf(channel: Channel, list: unknown): Release | null {
	if (!Array.isArray(list)) return null;
	for (const raw of list) {
		const r = fromGithubRelease(channel, raw);
		if (r) return r;
	}
	return null;
}

/** The installers of the user's system first. */
export type Platform = 'mac' | 'windows' | 'linux' | 'ios' | 'android' | 'other';

export function detectPlatform(ua: string, platform = '', touchPoints = 0): Platform {
	const text = `${platform} ${ua}`;
	if (/iphone|ipad|ipod/i.test(text) || (/mac/i.test(text) && touchPoints > 1)) return 'ios';
	if (/android/i.test(text)) return 'android';
	if (/mac/i.test(text)) return 'mac';
	if (/win/i.test(text)) return 'windows';
	if (/linux|x11|cros/i.test(text)) return 'linux';
	return 'other';
}
