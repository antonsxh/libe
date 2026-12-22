import { json, redirect } from '@sveltejs/kit';
import { building, dev } from '$app/env';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import {
	DEVICE_COOKIE,
	bearerToken,
	isApiPath,
	isPublicRequest,
	isRemoteCall,
	pairRedirect
} from '#lib/auth.ts';
import { clearDeviceCookie, setDeviceCookie } from '#lib/server/auth.ts';
import { authenticate, countActiveDevices } from '#lib/server/devices.ts';
import { getRequestSettings } from '#lib/server/settings.ts';
import { startPushScheduler } from '#lib/server/push-scheduler.ts';
import { startWebhookScheduler } from '#lib/server/webhook-scheduler.ts';
import { handleShutdown } from '#lib/server/shutdown.ts';
import { i18n, negotiateLocale, resolveLocale } from '#lib/i18n/index.ts';
import { classifyCaught, loggablePath, newErrorId } from '#lib/log-core.ts';
import { log } from '#lib/server/log.ts';
import { compressResponse } from '#lib/server/compress.ts';
import { THEME_COOKIE, parseTheme, themeMetaHtml } from '#lib/theme.ts';
import { preloadAsset } from '#lib/preload.ts';

/**
 * Server start: arm the Web Push scheduler for timer phase ends (`push-scheduler.ts`) and the
 * accountability webhooks' minute check (`webhook-scheduler.ts`, Labs). Both read the DB in
 * the background — a database that isn't up yet only logs. A stopping server ends both
 * (`shutdown.ts`).
 */
export const init: ServerInit = () => {
	startPushScheduler();
	startWebhookScheduler();
	if (!dev && !building) handleShutdown();
};

/**
 * Every unexpected server error (an exception in a `load`, action, endpoint or hook, or
 * `error(5xx)`) is logged once as one JSON line on stderr and gets a short `errorId`, which the
 * error page shows so the operator can find the line. Expected 4xx (`error(404)`, a missing
 * page, invalid input) are not logged. Only method, pathname and the route id are logged —
 * never the query string, headers, cookies or the body (they may hold tokens or pairing codes).
 */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	const { status, report } = classifyCaught(kind, error);
	if (!report) return;
	const errorId = newErrorId();
	log.error('request failed', {
		errorId,
		method: event.request.method,
		path: loggablePath(event.url),
		route: event.route.id,
		status,
		err: error
	});
	return { errorId };
};

/**
 * Device auth for every request. The device token comes from `Authorization: Bearer` (Tauri
 * bootstrap, API clients) or the `libe_device` cookie (browsers, PWAs, the Tauri webview).
 * Without a valid, non-revoked device only the public routes (pairing, health, PWA shell)
 * are reachable: pages redirect to `/pair?next=…` (`/setup` while nothing is paired), API
 * routes answer 401 JSON.
 *
 * UI language (`locals.locale`, `<html lang>`): a paired device gets the `settings.language`
 * choice (`auto` → `Accept-Language`); requests without a device (pairing pages, public
 * assets) negotiate from `Accept-Language` only.
 *
 * Profile (`locals.profile`), daily goal (`locals.dailyGoalMin`) and streak rest days
 * (`locals.streakRestDays`): read in the same query as the language, for paired devices only —
 * public pages never see the owner's name.
 *
 * Appearance (R3): the `libe_theme` cookie (dark | light | auto, missing/invalid = dark) is read
 * for **every** document — public pages too — and written into `app.html` by `transformPageChunk`
 * (`data-theme` + the `theme-color`/`color-scheme` metas), so the first paint is right.
 *
 * Pages and data leave the server compressed (`server/compress.ts`).
 */
export const handle: Handle = async ({ event, resolve }) => {
	const { url, cookies, request } = event;
	const bearer = bearerToken(request.headers.get('authorization'));
	const cookieToken = cookies.get(DEVICE_COOKIE);
	const token = bearer ?? cookieToken ?? null;

	event.locals.device = null;
	// The settings row is read alongside the device lookup (one round trip instead of two in a
	// row); it is used only once the device turned out valid.
	const settings = token ? getRequestSettings() : null;
	settings?.catch(() => {}); // awaited below for a paired device only
	if (token) {
		const auth = await authenticate(token, !bearer);
		if (auth) {
			event.locals.device = auth.device;
			if (auth.renewCookie) setDeviceCookie(cookies, url, token);
		} else if (!bearer && cookieToken) {
			// Revoked or unknown — drop the cookie so we stop looking it up.
			clearDeviceCookie(cookies, url);
		}
	}

	const acceptLanguage = request.headers.get('accept-language');
	event.locals.profile = null;
	event.locals.dailyGoalMin = null;
	event.locals.streakRestDays = 0;
	if (event.locals.device) {
		const { language, profile, dailyGoalMin, streakRestDays } = await (settings ??
			getRequestSettings());
		event.locals.locale = resolveLocale(language, acceptLanguage);
		event.locals.profile = profile;
		event.locals.dailyGoalMin = dailyGoalMin;
		event.locals.streakRestDays = streakRestDays;
	} else {
		event.locals.locale = negotiateLocale(acceptLanguage);
	}

	const rawPathname = new URL(request.url).pathname;
	if (!event.locals.device && !isPublicRequest(url.pathname, rawPathname)) {
		if (isApiPath(url.pathname) || isRemoteCall(rawPathname)) {
			return json(
				{ ok: false, code: 'unauthorized', error: i18n(event.locals.locale).errors.notPaired },
				{ status: 401, headers: { 'cache-control': 'no-store' } }
			);
		}
		const target = (await countActiveDevices()) > 0 ? '/pair' : '/setup';
		redirect(303, pairRedirect(target, url.pathname, url.search));
	}

	const lang = event.locals.locale;
	const theme = parseTheme(event.cookies.get(THEME_COOKIE));
	const response = await resolve(event, {
		preload: preloadAsset,
		transformPageChunk: ({ html }) =>
			html
				.replace('%libe.theme-metas%', themeMetaHtml(theme))
				.replace('%libe.theme%', theme)
				.replace('%lang%', lang)
	});
	return event.isSubRequest ? response : compressResponse(request, response);
};
