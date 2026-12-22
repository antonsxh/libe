/**
 * Real bugs the checker found that are not fixed yet. A finding here doesn't fail the run, but
 * only this rule in these setups is excused; anything else it breaks still fails. Fixed one?
 * The run says so ("not found any more"): delete its entry, and the rule guards the fix.
 */
export interface Known {
	id: string;
	rule: string;
	/** Matches the names of the setups it may show up in. */
	where: RegExp;
	/** What a person sees, and why it happens. */
	story: string;
	/**
	 * Depends on something the checker doesn't steer (the order in which one statement locks its
	 * rows, i.e. the query plan): not finding it doesn't mean it is fixed.
	 */
	elusive?: true;
}

export const KNOWN: readonly Known[] = [
	{
		id: 'arrow-after-refused-move',
		rule: 'taps.place',
		where: /move d .*, then down a \+ request 0 may be refused/,
		story:
			'↓ passes a row that was only there because of a move the server then refuses: the page shows the row at its old place until the answer, though the server moves it by one. Only the display, and only after a refusal; guessing here would move rows twice in the common case.'
	}
];
