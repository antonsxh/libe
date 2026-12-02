import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { pinnedLookup, resolveChecked, safeFetch } from './outbound.ts';

const signal = () => AbortSignal.timeout(5_000);

describe('resolveChecked', () => {
	test('accepts public addresses and returns all of them', async () => {
		const r = await resolveChecked('x.test', false, async () => ['93.184.216.34', '2606:2800::1']);
		expect(r).toEqual({ ok: true, addresses: ['93.184.216.34', '2606:2800::1'] });
	});
	test('one private address among public ones refuses the host', async () => {
		const r = await resolveChecked('x.test', false, async () => ['93.184.216.34', '10.0.0.5']);
		expect(r).toEqual({ ok: false, error: 'private' });
	});
	test('IP literals (v4, bracketed v6) skip DNS and are checked', async () => {
		const never = async () => {
			throw new Error('no DNS for literals');
		};
		expect(await resolveChecked('127.0.0.1', false, never)).toEqual({
			ok: false,
			error: 'private'
		});
		expect(await resolveChecked('[::1]', false, never)).toEqual({ ok: false, error: 'private' });
		expect(await resolveChecked('[2606:2800::1]', false, never)).toEqual({
			ok: true,
			addresses: ['2606:2800::1']
		});
	});
	test('no answer or a failing resolver is unreachable', async () => {
		expect(await resolveChecked('x.test', false, async () => [])).toEqual({
			ok: false,
			error: 'unreachable'
		});
		expect(
			await resolveChecked('x.test', false, async () => {
				throw new Error('ENOTFOUND');
			})
		).toEqual({ ok: false, error: 'unreachable' });
	});
	test('allowPrivate lets private addresses through', async () => {
		expect(await resolveChecked('x.test', true, async () => ['127.0.0.1'])).toEqual({
			ok: true,
			addresses: ['127.0.0.1']
		});
	});
});

describe('pinnedLookup', () => {
	const lookupAll = (l: ReturnType<typeof pinnedLookup>, opts: object) =>
		new Promise<unknown>((res) =>
			l('h', opts, (e: unknown, a: unknown, f?: number) => res(e ? 'err' : f ? [a, f] : a))
		);
	test('answers only with the pinned addresses, filtered by family', async () => {
		const l = pinnedLookup(['93.184.216.34', '2606:2800::1']);
		expect(await lookupAll(l, { all: true })).toEqual([
			{ address: '93.184.216.34', family: 4 },
			{ address: '2606:2800::1', family: 6 }
		]);
		expect(await lookupAll(l, {})).toEqual(['93.184.216.34', 4]);
		expect(await lookupAll(l, { family: 6 })).toEqual(['2606:2800::1', 6]);
		expect(await lookupAll(pinnedLookup(['10.0.0.1']), { family: 6, all: true })).toBe('err');
	});
});

describe('safeFetch connects only to the checked address', () => {
	let server: http.Server;
	let port: number;
	let hits = 0;
	beforeAll(async () => {
		server = http.createServer((req, res) => {
			hits++;
			if (req.url === '/big') return void res.end('x'.repeat(100));
			if (req.url === '/redir') {
				res.writeHead(302, { location: '/ok' });
				return void res.end();
			}
			let body = '';
			req.on('data', (c) => (body += c));
			req.on('end', () => res.end(`host=${req.headers.host} method=${req.method} body=${body}`));
		});
		await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
		port = (server.address() as AddressInfo).port;
	});
	afterAll(() => server.close());

	test('allowPrivate: request goes to the resolved address, Host keeps the name', async () => {
		const res = await safeFetch(
			new URL(`http://feed.test:${port}/ok`),
			{ method: 'POST', body: 'hello' },
			{ allowPrivate: true, signal: signal(), maxBytes: 1000, resolve: async () => ['127.0.0.1'] }
		);
		expect(res.ok && new TextDecoder().decode(res.body)).toBe(
			`host=feed.test:${port} method=POST body=hello`
		);
	});

	test('rebinding: the second DNS answer (127.0.0.1) is never used and nothing is sent there', async () => {
		hits = 0;
		let calls = 0;
		// A real attacker answers a public address for the check and a private one afterwards.
		const rebinding = async () => (++calls === 1 ? ['93.184.216.34'] : ['127.0.0.1']);
		// 93.184.216.34 is not reachable from here: the request must fail by connecting to *it*
		// (or time out) — not succeed against the loopback server.
		const res = await safeFetch(
			new URL(`http://rebind.test:${port}/ok`),
			{},
			{
				allowPrivate: false,
				signal: AbortSignal.timeout(1_500),
				maxBytes: 1000,
				resolve: rebinding
			}
		);
		expect(res.ok).toBe(false);
		expect(calls).toBe(1); // resolved exactly once per request
		expect(hits).toBe(0); // the loopback server never saw a connection
	});

	test('a host with any private address is refused before connecting', async () => {
		hits = 0;
		const res = await safeFetch(
			new URL(`http://mixed.test:${port}/ok`),
			{},
			{ allowPrivate: false, signal: signal(), resolve: async () => ['93.184.216.34', '127.0.0.1'] }
		);
		expect(res).toEqual({ ok: false, error: 'private' });
		expect(hits).toBe(0);
	});

	test('IP-literal URLs: private refused, no resolver involved', async () => {
		const res = await safeFetch(
			new URL(`http://127.0.0.1:${port}/ok`),
			{},
			{ allowPrivate: false, signal: signal() }
		);
		expect(res).toEqual({ ok: false, error: 'private' });
		expect(hits).toBe(0);
	});

	test('IPv6 literal works (bracketed)', async () => {
		const v6 = http.createServer((_q, r) => r.end('v6'));
		await new Promise<void>((r) => v6.listen(0, '::1', r));
		const p = (v6.address() as AddressInfo).port;
		const res = await safeFetch(
			new URL(`http://[::1]:${p}/`),
			{},
			{ allowPrivate: true, signal: signal(), maxBytes: 10 }
		).finally(() => v6.close());
		expect(res.ok && new TextDecoder().decode(res.body)).toBe('v6');
	});

	test('redirects are returned, not followed; size cap is reported', async () => {
		const opts = {
			allowPrivate: true,
			signal: signal(),
			maxBytes: 10,
			resolve: async () => ['127.0.0.1']
		};
		const redir = await safeFetch(new URL(`http://a.test:${port}/redir`), {}, opts);
		expect(redir.ok && [redir.status, redir.headers.location]).toEqual([302, '/ok']);
		const big = await safeFetch(new URL(`http://a.test:${port}/big`), {}, opts);
		expect(big.ok && big.tooLarge).toBe(true);
	});

	test('maxBytes 0 drops the body; refused connections are "failed"', async () => {
		const ok = await safeFetch(
			new URL(`http://a.test:${port}/ok`),
			{},
			{ allowPrivate: true, signal: signal(), resolve: async () => ['127.0.0.1'] }
		);
		expect(ok.ok && [ok.status, ok.body.length, ok.tooLarge]).toEqual([200, 0, false]);
		const closed = net.createServer();
		await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
		const cp = (closed.address() as AddressInfo).port;
		closed.close();
		const refused = await safeFetch(
			new URL(`http://a.test:${cp}/`),
			{},
			{ allowPrivate: true, signal: signal(), resolve: async () => ['127.0.0.1'] }
		);
		expect(refused).toEqual({ ok: false, error: 'failed' });
	});
});
