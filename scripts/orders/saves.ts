/**
 * World "saves": a Settings field that saves itself. Someone types, leaves the field and types
 * again while earlier saves and page refreshes are still on their way.
 *
 * Real: `createAutosave()` (`#lib/autosave.svelte.ts`) with its queue. Stand-ins: the form and
 * its one text field (a few events, no DOM), the server (it trims, like `parseDisplayName`),
 * and how the page binds the field: `value={name}` with `let name = $derived(profile.name)`,
 * so new page data writes the stored value into it (`ProfileEditor.svelte`).
 */
import { env } from './load.ts';
import { broken, implies, type Rule } from './math.ts';
import { settled } from './taps.ts';
import type { World } from './explore.ts';

const { createAutosave } = await import('#lib/autosave.svelte.ts');

export interface SavesState {
	/** The text in the field. */
	field: string;
	/** What the person typed since they last left the field (null = nothing). */
	typing: string | null;
	/** The field's text when the person last left it. */
	left: string;
	stored: string;
	/** An answer that came while someone was typing took the focus away. */
	interrupted: boolean;
	/** Saves on their way. */
	inFlight: number;
}

export const SAVES_RULES: Rule<SavesState>[] = [
	{
		id: 'saves.last',
		when: 'finally',
		says: '◇□ stored = trim(left)',
		means: 'The last thing entered is what gets saved, however slow the saves before it were.',
		holds: (s) => s.stored === s.left.trim()
	},
	{
		id: 'saves.one',
		when: 'always',
		says: '□ |inFlight| ≤ 1',
		means: 'Saves of one form never overlap, so an old one cannot overwrite a newer one.',
		holds: (s) => s.inFlight <= 1
	},
	{
		id: 'saves.focus',
		when: 'always',
		says: '□ ∀ a ∈ answers: typing(arrival(a)) ⇒ ¬blurs(a)',
		means: 'An answer that arrives while someone is typing leaves them in the field.',
		holds: (s) => !s.interrupted
	},
	{
		id: 'saves.typed',
		when: 'always',
		says: '□ (typing ≠ ∅ ⇒ field = typing)',
		means: 'Nothing takes away the text someone is typing.',
		holds: (s) => implies(s.typing !== null, () => s.field === s.typing)
	}
];

export interface SavesSetup {
	/** Texts typed one after another; the field is left after each. */
	texts: string[];
	/** The page refreshes once on its own (a timer event, another device). */
	refresh?: boolean;
	/** The person keeps their hands off while the page loads its data. */
	calm?: boolean;
}
export const nameOf = (s: SavesSetup) =>
	`type ${s.texts.map((t) => JSON.stringify(t)).join(', then ')}` +
	(s.refresh ? ' + a refresh' : '') +
	(s.calm ? ' + hands off while it loads' : '');

export const SAVES_SETUPS: SavesSetup[] = [
	{ texts: ['A'] },
	{ texts: ['A '] },
	{ texts: ['A', 'B'] },
	{ texts: ['A ', 'B '] },
	{ texts: ['A', ''] },
	{ texts: ['A', 'B', 'A'] },
	{ texts: ['A', 'B', 'C'] },
	{ texts: ['A', 'B'], calm: true },
	{ texts: ['A ', 'B '], calm: true },
	{ texts: ['A', 'B', 'A'], calm: true },
	{ texts: ['A'], refresh: true },
	{ texts: ['A', 'B'], refresh: true }
];

type Submit = ReturnType<typeof createAutosave>['enhance'];
interface Load {
	read: string | null;
	show: (stored: string | null) => void;
}

