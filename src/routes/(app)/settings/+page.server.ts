import { fail, redirect } from '@sveltejs/kit';
import { parseDeviceName } from '#lib/auth.ts';
import { isUuid } from '#lib/ids.ts';
import { clearDeviceCookie } from '#lib/server/auth.ts';
import { listDevices, renameDevice, revokeDevice } from '#lib/server/devices.ts';
import { updatePomodoroSettings } from '#lib/server/timer.ts';
import { SERVER_VERSION } from '#lib/server/version.ts';
import { parsePomodoroSettings } from '#lib/timer.ts';
import {
	getLanguageSetting,
	pomodoroSettingsFailure,
	saveDailyGoal,
	saveLanguageSetting,
	saveProfile,
	saveStreakRestDays
} from '#lib/server/settings.ts';
import { normalizeDisplayName, parseAvatarColor, parseAvatarEmoji } from '#lib/profile.ts';
import { parseDailyGoal } from '#lib/daily-goal.ts';
import { parseRestDays } from '#lib/streak.ts';
import { i18n, isLanguageSetting, type ErrorCode } from '#lib/i18n/index.ts';
import {
	addFeed,
	deleteFeed,
	listFeeds,
	refreshFeedById,
	updateFeed
} from '#lib/server/calendar-feeds.ts';
import {
	DEFAULT_CALENDAR_COLOR,
	parseCalendarColor,
	parseCalendarName
} from '#lib/calendar-feeds.ts';
import { parseLabsForm } from '#lib/labs.ts';
import { parseWebhookEvents, parseWebhookName } from '#lib/webhooks.ts';
import {
	addWebhook,
	deleteWebhook,
	getLabs,
	listWebhooks,
	rotateWebhookSecret,
	saveLabs,
	sendTestWebhook,
	updateWebhook
} from '#lib/server/webhooks.ts';
import { kickWebhooks } from '#lib/server/webhook-scheduler.ts';
import { THEME_COOKIE, THEME_MAX_AGE_S, isTheme, parseTheme } from '#lib/theme.ts';
import type { Actions, PageServerLoad } from './$types';

export const load = (async ({ cookies, locals, url }) => ({
	devices: await listDevices(),
	/** Subscribed calendars (#46). */
	calendars: await listFeeds(),
	/** Settings → Labs (#48): the experimental features turned on, and the webhooks. */
	labs: await getLabs(),
	webhooks: await listWebhooks(),
	currentId: locals.device!.id,
	now: Date.now(),
	/** `?pair` (avatar menu "Pair new device") opens the pairing dialog. */
	pairOpen: url.searchParams.has('pair'),
	/** Shown next to the desktop app's update track. */
	serverVersion: SERVER_VERSION,
	/** Stored UI language choice (`auto` | `en` | `de`); `locale` (layout) is the effective one. */
	language: await getLanguageSetting(),
	/** This device's appearance (R3) — the `libe_theme` cookie the hooks render from. */
	theme: parseTheme(cookies.get(THEME_COOKIE))
})) satisfies PageServerLoad;

