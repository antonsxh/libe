/**
 * The words the rules are written in. A rule is a formula: `says` is how a person reads it,
 * `holds` is the same formula as code, built from the quantifiers below so the two can be
 * compared symbol by symbol. `always` rules (□) hold in every state of every order, `finally`
 * rules (◇□) once nothing is left to happen.
 */

/** ∀ x ∈ xs: p(x) */
export const forall = <T>(xs: Iterable<T>, p: (x: T) => boolean): boolean => {
	for (const x of xs) if (!p(x)) return false;
	return true;
};
/** ∃ x ∈ xs: p(x) */
export const exists = <T>(xs: Iterable<T>, p: (x: T) => boolean): boolean =>
	!forall(xs, (x) => !p(x));
/** p ⇒ q */
export const implies = (p: boolean, q: () => boolean): boolean => !p || q();
/** p ⇔ q */
export const iff = (p: boolean, q: boolean): boolean => p === q;
/** |{ x ∈ xs : p(x) }| */
export const count = <T>(xs: Iterable<T>, p: (x: T) => boolean = () => true): number => {
	let n = 0;
	for (const x of xs) if (p(x)) n++;
	return n;
};
/** a = b, by value */
export const same = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

/** One string per value: object keys sorted, so equal values read equal. */
export function canon(value: unknown): string {
	return JSON.stringify(value, (_, v) =>
		v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
			? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
			: v
	);
}

/** Sym(xs): every order of xs. */
export function orders<T>(xs: readonly T[]): T[][] {
	if (xs.length < 2) return [xs.slice()];
	return xs.flatMap((x, i) =>
		orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])
	);
}

export interface Rule<S> {
	id: string;
	when: 'always' | 'finally';
	/** The formula. */
	says: string;
	/** What it means for the person using libe. */
	means: string;
	holds: (state: S) => boolean;
}

/** The ids of the rules `state` breaks. */
export const broken = <S>(rules: readonly Rule<S>[], when: Rule<S>['when'], state: S): string[] =>
	rules.filter((r) => r.when === when && !r.holds(state)).map((r) => r.id);
