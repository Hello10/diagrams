import {
	computed,
	define,
	html,
	onCleanup,
	onMount,
	signal,
	raw,
} from "@diso.io/hype";

import { read } from "../../src/reading.ts";
import { editorText, paintHighlights } from "./client/editorHighlight.ts";
import { sourceHash } from "./client/share.ts";

// Under another name so the formatter leaves the template exactly as written:
// the editor's text and the empty list of problems must have no space around them.
const h = html;

const DEBOUNCE_MS = 250;

/**
 * A diagram in a page of the docs: its source beside its drawing. It is drawn
 * when the site is built. In the page its source is an editor, and the
 * drawing follows what is typed.
 *
 * ```html
 * <dgrm-example source="flowchart TD&#10;  A --> B"></dgrm-example>
 * ```
 *
 * Called by the site, so the definition is kept when the site is bundled:
 * this package says its modules have no side effects.
 */
export function defineExample(): void {
	define("dgrm-example", { props: { source: "" } }, ({ source }, host) => {
		const text = signal(source.value);
		const reading = computed(() => read(text.value));
		// A source with nothing to draw leaves the last drawing in place.
		let last = "";
		const drawing = computed(() => {
			last = reading.value.svg ?? last;
			return last;
		});

		let timer: ReturnType<typeof setTimeout> | undefined;
		const onInput = (event: Event): void => {
			const editor = event.currentTarget as HTMLElement;
			paintHighlights(editor);
			clearTimeout(timer);
			timer = setTimeout(() => {
				text.value = editorText(editor);
			}, DEBOUNCE_MS);
		};
		onMount(() => {
			const editor = host.querySelector<HTMLElement>(".editor");
			if (editor) paintHighlights(editor);
			onCleanup(() => clearTimeout(timer));
		});

		return h`<figure class="example"><div class="example-source"><div class="editor" contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-multiline="true" aria-label="Diagram source" @input=${onInput}>${source.value}</div><a class="open" href=${() => `/playground${sourceHash(text.value)}`}>Open in playground</a></div><div class="example-result"><ul class="problems">${() =>
			reading.value.problems.map(
				({ severity, line, message }) =>
					h`<li class=${severity}>${`${line}: ${message}`}</li>`,
			)}</ul><div class=${() => (reading.value.failed ? "drawing stale" : "drawing")}>${() => raw(drawing.value)}</div></div></figure>`;
	});
}
