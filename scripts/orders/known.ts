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
	},
	{
		id: 'autosave-drops-text',
		rule: 'saves.last',
		where: /then (?!.*hands off)/,
		story:
			'Text typed while a save runs is lost if the field is left while the answer is being applied: `createAutosave` sets `edited = false` when the answer arrives, so `commit()` ignores the change.'
	},
	{
		id: 'refresh-overwrites-typing',
		rule: 'saves.typed',
		where: /then |a refresh/,
		story:
			'New page data writes the stored value into a field someone is typing in (`value={…}` of a `$derived` that follows the data).'
	},
	{
		id: 'deleted-occurrence-returns',
		rule: 'server.serial',
		where: /open Plan ∥ (delete the repeating task|stop repeating)/,
		story: 'See `occurrence-returns`.'
	},
	{
		id: 'occurrence-returns',
		rule: 'server.repeat',
		where: /open Plan ∥ (delete the repeating task|stop repeating)/,
		story:
			'`ensureOccurrences` reads the series, then inserts what is missing, without a lock. A delete or "Stop repeating" in between is undone: the occurrence is back for good.'
	},
	{
		id: 'logged-time-deleted',
		rule: 'server.time',
		where: /delete b/,
		story:
			'`deleteTaskGuarded` looks for logged time first and deletes in a second transaction: time logged (or a timer started) in between goes without the question.'
	},
	{
		id: 'insert-for-deleted-task',
		rule: 'server.works',
		where: /start b ∥ delete b|delete b ∥ log b/,
		story:
			'The task is deleted between the check that it exists and the insert of its session: a foreign key error (500) instead of "task not found".'
	},
	{
		id: 'orphaned-pomodoro',
		rule: 'server.pomodoro',
		where: /start a pomodoro on b ∥ check b/,
		story:
			'Without an active timer `lockActive` has no rows to lock, and it reads the run and the session in two statements. A pomodoro started between them is seen as a plain session: the session ends, the run stays and is stuck.'
	},
	{
		id: 'orphaned-pomodoro-serial',
		rule: 'server.serial',
		where: /start a pomodoro on b ∥ check b/,
		story: 'See `orphaned-pomodoro`.'
	},
	{
		id: 'move-lost',
		rule: 'server.serial',
		where: /move c up ∥ (move c up|drop c before a)/,
		story:
			'`moveTask` and `moveTaskTo` read the list outside the transaction that writes it: of two moves at once, one is lost.'
	},
	{
		id: 'move-deadlock',
		rule: 'server.works',
		where: /move c up ∥ drop c before a/,
		elusive: true,
		story:
			'Two renumberings lock the same rows in different orders: Postgres ends one with a deadlock error (500).'
	},
	{
		id: 'old-timer-shown',
		rule: 'server.shown',
		where: /start|switch|stop|pause|check|skip|read|connects|complete|discard/,
		story:
			'The stream stamps a snapshot with the time it is sent, not the time it was read. One read before a change and sent after it looks newest, and every page shows the old timer until the next event.'
	}
];