export function savesWorld(setup: SavesSetup): () => World {
	return () => {
		let field = '';
		let typing: string | null = null;
		let left = '';
		let stored = '';
		let typed = 0;
		let refreshed = !setup.refresh;
		/** The field's text at its last `change` (the browser fires one only for a new text). */
		let changed = '';
		let interrupted = false;
		const saves: { text: string; state: 'sent' | 'stored'; answer: () => void }[] = [];
		const loads: Load[] = [];
		let newest: Load | null = null;

		// A form with one text field, as far as the autosave looks at it.
		const on: Record<string, (e: unknown) => void> = {};
		const input = {
			tagName: 'INPUT',
			type: 'text',
			name: 'name',
			isConnected: true,
			selectionStart: 0,
			setSelectionRange: () => {},
			get value() {
				return field;
			},
			set value(text: string) {
				// A text set by a script is no change the browser tells anyone about.
				field = changed = text;
			},
			dispatchEvent: (e: Event) => on[e.type]({ target: input })
		};
		const form = {
			addEventListener: (type: string, listener: (e: unknown) => void) => (on[type] = listener),
			removeEventListener: () => {},
			requestSubmit: () => void submit()
		};
		const RealFormData = globalThis.FormData;
		globalThis.FormData = class extends RealFormData {
			constructor() {
				super();
				this.set('name', field);
			}
		} as typeof FormData;
		const change = () => {
			if (field === changed) return;
			changed = field;
			on.change({ target: input });
		};
		const leave = () => {
			typing = null;
			left = field;
			change();
			on.focusout({ target: input });
		};

		env.refreshAll = async () => {
			const fresh = await new Promise<string | null>((show) => {
				newest = { read: null, show };
				loads.push(newest);
			});
			if (fresh === null) return;
			input.value = fresh;
			save.keep(); // its `$effect` on the page's data
		};

		const save = createAutosave();
		save.form(form as unknown as HTMLFormElement);

		async function submit(): Promise<void> {
			const text = field;
			const callback = (save.enhance as Submit)({
				formData: new FormData()
			} as never) as unknown as (o: unknown) => Promise<void>;
			await new Promise<void>((answer) => saves.push({ text, state: 'sent', answer }));
			const during = typing;
			await callback({
				result: { type: 'success' },
				update: async (o: { refreshAll?: boolean }) => {
					if (o.refreshAll ?? true) await env.refreshAll();
					// Kit resets the focus after an answer: a focused field is left.
					if (typing === null) return;
					if (typing === during) interrupted = true;
					leave();
				}
			});
		}

		const state = (): SavesState => ({
			field,
			typing,
			left,
			stored,
			interrupted,
			inFlight: saves.length
		});

		return {
			enabled() {
				const events: string[] = [];
				const handsOff = setup.calm && loads.length > 0;
				if (typing !== null && !handsOff) events.push('leave the field');
				if (typing === null && !handsOff && typed < setup.texts.length)
					events.push(`type ${JSON.stringify(setup.texts[typed])}`);
				if (!refreshed) events.push('page refreshes on its own');
				saves.forEach((s, i) =>
					events.push(s.state === 'sent' ? `save ${i} is stored` : `answer ${i} arrives`)
				);
				loads.forEach((l, i) => events.push(`load ${i} ${l.read === null ? 'reads' : 'arrives'}`));
				return events;
			},
			async step(event) {
				const i = Number(event.match(/ (\d+) /)?.[1]);
				if (event.startsWith('type')) {
					field = typing = setup.texts[typed++];
					on.input({ target: input });
				} else if (event === 'leave the field') {
					leave();
				} else if (event.startsWith('page')) {
					refreshed = true;
					void env.refreshAll();
				} else if (event.startsWith('save')) {
					stored = saves[i].text.trim();
					saves[i].state = 'stored';
				} else if (event.startsWith('answer')) saves.splice(i, 1)[0].answer();
				else if (loads[i].read === null) loads[i].read = stored;
				else {
					const [load] = loads.splice(i, 1);
					load.show(load === newest ? load.read : null);
				}
				await settled();
			},
			broken: () => broken(SAVES_RULES, 'always', state()),
			brokenAtEnd: () => broken(SAVES_RULES, 'finally', state()),
			close: () => {
				globalThis.FormData = RealFormData;
			}
		};
	};
}
