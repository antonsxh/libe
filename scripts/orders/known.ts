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
		id: 'added-row-twice',
		rule: 'taps.once',
		where: /\badd [xy]\b/,
		story:
			'A refresh that reads the list after an add was stored, but before its answer is back, shows the new row twice: the stored one and the optimistic one (`tmp-…`). Until the answer arrives.'
	},
	{
		id: 'arrow-applied-twice',
		rule: 'taps.place',
		where: /\b(up|down) [a-d]\b/,
		story:
			'The same moment with ↑/↓: the data already contains the move and the overlay moves the row once more (`reorder` is relative). Until the next data.'
	},
	{
		id: 'unchecked-row-jumps',
		rule: 'taps.place',
		where: /\buncheck a\b/,
		story:
			'Home gets its done rows last; unchecking one leaves it below the open rows (`place` keeps its index), and it jumps to its real place when the data arrives.'
	}
];
