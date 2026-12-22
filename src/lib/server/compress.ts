/**
 * gzip for the responses the app renders itself: pages, page data, form action results and API
 * answers. adapter-node serves the build files precompressed but sends everything else as it is,
 * and only some reverse proxies compress (the bundled Caddy does; it leaves an already encoded
 * response alone). Without it a full Plan is 390 KB per visit, and every tap reloads ~100 KB.
 */
import { promisify } from 'node:util';
import { gzip, type InputType, type ZlibOptions } from 'node:zlib';

/** On a thread of its own: the event loop goes on serving. */
const gzipAsync = promisify<InputType, ZlibOptions, Buffer>(gzip);

/** Smaller bodies fit into a packet or two anyway. */
const MIN_BYTES = 1400;
const TYPES = /^(text\/html|application\/json)\b/;

/** Whether `Accept-Encoding` allows gzip (`gzip;q=0` forbids it). */
export function acceptsGzip(header: string | null): boolean {
	return (header ?? '').split(',').some((part) => {
		const [name, ...params] = part
			.trim()
			.toLowerCase()
			.split(/\s*;\s*/);
		return name === 'gzip' && !params.some((p) => /^q=0(\.0*)?$/.test(p));
	});
}

/**
 * `response`, compressed if the client accepts it and it is worth it. Only complete bodies (those
 * with a `content-length`): a stream such as the live timer must pass through event by event.
 */
export async function compressResponse(request: Request, response: Response): Promise<Response> {
	const { headers } = response;
	if (
		!response.body ||
		Number(headers.get('content-length') ?? 0) < MIN_BYTES ||
		headers.has('content-encoding') ||
		!TYPES.test(headers.get('content-type') ?? '')
	)
		return response;

	const out = new Headers(headers);
	out.append('vary', 'Accept-Encoding');
	const init = { status: response.status, statusText: response.statusText, headers: out };
	if (!acceptsGzip(request.headers.get('accept-encoding')))
		return new Response(response.body, init);
	const body = await gzipAsync(await response.arrayBuffer(), { level: 3 });
	out.set('content-encoding', 'gzip');
	out.set('content-length', String(body.byteLength));
	return new Response(new Uint8Array(body), init);
}