export const actions = {
	rename: async ({ request, locals }) => {
		const form = await request.formData();
		const id = form.get('id');
		const name = parseDeviceName(form.get('name'));
		const t = i18n(locals.locale);
		if (!isUuid(id))
			return fail(400, { intent: 'rename' as const, id: null, error: t.errors.unknownDevice });
		if (!name.ok) return fail(400, { intent: 'rename' as const, id, error: t.errors[name.error] });
		if (!(await renameDevice(id, name.value)))
			return fail(404, { intent: 'rename' as const, id, error: t.errors.unknownDevice });
		return { intent: 'rename' as const, id };
	},

	/** Revoke a device. Revoking this device signs it out. */
	revoke: async ({ request, locals, cookies, url }) => {
		const form = await request.formData();
		const id = form.get('id');
		if (!isUuid(id))
			return fail(400, {
				intent: 'revoke' as const,
				error: i18n(locals.locale).errors.unknownDevice
			});
		await revokeDevice(id);
		if (id === locals.device!.id) {
			clearDeviceCookie(cookies, url);
			// `signedOut`: the desktop app tells "you signed out" from "revoked elsewhere".
			redirect(303, '/pair?signedOut=1');
		}
		return { intent: 'revoke' as const };
	},

	/**
	 * Profile (Settings → Profile): display name (blank = no name), avatar colour and the
	 * optional avatar emoji (style `initials` or a blank emoji = initials), for every device.
	 * `locals.profile` is updated too, so a no-JS submit renders the new avatar.
	 */
	profile: async ({ request, locals }) => {
		const form = await request.formData();
		const values = {
			displayName: String(form.get('displayName') ?? ''),
			avatarColor: String(form.get('avatarColor') ?? ''),
			avatarStyle: String(form.get('avatarStyle') ?? ''),
			avatarEmoji: String(form.get('avatarEmoji') ?? '')
		};
		const t = i18n(locals.locale);
		const name = normalizeDisplayName(values.displayName);
		const color = parseAvatarColor(values.avatarColor);
		const emoji = parseAvatarEmoji(values.avatarStyle, values.avatarEmoji);
		if (!name.ok || !color.ok || !emoji.ok)
			return fail(400, {
				intent: 'profile' as const,
				values,
				errors: {
					displayName: name.ok ? undefined : t.errors[name.error],
					avatarColor: color.ok ? undefined : t.errors[color.error],
					avatarEmoji: emoji.ok ? undefined : t.errors[emoji.error]
				}
			});
		const profile = { displayName: name.value, avatarColor: color.value, avatarEmoji: emoji.value };
		await saveProfile(profile);
		locals.profile = profile;
		return { intent: 'profile' as const, saved: true };
	},

	/**
	 * Daily goal (Settings → Daily goal): `preset` = `off` | preset minutes | `custom` with
	 * `hours` + `minutes`. `locals.dailyGoalMin` is updated so a no-JS submit shows the ring.
	 */
	goal: async ({ request, locals }) => {
		const form = await request.formData();
		const values = {
			preset: String(form.get('preset') ?? ''),
			hours: String(form.get('hours') ?? ''),
			minutes: String(form.get('minutes') ?? '')
		};
		const goal = parseDailyGoal(values);
		if (!goal.ok)
			return fail(400, {
				intent: 'goal' as const,
				values,
				error: i18n(locals.locale).errors[goal.error]
			});
		await saveDailyGoal(goal.value);
		locals.dailyGoalMin = goal.value;
		return { intent: 'goal' as const, saved: true };
	},

	/**
	 * Streak rest days (Settings → Streak): the checked `restDay` boxes (`0` = Monday …
	 * `6` = Sunday), at most six. Rejected input is echoed. `locals.streakRestDays` is updated
	 * so a no-JS submit renders the new streak.
	 */
	streak: async ({ request, locals }) => {
		const values = (await request.formData()).getAll('restDay').map(String);
		const parsed = parseRestDays(values);
		if (!parsed.ok)
			return fail(400, {
				intent: 'streak' as const,
				values,
				error: i18n(locals.locale).errors[parsed.error]
			});
		await saveStreakRestDays(parsed.value);
		locals.streakRestDays = parsed.value;
		return { intent: 'streak' as const, saved: true };
	},

	/** UI language for every device: `auto` (each browser's `Accept-Language`), `en`, `de`. */
	language: async ({ request, locals }) => {
		const language = (await request.formData()).get('language');
		if (!isLanguageSetting(language))
			return fail(400, {
				intent: 'language' as const,
				error: i18n(locals.locale).errors.languageInvalid
			});
		await saveLanguageSetting(language);
		return { intent: 'language' as const, saved: true };
	},

	/**
	 * Appearance (R3): `auto` | `light` | `dark` for **this device only** — a cookie the hooks
	 * render `data-theme` and the theme metas from. `httpOnly: false` (the client may read it),
	 * `Secure` follows the request protocol like the device cookie (`server/auth.ts`).
	 */
	appearance: async ({ request, locals, cookies, url }) => {
		const theme = (await request.formData()).get('theme');
		if (!isTheme(theme))
			return fail(400, {
				intent: 'appearance' as const,
				error: i18n(locals.locale).errors.themeInvalid
			});
		cookies.set(THEME_COOKIE, theme, {
			path: '/',
			httpOnly: false,
			maxAge: THEME_MAX_AGE_S,
			sameSite: 'lax',
			secure: url.protocol === 'https:'
		});
		return { intent: 'appearance' as const, saved: true, theme };
	},

	/**
	 * Subscribe to a calendar (#46): `url`, optional `name` (blank = the feed's own name),
	 * `color`. The feed is fetched first — nothing is stored unless it answers with a calendar.
	 */
	addCalendar: async ({ request, locals }) => {
		const form = await request.formData();
		const values = {
			url: String(form.get('url') ?? ''),
			name: String(form.get('name') ?? ''),
			color: String(form.get('color') ?? DEFAULT_CALENDAR_COLOR)
		};
		const t = i18n(locals.locale);
		const name = values.name.trim() ? parseCalendarName(values.name) : null;
		const color = parseCalendarColor(values.color);
		const failure = (error: ErrorCode) =>
			fail(400, { intent: 'addCalendar' as const, values, error: t.errors[error] });
		if (name && !name.ok) return failure(name.error);
		if (!color.ok) return failure(color.error);
		const added = await addFeed({ url: values.url, name: name?.value ?? null, color: color.value });
		if (!added.ok)
			return fail(400, { intent: 'addCalendar' as const, values, error: t.errors[added.error] });
		return { intent: 'addCalendar' as const, saved: true, id: added.id };
	},

	/** A subscription's name, colour and `enabled` switch (autosave). */
	updateCalendar: async ({ request, locals }) => {
		const form = await request.formData();
		const id = form.get('id');
		const t = i18n(locals.locale);
		if (!isUuid(id))
			return fail(400, {
				intent: 'updateCalendar' as const,
				id: null,
				error: t.errors.calendarUnknown
			});
		const name = parseCalendarName(form.get('name'));
		const color = parseCalendarColor(form.get('color'));
		const failure = (error: ErrorCode) =>
			fail(400, { intent: 'updateCalendar' as const, id, error: t.errors[error] });
		if (!name.ok) return failure(name.error);
		if (!color.ok) return failure(color.error);
		const enabled = form.get('enabled') === 'on';
		if (!(await updateFeed(id, { name: name.value, color: color.value, enabled })))
			return fail(404, { intent: 'updateCalendar' as const, id, error: t.errors.calendarUnknown });
		return { intent: 'updateCalendar' as const, id, saved: true };
	},

	/** Fetch a subscription now ("Update now"); a failure is stored on the row and returned. */
	refreshCalendar: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		const t = i18n(locals.locale);
		if (!isUuid(id))
			return fail(404, {
				intent: 'refreshCalendar' as const,
				id: null,
				error: t.errors.calendarUnknown
			});
		const result = await refreshFeedById(id);
		if (!result.found)
			return fail(404, {
				intent: 'refreshCalendar' as const,
				id: null,
				error: t.errors.calendarUnknown
			});
		if (result.error)
			return fail(502, { intent: 'refreshCalendar' as const, id, error: t.errors[result.error] });
		return { intent: 'refreshCalendar' as const, id, saved: true };
	},

	deleteCalendar: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (!isUuid(id) || !(await deleteFeed(id)))
			return fail(404, {
				intent: 'deleteCalendar' as const,
				error: i18n(locals.locale).errors.calendarUnknown
			});
		return { intent: 'deleteCalendar' as const };
	},

	/** Settings → Labs (#48): one switch per experimental feature (autosave). */
	labs: async ({ request }) => {
		await saveLabs(parseLabsForm(await request.formData()));
		kickWebhooks();
		return { intent: 'labs' as const, saved: true };
	},

	/**
	 * Add an accountability webhook (Labs): `url`, optional `name` (blank = the host), the
	 * checked `event`s. The URL is checked (https, a public host) before anything is stored.
	 */
	addWebhook: async ({ request, locals }) => {
		const form = await request.formData();
		const t = i18n(locals.locale);
		const raw = String(form.get('name') ?? '');
		const name = raw.trim() ? parseWebhookName(raw) : null;
		const events = parseWebhookEvents(form.getAll('event'));
		const failure = (error: ErrorCode) =>
			fail(400, { intent: 'addWebhook' as const, id: null, error: t.errors[error] });
		if (name && !name.ok) return failure(name.error);
		if (!events.ok) return failure(events.error);
		const added = await addWebhook({
			url: form.get('url'),
			name: name?.value ?? null,
			events: events.value
		});
		if (!added.ok) return failure(added.error);
		kickWebhooks();
		return { intent: 'addWebhook' as const, saved: true, id: added.id };
	},

	/** A webhook's name, URL, reviews and switch (autosave). */
	updateWebhook: async ({ request, locals }) => {
		const form = await request.formData();
		const id = form.get('id');
		const t = i18n(locals.locale);
		const failure = (status: number, error: ErrorCode) =>
			fail(status, {
				intent: 'updateWebhook' as const,
				id: isUuid(id) ? id : null,
				error: t.errors[error]
			});
		if (!isUuid(id)) return failure(404, 'webhookUnknown');
		const name = parseWebhookName(form.get('name'));
		const events = parseWebhookEvents(form.getAll('event'));
		if (!name.ok) return failure(400, name.error);
		if (!events.ok) return failure(400, events.error);
		const updated = await updateWebhook(id, {
			name: name.value,
			url: form.get('url'),
			events: events.value,
			enabled: form.get('enabled') === 'on'
		});
		if (!updated.ok)
			return updated.error === 'unknown'
				? failure(404, 'webhookUnknown')
				: failure(400, updated.error);
		kickWebhooks();
		return { intent: 'updateWebhook' as const, id, saved: true };
	},

	/** A new signing secret for a webhook. */
	rotateWebhookSecret: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (!isUuid(id) || !(await rotateWebhookSecret(id)))
			return fail(404, {
				intent: 'rotateWebhookSecret' as const,
				id: null,
				error: i18n(locals.locale).errors.webhookUnknown
			});
		return { intent: 'rotateWebhookSecret' as const, id, saved: true };
	},

	/** "Send test": today's review so far, sent now; the answer's status comes back. */
	testWebhook: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		const t = i18n(locals.locale);
		const unknown = () =>
			fail(404, {
				intent: 'testWebhook' as const,
				id: null,
				error: t.errors.webhookUnknown,
				status: null
			});
		if (!isUuid(id)) return unknown();
		const result = await sendTestWebhook(id);
		if (!result) return unknown();
		if (!result.ok)
			return fail(502, {
				intent: 'testWebhook' as const,
				id,
				error: t.errors[result.error],
				status: result.status || null
			});
		return { intent: 'testWebhook' as const, id, error: null, status: result.status };
	},

	deleteWebhook: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (!isUuid(id) || !(await deleteWebhook(id)))
			return fail(404, {
				intent: 'deleteWebhook' as const,
				error: i18n(locals.locale).errors.webhookUnknown
			});
		return { intent: 'deleteWebhook' as const };
	},

	/** Pomodoro settings (same dialog as the Focus screen's gear). */
	settings: async ({ request, locals }) => {
		const values = Object.fromEntries(await request.formData());
		const parsed = parsePomodoroSettings(values);
		if (!parsed.ok) return fail(400, pomodoroSettingsFailure(values, parsed.errors, locals.locale));
		await updatePomodoroSettings(parsed.value);
		return { intent: 'settings' as const, saved: true };
	}
} satisfies Actions;
