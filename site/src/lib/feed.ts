/**
 * Build-time snapshot of the desktop update feed (`update-feed/stable.json`, `nightly.json`).
 * Node has no CORS, so this is where the manifests themselves are read; the browser refreshes
 * the data through GitHub's API (`src/scripts/download.ts`). A feed that can't be read — offline
 * build, no release of that channel yet — leaves its channel empty instead of failing the build:
 * the page then points at the releases page until the browser has looked it up.
 */
import { CHANNELS, FEED_URL, fromManifest, type Channel, type Release } from './releases.ts';

async function load(channel: Channel): Promise<Release | null> {
	const url = `${FEED_URL}/${channel}.json`;
	try {
		const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const release = fromManifest(channel, await res.json());
		if (!release) throw new Error('not a libe update manifest');
		return release;
	} catch (err) {
		console.warn(`[libe-site] ${url}: ${err instanceof Error ? err.message : err}`);
		return null;
	}
}

let feeds: Promise<Record<Channel, Release | null>> | undefined;

/** Both feeds, read once per build (every page shares the result). */
export function loadFeeds(): Promise<Record<Channel, Release | null>> {
	feeds ??= Promise.all(CHANNELS.map(load)).then(([stable, nightly]) => ({
		stable: stable ?? null,
		nightly: nightly ?? null
	}));
	return feeds;
}
