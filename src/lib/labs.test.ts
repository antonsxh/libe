import { expect, test } from 'bun:test';
import { LAB_FEATURES, isLabFeature, parseLabsForm, toLabs } from './labs.ts';

test('toLabs keeps known labs in their order and drops removed ones', () => {
	expect(toLabs(['old-lab', 'webhooks', 'webhooks'])).toEqual(['webhooks']);
	expect(toLabs(null)).toEqual([]);
	expect(isLabFeature('webhooks')).toBe(true);
	expect(isLabFeature('nope')).toBe(false);
});

test('parseLabsForm: a checked switch (`on`) turns its lab on, other fields are ignored', () => {
	const form = (entries: Record<string, string>) => new URLSearchParams(entries);
	expect(parseLabsForm(form({ webhooks: 'on', 'old-lab': 'on' }))).toEqual(['webhooks']);
	expect(parseLabsForm(form({ webhooks: 'yes' }))).toEqual([]);
	expect(parseLabsForm(form({}))).toEqual([]);
	expect(LAB_FEATURES).toContain('webhooks');
});
