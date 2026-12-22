import { describe, expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';
import { acceptsGzip, compressResponse } from './compress.ts';

const HTML = `<!doctype html>${'<li>Größe – 🚀</li>'.repeat(500)}`;
const request = (encoding?: string) =>
	new Request('http://libe.test/', { headers: encoding ? { 'accept-encoding': encoding } : {} });

/** Like SvelteKit's: a complete body with its length. */
function page(body = HTML, headers: Record<string, string> = {}): Response {
	const length = new TextEncoder().encode(body).byteLength;
	return new Response(body, {
		headers: { 'content-type': 'text/html', 'content-length': String(length), ...headers }
	});
}

describe('compressResponse', () => {
	test('a page is gzipped, with matching length, and keeps its other headers', async () => {
		const res = page(HTML, { etag: '"abc"' });
		res.headers.append('set-cookie', 'a=1');
		res.headers.append('set-cookie', 'b=2');
		const out = await compressResponse(request('gzip, deflate, br'), res);
		const bytes = await out.arrayBuffer();
		expect(out.headers.get('content-encoding')).toBe('gzip');
		expect(out.headers.get('content-length')).toBe(String(bytes.byteLength));
		expect(out.headers.get('vary')).toBe('Accept-Encoding');
		expect(out.headers.get('etag')).toBe('"abc"');
		expect(out.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
		expect(gunzipSync(bytes).toString()).toBe(HTML);
	});

	test('status and body of a client without gzip stay, marked as varying', async () => {
		const res = new Response(HTML, { status: 404, headers: page().headers });
		const out = await compressResponse(request('br'), res);
		expect(out.status).toBe(404);
		expect(out.headers.has('content-encoding')).toBe(false);
		expect(out.headers.get('vary')).toBe('Accept-Encoding');
		expect(await out.text()).toBe(HTML);
	});

	test('streams, small answers, other types and encoded bodies pass through untouched', async () => {
		const stream = new Response(new ReadableStream(), {
			headers: { 'content-type': 'text/event-stream' }
		});
		const streamedPage = new Response(HTML, { headers: { 'content-type': 'text/html' } });
		const cases = [
			stream,
			streamedPage,
			page('<p>short</p>'),
			page(HTML, { 'content-type': 'image/png' }),
			page(HTML, { 'content-encoding': 'br' }),
			new Response(null, { status: 304 })
		];
		for (const res of cases) expect(await compressResponse(request('gzip'), res)).toBe(res);
	});
});

test('acceptsGzip', () => {
	for (const yes of ['gzip', 'br, GZIP;q=0.5', 'deflate,gzip ; q=1.0'])
		expect(acceptsGzip(yes)).toBe(true);
	for (const no of [null, '', 'br', 'gzip;q=0', 'gzip; q=0.000', 'x-gzip-ish'])
		expect(acceptsGzip(no)).toBe(false);
});
