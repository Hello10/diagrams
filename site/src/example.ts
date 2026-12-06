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

/** Where the reader's choice of how wide the source is kept in the browser. */
const SPLIT_KEY = "dgrm-example-split";
const SPLIT_MIN = 20;
const SPLIT_MAX = 80;

function storedSplit(): number {
	const stored = Number(globalThis.localStorage?.getItem(SPLIT_KEY));
	return stored >= SPLIT_MIN && stored <= SPLIT_MAX ? stored : 40;
}

/** How much of an example its source takes, as a percentage. Every example
 * on the site shares it, so moving one divider moves them all. */
const split = signal(storedSplit());

function setSplit(percent: number): void {
	split.value = Math.round(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, percent)));
	globalThis.localStorage?.setItem(SPLIT_KEY, String(split.value));
}

/** Drag the divider, or move it with the arrow keys when it has focus. */
function onDividerDown(event: PointerEvent): void {
	const divider = event.currentTarget as HTMLElement;
	const example = divider.parentElement;
	if (!example) return;
	event.preventDefault();
	divider.setPointerCapture(event.pointerId);
	divider.classList.add("dragging");
	const move = (moved: PointerEvent): void => {
		const { left, width } = example.getBoundingClientRect();
		setSplit(((moved.clientX - left) / width) * 100);
	};
	const up = (): void => {
		divider.classList.remove("dragging");
		divider.removeEventListener("pointermove", move);
		divider.removeEventListener("pointerup", up);
		divider.removeEventListener("pointercancel", up);
	};
	divider.addEventListener("pointermove", move);
	divider.addEventListener("pointerup", up);
	divider.addEventListener("pointercancel", up);
}

function onDividerKey(event: KeyboardEvent): void {
	const step = { ArrowLeft: -2, ArrowRight: 2 }[event.key];
	if (step === undefined) return;
	event.preventDefault();
	setSplit(split.value + step);
}

/**
 * A diagram in a page of the docs: its source beside its drawing. It is drawn
 * when the site is built. In the page its source is an editor, and the
 * drawing follows what is typed. The divider between them is dragged, or moved
 * with the arrow keys, to give either more room.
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

		return h`<figure class="example" style=${() => `--split: ${split.value}`}><div class="example-source"><div class="editor" contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-multiline="true" aria-label="Diagram source" @input=${onInput}>${source.value}</div><a class="open" href=${() => `/playground${sourceHash(text.value)}`}>Open in playground</a></div><div class="divider" role="separator" aria-orientation="vertical" aria-label="Width of the source" aria-valuemin=${SPLIT_MIN} aria-valuemax=${SPLIT_MAX} aria-valuenow=${() => split.value} tabindex="0" @pointerdown=${onDividerDown} @keydown=${onDividerKey}></div><div class="example-result"><ul class="problems">${() =>
			reading.value.problems.map(
				({ severity, line, message }) =>
					h`<li class=${severity}>${`${line}: ${message}`}</li>`,
			)}</ul><div class=${() => (reading.value.failed ? "drawing stale" : "drawing")}>${() => raw(drawing.value)}</div></div></figure>`;
	});
}
