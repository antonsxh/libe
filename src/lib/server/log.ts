/**
 * Server logger — the only way server code writes to the console. One JSON object per line:
 * errors and warnings to stderr, the rest to stdout (`docker compose logs app`). Level from
 * `LIBE_LOG_LEVEL` (`error` | `warn` | `info` | `debug`, default `info`). Field names that look
 * like secrets are redacted (`#lib/log-core.ts`); still never pass bodies, cookies or tokens.
 */
import { LIBE_LOG_LEVEL } from '$app/env/private';
import { formatLogLine, levelEnabled, parseLogLevel, type LogLevel } from '#lib/log-core.ts';

type Fields = Record<string, unknown>;

function write(level: LogLevel, msg: string, fields?: Fields): void {
	if (!levelEnabled(level, parseLogLevel(LIBE_LOG_LEVEL))) return;
	const line = formatLogLine(level, msg, fields) + '\n';
	(level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(line);
}

export const log = {
	error: (msg: string, fields?: Fields) => write('error', msg, fields),
	warn: (msg: string, fields?: Fields) => write('warn', msg, fields),
	info: (msg: string, fields?: Fields) => write('info', msg, fields),
	debug: (msg: string, fields?: Fields) => write('debug', msg, fields)
};
