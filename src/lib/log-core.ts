/**
 * Pure parts of the server log (`server/log.ts`): one JSON object per line, levels, error
 * serialisation, redaction and short error IDs. No I/O, so it is unit-tested.
 */
export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

export const LOG_LEVELS: readonly LogLevel[] = ['error', 'warn', 'info', 'debug'];
const RANK: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 };

/** `LIBE_LOG_LEVEL`: unknown or empty values fall back to `info`. */
export function parseLogLevel(value: string | undefined): LogLevel {
	const v = value?.trim().toLowerCase();
	return LOG_LEVELS.find((l) => l === v) ?? 'info';
}

/** Whether an entry of `level` is written when the configured threshold is `threshold`. */
export function levelEnabled(level: LogLevel, threshold: LogLevel): boolean {
	return RANK[level] <= RANK[threshold];
}

/** Field names whose value is never logged (matched case-insensitively, anywhere in the name). */
const SENSITIVE_KEY =
	/token|secret|password|passwd|authorization|cookie|credential|api[-_]?key|vapid/i;
const REDACTED = '[redacted]';
const MAX_STRING = 2000;
const MAX_DEPTH = 4;

export interface SerializedError {
	name: string;
	message: string;
	stack?: string;
	cause?: SerializedError;
}

/**
 * Drizzle puts the bound values into a failed query's message (`…\nparams: …`) — they can hold
 * secrets or user content, so only the SQL with its placeholders is kept.
 */
function withoutQueryParams(message: string): string {
	if (!message.startsWith('Failed query:')) return message;
	const at = message.indexOf('\nparams:');
	return at < 0 ? message : `${message.slice(0, at)}\nparams: ${REDACTED}`;
}

/** An `Error` (or any thrown value) as plain data; follows `cause` a few levels. */
export function serializeError(err: unknown, depth = 0): SerializedError {
	if (err instanceof Error) {
		const message = withoutQueryParams(err.message);
		const out: SerializedError = { name: err.name, message };
		// The stack repeats the message; a replacer function keeps `$1` in the SQL literal.
		if (err.stack) out.stack = err.stack.replace(err.message, () => message);
		if (err.cause !== undefined && depth < 3) out.cause = serializeError(err.cause, depth + 1);
		return out;
	}
	return { name: 'NonError', message: typeof err === 'string' ? err : safeStringify(err) };
}

function safeStringify(value: unknown): string {
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return String(value);
	}
}

function clean(value: unknown, depth: number): unknown {
	if (value instanceof Error) return serializeError(value);
	if (typeof value === 'string')
		return value.length > MAX_STRING ? value.slice(0, MAX_STRING) + '…' : value;
	if (value === null || typeof value !== 'object') {
		return typeof value === 'bigint' || typeof value === 'function' || typeof value === 'symbol'
			? String(value)
			: value;
	}
	if (value instanceof Date) return value.toISOString();
	if (depth >= MAX_DEPTH) return '[truncated]';
	if (Array.isArray(value)) return value.slice(0, 50).map((v) => clean(v, depth + 1));
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(value))
		out[k] = SENSITIVE_KEY.test(k) ? REDACTED : clean(v, depth + 1);
	return out;
}

/**
 * One log line (no trailing newline): `{"level","time","msg",…fields}`. Field values named
 * like a secret are replaced, `Error`s become `{name,message,stack}`, `level`/`time`/`msg`
 * cannot be overridden by fields.
 */
export function formatLogLine(
	level: LogLevel,
	msg: string,
	fields: Record<string, unknown> = {},
	now: Date = new Date()
): string {
	const body = clean(fields, 0) as Record<string, unknown>;
	delete body.level;
	delete body.time;
	delete body.msg;
	return JSON.stringify({ level, time: now.toISOString(), msg, ...body });
}

/** Short random ID shown on the error page and written to the log: 8 lowercase hex digits. */
export function newErrorId(
	random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b)
): string {
	return Array.from(random(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const ERROR_ID_PATTERN = /^[0-9a-f]{8}$/;

/**
 * What a request log may say about a URL: the pathname only. Query strings and fragments can
 * carry pairing codes or tokens (`/pair?code=…`), and path segments that look like secrets are
 * not expected (ids only).
 */
export function loggablePath(url: URL): string {
	return url.pathname;
}

export type CaughtKind = 'app' | 'framework' | 'validation' | 'unknown';

/**
 * What `handleError` does with an error Kit caught: only server faults (unexpected exceptions,
 * `error(500+)`) are logged at error level and get an ID; 4xx — missing pages, `error(404)`,
 * invalid input — are the caller's doing and stay out of the log (debug at most).
 */
export function classifyCaught(
	kind: CaughtKind,
	error: unknown
): { status: number; report: boolean } {
	if (kind === 'unknown') return { status: 500, report: true };
	const status =
		typeof (error as { status?: unknown })?.status === 'number'
			? (error as { status: number }).status
			: kind === 'validation'
				? 400
				: 500;
	return { status, report: status >= 500 };
}
