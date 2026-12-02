/**
 * Settings → Labs (#48): experimental features that are off until turned on and may change or
 * be removed. Pure, client-safe. The choice is global (`settings.labs`, the enabled keys);
 * a key that is no longer in {@link LAB_FEATURES} is dropped when read, so removing a lab
 * needs no migration.
 */
export const LAB_FEATURES = ['webhooks'] as const;
export type LabFeature = (typeof LAB_FEATURES)[number];

export function isLabFeature(value: unknown): value is LabFeature {
	return typeof value === 'string' && (LAB_FEATURES as readonly string[]).includes(value);
}

/** The known, enabled labs of a stored value, in {@link LAB_FEATURES} order. */
export function toLabs(raw: readonly unknown[] | null | undefined): LabFeature[] {
	const set = new Set(raw ?? []);
	return LAB_FEATURES.filter((key) => set.has(key));
}

/**
 * The Labs form: one switch per feature (`name` = the key, checked = `on`). Fields that are
 * not a lab are ignored — an old form never turns on something it didn't show.
 */
export function parseLabsForm(form: { get(name: string): unknown }): LabFeature[] {
	return LAB_FEATURES.filter((key) => form.get(key) === 'on');
}
