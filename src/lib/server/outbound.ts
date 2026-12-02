/**
 * Requests the server makes to URLs a device typed (subscribed calendars, webhooks) are an
 * SSRF surface. Two rules:
 *
 * 1. Every host is resolved and every address must be on the public internet unless the
 *    feature's `…_ALLOW_PRIVATE` switch is set (`isPrivateAddress`, `#lib/calendar-feeds.ts`).
 * 2. The connection goes to **one of the addresses that were checked** — never to a second DNS
 *    answer. A plain `fetch` after a check resolves the name again, and a DNS server with TTL 0
 *    (DNS rebinding) can answer a public address for the check and 127.0.0.1 or 169.254.169.254
 *    for the connection. {@link safeFetch} therefore resolves once, checks, and hands
 *    `node:http(s)` a `lookup` that can only return those addresses. The URL keeps its host
 *    name, so the `Host` header, TLS SNI and certificate verification still use the original
 *    name (verified on Bun; see `outbound.test.ts`).
 *
 * Stored URLs are only ever requested through {@link safeFetch} — never a plain `fetch`.
 */
import http, { type IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress } from '#lib/calendar-feeds.ts';

/** Resolves a host name to all its addresses (A and AAAA). Injectable for tests. */
export type Resolver = (host: string) => Promise<string[]>;

const systemResolver: Resolver = async (host) =>
	(await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

export type Checked =
	{ ok: true; addresses: string[] } | { ok: false; error: 'private' | 'unreachable' };

/**
 * Resolves `host` once. `ok` carries the addresses a connection may use: all of them are public
 * (or `allowPrivate`). `private` when any address isn't, `unreachable` when the name doesn't
 * resolve.
 */
export async function resolveChecked(
	host: string,
	allowPrivate: boolean,
	resolve: Resolver = systemResolver
): Promise<Checked> {
	const bare = host.replace(/^\[|\]$/g, '');
	let addresses: string[];
	if (isIP(bare)) addresses = [bare];
	else {
		try {
			addresses = await resolve(bare);
		} catch {
			return { ok: false, error: 'unreachable' };
		}
	}
	if (addresses.length === 0) return { ok: false, error: 'unreachable' };
	if (!allowPrivate && addresses.some(isPrivateAddress)) return { ok: false, error: 'private' };
	return { ok: true, addresses };
}

/**
 * Early validation (saving a URL): `null` when every address of `host` is public (or
 * `allowPrivate`), `private` when one isn't, `unreachable` when the name doesn't resolve. The
 * request itself is guarded again by {@link safeFetch}.
 */
export async function checkPublicHost(
	host: string,
	allowPrivate: boolean,
	resolve: Resolver = systemResolver
): Promise<'private' | 'unreachable' | null> {
	if (allowPrivate) return null;
	const checked = await resolveChecked(host, false, resolve);
	return checked.ok ? null : checked.error;
}

type LookupCallback = (
	err: NodeJS.ErrnoException | null,
	address: string | { address: string; family: number }[],
	family?: number
) => void;

/** A `net` `lookup` that answers only with `addresses` (honouring the requested family). */
export function pinnedLookup(addresses: string[]) {
	return (_host: string, options: unknown, callback?: LookupCallback) => {
		const cb = (typeof options === 'function' ? options : callback) as LookupCallback;
		const opts = (typeof options === 'object' && options ? options : {}) as {
			all?: boolean;
			family?: number | string;
		};
		const wanted =
			opts.family === 4 || opts.family === 'IPv4'
				? 4
				: opts.family === 6 || opts.family === 'IPv6'
					? 6
					: 0;
		const list = addresses
			.map((address) => ({ address, family: isIP(address) }))
			.filter((a) => wanted === 0 || a.family === wanted);
		if (list.length === 0) {
			const err: NodeJS.ErrnoException = new Error('no pinned address') as NodeJS.ErrnoException;
			err.code = 'ENOTFOUND';
			return cb(err, '');
		}
		if (opts.all) cb(null, list);
		else cb(null, list[0].address, list[0].family);
	};
}

export type SafeFetchInit = {
	method?: string;
	headers?: Record<string, string>;
	body?: string;
};

export type SafeFetchOptions = {
	/** The feature's `…_ALLOW_PRIVATE` switch. */
	allowPrivate: boolean;
	/** Aborts the request and the body read (e.g. `AbortSignal.timeout(…)`). */
	signal: AbortSignal;
	/** At most this many body bytes are read (0 = the body is dropped). Default 0. */
	maxBytes?: number;
	/** Tests only. */
	resolve?: Resolver;
};

export type SafeFetchResult =
	| {
			ok: true;
			status: number;
			headers: IncomingHttpHeaders;
			/** The body (empty when `maxBytes` is 0 or `tooLarge`). */
			body: Uint8Array;
			/** The body is larger than `maxBytes`. */
			tooLarge: boolean;
	  }
	| { ok: false; error: 'private' | 'unreachable' | 'failed' };

/**
 * One http(s) request that only connects to an address that passed the check (see the file
 * comment). Never follows redirects: the caller sees the 3xx and re-calls for each hop, so every
 * hop is resolved and checked again. `private` / `unreachable` come from the check, `failed`
 * from the connection (TLS, timeout, reset …).
 */
export async function safeFetch(
	url: URL,
	init: SafeFetchInit,
	opts: SafeFetchOptions
): Promise<SafeFetchResult> {
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, error: 'failed' };
	const checked = await resolveChecked(url.hostname, opts.allowPrivate, opts.resolve);
	if (!checked.ok) return checked;
	const maxBytes = opts.maxBytes ?? 0;
	const lib = url.protocol === 'https:' ? https : http;
	const headers: Record<string, string> = { ...init.headers, connection: 'close' };
	if (init.body !== undefined) headers['content-length'] = String(Buffer.byteLength(init.body));
	return new Promise<SafeFetchResult>((resolve) => {
		const fail = () => resolve({ ok: false, error: 'failed' });
		const req = lib.request(
			{
				// The host name stays: Host header, SNI and certificate checks use it.
				hostname: url.hostname.replace(/^\[|\]$/g, ''),
				port: url.port || undefined,
				path: url.pathname + url.search,
				method: init.method ?? 'GET',
				headers,
				agent: false,
				signal: opts.signal,
				lookup: pinnedLookup(checked.addresses) as never
			},
			(res) => {
				let finished = false;
				const done = (tooLarge: boolean, chunks: Buffer[]) => {
					if (finished) return;
					finished = true;
					res.destroy();
					resolve({
						ok: true,
						status: res.statusCode ?? 0,
						headers: res.headers,
						body: tooLarge ? new Uint8Array() : new Uint8Array(Buffer.concat(chunks)),
						tooLarge
					});
				};
				if (maxBytes === 0) return done(false, []);
				if (Number(res.headers['content-length']) > maxBytes) return done(true, []);
				const chunks: Buffer[] = [];
				let size = 0;
				res.on('data', (c: Buffer) => {
					size += c.length;
					if (size > maxBytes) return done(true, []);
					chunks.push(c);
				});
				res.on('end', () => done(false, chunks));
				res.on('error', fail);
				res.on('aborted', fail);
			}
		);
		req.on('error', fail);
		req.end(init.body);
	});
}
