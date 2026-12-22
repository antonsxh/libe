/**
 * Autosave for Settings forms (AB1): `createAutosave()` in a component, then
 * `<form method="POST" action=… use:enhance={save.enhance} {@attach save.form}>`.
 *
 * - Every `change` saves (radios, checkboxes, switches, selects); text and number fields fire
 *   `change` on blur, and Enter commits them too (no implicit submit, no second save of the
 *   same values). `save.now()` saves after a programmatic change (an emoji suggestion).
 * - Saves go through the form action (server rules, progressive enhancement); a rejected value
 *   comes back as the action's `form` and the field shows the inline error — nothing is saved.
 * - Entered text stays in its field until the save that carries it has answered: older page
 *   data arriving meanwhile doesn't replace it, and an answer that arrives while someone is
 *   typing is applied once they leave the field.
 * - The page-wide {@link SaveIndicator} (context) shows "Saving…" / "Saved" quietly.
 */
import { getContext, setContext, tick, untrack } from 'svelte';
import type { SubmitFunction } from '$app/forms';
import { page } from '$app/state';
import { SaveQueue, formSignature, isCommitField } from '#lib/autosave.ts';

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** "Saving…" / "Saved" for a page (the Settings pane title, the sheets). */
export class SaveIndicator {
	state = $state<SaveState>('idle');
	#pending = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;

	start() {
		this.#pending++;
		clearTimeout(this.#timer);
		this.state = 'saving';
	}

	finish(ok: boolean) {
		this.#pending = Math.max(0, this.#pending - 1);
		if (this.#pending > 0) return;
		this.state = ok ? 'saved' : 'failed';
		clearTimeout(this.#timer);
		// "Saved" fades after a moment; an error stays with its field.
		if (ok) this.#timer = setTimeout(() => (this.state = 'idle'), 2000);
	}
}

const KEY = Symbol('save-indicator');

export function provideSaveIndicator(): SaveIndicator {
	return setContext(KEY, new SaveIndicator());
}

export function useSaveIndicator(): SaveIndicator | undefined {
	return getContext<SaveIndicator | undefined>(KEY);
}

type Options = {
	/** A change that should not save yet (e.g. "Custom duration…" before a duration). */
	skip?: (target: EventTarget | null) => boolean;
	/** After the answer was applied (the page data is fresh). */
	onresult?: (ok: boolean) => void;
};

export function createAutosave(options: Options = {}) {
	const indicator = useSaveIndicator();
	const queue = new SaveQueue();
	let el: HTMLFormElement | null = null;
	/** Values of the last save (or of the form as loaded): Enter + blur save once. */
	let last = '';
	/** Answers being applied: the page data reloads and SvelteKit resets the focus. */
	let applying = 0;
	/** Something was entered since the last answer began to apply (scripts fire no `input`). */
	let edited = false;
	/** The field with text nobody has committed yet. */
	let typing: HTMLInputElement | null = null;
	/** Entered texts whose save hasn't answered yet. */
	const entered = new Map<HTMLInputElement, { text: string; caret: number | null }>();
	let restoring = false;
	/** Applies an answer that arrived while someone was typing. */
	let waiting: (() => Promise<void>) | null = null;
	/** Something was stored that the page's data doesn't show yet. */
	let unseen = false;

	/** New page data was rendered: put back the entered texts it replaced. */
	function keep() {
		restoring = true;
		for (const [field, { text, caret }] of entered) {
			if (!field.isConnected || field.value === text) continue;
			field.value = text;
			if (field === typing && caret !== null) field.setSelectionRange(caret, caret);
			// The component's state follows the field.
			field.dispatchEvent(new Event('input', { bubbles: true }));
		}
		restoring = false;
	}
	$effect(() => {
		void page.data;
		untrack(keep);
	});

	function now() {
		if (!el) return;
		if (formSignature(new FormData(el)) === last) return;
		if (queue.request()) el.requestSubmit();
	}

	/**
	 * A commit by the user. Applying an answer can write the server's version of a value into the
	 * focused field ("  Anton " → "Anton") and then blurs it, which fires `change`: not an edit.
	 */
	function commit() {
		if (applying === 0 || edited) typed();
	}

	/** Typing is over: save what is new, and apply the answer that waited for it. */
	function typed() {
		typing = null;
		now();
		if (queue.busy) return;
		entered.clear();
		const apply = waiting;
		waiting = null;
		void apply?.();
	}

	const enhance: SubmitFunction = ({ formData }) => {
		queue.started();
		last = formSignature(formData);
		waiting = null; // this save's answer brings its data, too
		indicator?.start();
		return async ({ result, update }) => {
			if (result.type === 'success') unseen = true;
			if (queue.settle() === 'resubmit' && el) {
				indicator?.finish(true);
				last = '';
				el.requestSubmit();
				return;
			}
			if (result.type === 'redirect') {
				indicator?.finish(true);
				await update();
				return;
			}
			const ok = result.type === 'success';
			const apply = async () => {
				applying++;
				edited = false;
				entered.clear();
				const refreshAll = unseen;
				unseen = false;
				try {
					await update({ reset: false, refreshAll });
					await tick();
				} finally {
					applying--;
				}
				// What the server stored is saved — unless the user entered something meanwhile.
				if (el && !edited) last = formSignature(new FormData(el));
				options.onresult?.(ok);
			};
			// Applying it now would take the text and the focus away from someone typing.
			if (typing) waiting = apply;
			else await apply();
			indicator?.finish(ok);
		};
	};

	/** Attachment for the `<form>`. */
	const form = (node: HTMLFormElement) => {
		el = node;
		last = formSignature(new FormData(node));
		const onchange = (e: Event) => {
			if (!options.skip?.(e.target)) commit();
		};
		const oninput = (e: Event) => {
			if (restoring) return;
			edited = true;
			if (!isCommitField(e.target)) return;
			typing = e.target;
			entered.set(typing, { text: typing.value, caret: typing.selectionStart });
		};
		const onfocusout = (e: FocusEvent) => {
			// Usually `change` came first; text that `keep` put back fires none.
			if (typing && e.target === typing) typed();
		};
		const onkeydown = (e: KeyboardEvent) => {
			if (e.key !== 'Enter' || !isCommitField(e.target)) return;
			e.preventDefault();
			commit();
		};
		node.addEventListener('change', onchange);
		node.addEventListener('input', oninput);
		node.addEventListener('focusout', onfocusout);
		node.addEventListener('keydown', onkeydown);
		return () => {
			node.removeEventListener('change', onchange);
			node.removeEventListener('input', oninput);
			node.removeEventListener('focusout', onfocusout);
			node.removeEventListener('keydown', onkeydown);
			if (el === node) el = null;
			// A sheet closed while someone was typing: the page still shows what was saved.
			void waiting?.();
			waiting = null;
		};
	};

	return {
		enhance,
		form,
		keep,
		now,
		get busy() {
			return queue.busy;
		}
	};
}
