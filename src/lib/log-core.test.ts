import { describe, expect, test } from 'bun:test';
import {
	ERROR_ID_PATTERN,
	classifyCaught,
	formatLogLine,
	levelEnabled,
	loggablePath,
	newErrorId,
	parseLogLevel,
	serializeError
} from './log-core.ts';

const T = new Date('2026-01-02T03:04:05.000Z');

describe('formatLogLine', () => {
	test('one JSON line with level, time, msg and fields', () => {
		const line = formatLogLine('warn', 'push failed', { host: 'x.example', status: 410 }, T);
		expect(line).not.toContain('\n');
		expect(JSON.parse(line)).toEqual({
			level: 'warn',
			time: '2026-01-02T03:04:05.000Z',
			msg: 'push failed',
			host: 'x.example',
			status: 410
		});
	});

	test('errors become name/message/stack, with the cause', () => {
		const err = new Error('outer', { cause: new TypeError('inner') });
		const out = JSON.parse(formatLogLine('error', 'x', { err }, T));
		expect(out.err.name).toBe('Error');
		expect(out.err.message).toBe('outer');
		expect(out.err.stack).toContain('Error: outer');
		expect(out.err.cause).toMatchObject({ name: 'TypeError', message: 'inner' });
	});

	test('secret-looking fields are redacted, also nested', () => {
		const out = JSON.parse(
			formatLogLine(
				'info',
				'x',
				{
					authorization: 'Bearer abc',
					Cookie: 'libe_device=abc',
					headers: { 'x-api-key': 'k', accept: 'text/html' },
					setupSecret: 's',
					token: 't',
					ok: 1
				},
				T
			)
		);
		expect(out.authorization).toBe('[redacted]');
		expect(out.Cookie).toBe('[redacted]');
		expect(out.headers).toEqual({ 'x-api-key': '[redacted]', accept: 'text/html' });
		expect(out.setupSecret).toBe('[redacted]');
		expect(out.token).toBe('[redacted]');
		expect(out.ok).toBe(1);
		expect(JSON.stringify(out)).not.toContain('abc');
	});

	test('fields cannot override level, time or msg', () => {
		const out = JSON.parse(
			formatLogLine('info', 'real', { level: 'error', msg: 'fake', time: 1 }, T)
		);
		expect(out).toMatchObject({ level: 'info', msg: 'real', time: T.toISOString() });
	});

	test('survives circular values and long strings', () => {
		const a: Record<string, unknown> = {};
		a.self = a;
		const out = JSON.parse(formatLogLine('info', 'x', { a, long: 'y'.repeat(5000) }, T));
		expect(out.long.length).toBeLessThan(2100);
		expect(JSON.stringify(out.a)).toContain('[truncated]');
	});

	test('bound query values (Drizzle errors) are not logged, the SQL is', () => {
		const err = new Error(
			'Failed query: insert into "x" values ($1, $2)\nparams: hunter2,line\ntwo'
		);
		const line = formatLogLine('error', 'x', { err: new Error('outer', { cause: err }) }, T);
		expect(line).not.toContain('hunter2');
		expect(line).not.toContain('two');
		expect(JSON.parse(line).err.cause.message).toBe(
			'Failed query: insert into "x" values ($1, $2)\nparams: [redacted]'
		);
		expect(JSON.parse(line).err.cause.stack).toContain('    at ');
	});

	test('a thrown non-Error is kept as text', () => {
		expect(serializeError('boom')).toEqual({ name: 'NonError', message: 'boom' });
		expect(serializeError({ a: 1 }).message).toBe('{"a":1}');
	});
});

describe('levels', () => {
	test('default is info, unknown values too', () => {
		expect(parseLogLevel(undefined)).toBe('info');
		expect(parseLogLevel('')).toBe('info');
		expect(parseLogLevel('loud')).toBe('info');
		expect(parseLogLevel(' WARN ')).toBe('warn');
	});
	test('threshold filters less severe entries', () => {
		expect(levelEnabled('error', 'warn')).toBe(true);
		expect(levelEnabled('info', 'warn')).toBe(false);
		expect(levelEnabled('debug', 'info')).toBe(false);
		expect(levelEnabled('debug', 'debug')).toBe(true);
	});
});

describe('error ids', () => {
	test('8 lowercase hex digits, not constant', () => {
		const ids = new Set(Array.from({ length: 20 }, () => newErrorId()));
		for (const id of ids) expect(id).toMatch(ERROR_ID_PATTERN);
		expect(ids.size).toBeGreaterThan(1);
	});
	test('pads small bytes', () => {
		expect(newErrorId((b) => b.fill(1))).toBe('01010101');
	});
});

describe('classifyCaught', () => {
	test('unexpected errors are reported as 500', () => {
		expect(classifyCaught('unknown', new Error('x'))).toEqual({ status: 500, report: true });
	});
	test('4xx are not reported, 5xx app errors are', () => {
		expect(classifyCaught('framework', { status: 404, message: 'Not Found' }).report).toBe(false);
		expect(classifyCaught('app', { status: 403, message: 'no' }).report).toBe(false);
		expect(classifyCaught('validation', { status: 400, message: 'bad' }).report).toBe(false);
		expect(classifyCaught('app', { status: 503, message: 'down' })).toEqual({
			status: 503,
			report: true
		});
	});
});

test('loggablePath drops the query and fragment', () => {
	expect(loggablePath(new URL('https://x.example/pair?code=123456&next=/'))).toBe('/pair');
});
