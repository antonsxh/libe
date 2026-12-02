import { describe, expect, test } from 'bun:test';
import { TASK_NOTES_MAX, validateTaskEdit } from './task-edit.ts';
import { TASK_DURATION_MAX_MIN, TASK_TITLE_MAX } from './task-form.ts';

const Q = '3f0f6c2e-8f0a-4b8e-9c55-0a1b2c3d4e5f';
const ok = { title: ' Write report ', quest: Q, duration: '45', description: ' Notes\nline 2 ' };

describe('validateTaskEdit', () => {
	test('trims and normalises a valid edit', () => {
		expect(validateTaskEdit(ok)).toEqual({
			ok: true,
			value: { title: 'Write report', questId: Q, durationMin: 45, description: 'Notes\nline 2' }
		});
	});
	test('Other, empty duration and no notes', () => {
		expect(validateTaskEdit({ title: 'x', quest: 'other', duration: null })).toEqual({
			ok: true,
			value: { title: 'x', questId: null, durationMin: null, description: '' }
		});
		const num = validateTaskEdit({ ...ok, duration: 30 });
		expect(num.ok && num.value.durationMin).toBe(30);
	});
	test('title is required and bounded', () => {
		expect(validateTaskEdit({ ...ok, title: '   ' })).toEqual({
			ok: false,
			errors: { title: 'taskTitleRequired' }
		});
		const r = validateTaskEdit({ ...ok, title: 'a'.repeat(TASK_TITLE_MAX + 1) });
		expect(!r.ok && r.errors.title).toBe('taskTitleTooLong');
	});
	test('duration boundaries', () => {
		for (const d of [0, -5, 1.5, 'abc', TASK_DURATION_MAX_MIN + 1, {}]) {
			const r = validateTaskEdit({ ...ok, duration: d });
			expect(!r.ok && r.errors.duration).toBe('taskDurationInvalid');
		}
		expect(validateTaskEdit({ ...ok, duration: TASK_DURATION_MAX_MIN }).ok).toBe(true);
	});
	test('quest must be a uuid or "other"', () => {
		for (const q of ['', 'nope', undefined, 7]) {
			const r = validateTaskEdit({ ...ok, quest: q });
			expect(!r.ok && r.errors.quest).toBe('pickQuest');
		}
	});
	test('notes length cap and type', () => {
		expect(validateTaskEdit({ ...ok, description: 'a'.repeat(TASK_NOTES_MAX) }).ok).toBe(true);
		const r = validateTaskEdit({ ...ok, description: 'a'.repeat(TASK_NOTES_MAX + 1) });
		expect(!r.ok && r.errors.description).toBe('taskNotesTooLong');
		const bad = validateTaskEdit({ ...ok, description: 5 });
		expect(!bad.ok && bad.errors.description).toBe('invalidBody');
	});
	test('non-object bodies report every field', () => {
		const r = validateTaskEdit(null);
		expect(!r.ok && Object.keys(r.errors).sort()).toEqual(['quest', 'title']);
	});
});
