/**
 * Requests the server makes to URLs a device typed (subscribed calendars, webhooks) are an
 * SSRF surface: every host they reach is resolved here first and must be on the public
 * internet unless the feature's `…_ALLOW_PRIVATE` switch is set. Address rules:
 * `isPrivateAddress` (`#lib/calendar-feeds.ts`).
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress } from '#lib/calendar-feeds.ts';

/**
 * `null` when every address of `host` is public (or `allowPrivate`), `private` when one isn't,
 * `unreachable` when the name doesn't resolve.
 */
export async function checkPublicHost(
	host: string,
	allowPrivate: boolean
): Promise<'private' | 'unreachable' | null> {
	if (allowPrivate) return null;
	const bare = host.replace(/^\[|\]$/g, '');
	let addresses: string[];
	if (isIP(bare)) addresses = [bare];
	else {
		try {
			addresses = (await lookup(bare, { all: true, verbatim: true })).map((a) => a.address);
		} catch {
			return 'unreachable';
		}
	}
	if (addresses.length === 0) return 'unreachable';
	return addresses.some(isPrivateAddress) ? 'private' : null;
}
