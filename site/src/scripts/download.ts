/**
 * The download page in the browser: the Stable/Nightly switch, the installers of the visitor's
 * system first, and fresh release data. The page ships a build-time snapshot of the update feed;
 * GitHub's releases API (CORS-enabled, unlike the feed's own download URLs) replaces it with
 * the current release. If the API fails the snapshot stays — the page never ends up empty.
 */
import {
	API_URL,
	CHANNELS,
	INSTALLERS,
	detectPlatform,
	fromGithubRelease,
	newestOf,
	releaseUrl,
	type Channel,
	type Release
} from '../lib/releases.ts';

const root = document.getElementById('dl');
if (root) init(root);

const STORE = 'libe-site-channel';
const TTL_MS = 10 * 60 * 1000;

function init(root: HTMLElement) {
	const intl = root.dataset.intl ?? 'en-US';
	const switchEl = root.querySelector<HTMLElement>('[data-switch]')!;
	switchEl.hidden = false; // without JavaScript the switch would do nothing
	const radios = [...switchEl.querySelectorAll<HTMLButtonElement>('[role="radio"]')];

	root.dataset.platform = detectPlatform(
		navigator.userAgent,
		navigator.platform,
		navigator.maxTouchPoints
	);

	const isChannel = (v: unknown): v is Channel => CHANNELS.includes(v as Channel);

	function select(channel: Channel, persist: boolean) {
		root.dataset.channel = channel;
		for (const r of radios) {
			const on = r.dataset.value === channel;
			r.setAttribute('aria-checked', String(on));
			r.tabIndex = on ? 0 : -1;
		}
		if (persist) {
			try {
				localStorage.setItem(STORE, channel);
			} catch {
				/* private mode: the choice just doesn't stick */
			}
			const url = new URL(location.href);
			if (channel === 'stable') url.searchParams.delete('channel');
			else url.searchParams.set('channel', channel);
			history.replaceState(null, '', url);
		}
		void refresh(channel);
	}

	for (const r of radios) {
		r.addEventListener('click', () => select(r.dataset.value as Channel, true));
		r.addEventListener('keydown', (e) => {
			const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
			if (!step) return;
			e.preventDefault();
			const next = radios[(radios.indexOf(r) + step + radios.length) % radios.length]!;
			select(next.dataset.value as Channel, true);
			next.focus();
		});
	}

	// ── Release data ──
	const fetched = new Map<Channel, Promise<void>>();

	function refresh(channel: Channel): Promise<void> {
		let p = fetched.get(channel);
		if (!p) {
			for (const el of root.querySelectorAll<HTMLElement>(`[data-release="${channel}"]`)) {
				if (el.dataset.state === 'unknown') el.dataset.state = 'loading';
			}
			p = lookup(channel).then(
				(release) => apply(channel, release),
				() => fail(channel)
			);
			fetched.set(channel, p);
		}
		return p;
	}

	async function lookup(channel: Channel): Promise<Release> {
		const key = `libe-site-release-${channel}`;
		try {
			const cached = JSON.parse(sessionStorage.getItem(key) ?? 'null') as {
				at: number;
				release: Release;
			} | null;
			if (cached && Date.now() - cached.at < TTL_MS) return cached.release;
		} catch {
			/* no cache */
		}
		// Stable = GitHub's "latest" (never a prerelease); nightly = the newest -nightly. prerelease.
		const url = channel === 'stable' ? `${API_URL}/latest` : `${API_URL}?per_page=30`;
		const res = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
		if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
		const body: unknown = await res.json();
		const release =
			channel === 'stable' ? fromGithubRelease(channel, body) : newestOf(channel, body);
		if (!release) throw new Error('no release found');
		try {
			sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), release }));
		} catch {
			/* no cache */
		}
		return release;
	}

	const date = new Intl.DateTimeFormat(intl, { dateStyle: 'medium' });

	function apply(channel: Channel, release: Release) {
		for (const i of INSTALLERS) {
			const url = release.installers[i.id];
			for (const el of root.querySelectorAll<HTMLAnchorElement>(
				`[data-installer="${channel}:${i.id}"]`
			)) {
				el.hidden = !url;
				if (url) el.href = url;
			}
		}
		for (const el of root.querySelectorAll<HTMLElement>(`[data-release="${channel}"]`)) {
			el.dataset.state = 'live';
			el.querySelector('[data-version]')!.textContent = release.version;
			const time = el.querySelector<HTMLTimeElement>('[data-date]')!;
			time.dateTime = release.date;
			time.textContent = date.format(new Date(release.date));
			const notes = el.querySelector<HTMLAnchorElement>('[data-notes]')!;
			notes.href = releaseUrl(release);
		}
	}

	function fail(channel: Channel) {
		// Keep whatever the build put there; only say so when there is nothing to show.
		for (const el of root.querySelectorAll<HTMLElement>(`[data-release="${channel}"]`)) {
			if (el.dataset.state === 'loading') el.dataset.state = 'failed';
		}
	}

	let initial: Channel = 'stable';
	try {
		const fromUrl = new URLSearchParams(location.search).get('channel');
		const stored = localStorage.getItem(STORE);
		initial = isChannel(fromUrl) ? fromUrl : isChannel(stored) ? stored : 'stable';
	} catch {
		/* keep stable */
	}
	select(initial, false);
}
