/**
 * A diagram in a page: its source beside its drawing. `diagram` writes it
 * when the page is built. `defineExample` brings it alive in the browser: the
 * source is an editor, the drawing follows what is typed, and the divider
 * between them is dragged, or moved with the arrow keys, to give either more
 * room.
 *
 * ```ts
 * import "@hello10/diagrams/example.css";
 * import { defineExample } from "@hello10/diagrams/example";
 *
 * defineExample();
 * ```
 */
import { read } from "../reading.ts";
import { editorText, paintHighlights } from "./editor.ts";
import { PLAYGROUND, sourceHash } from "./share.ts";

export { editorText, paintHighlights } from "./editor.ts";
export { PLAYGROUND, sourceFromHash, sourceHash } from "./share.ts";

const DEBOUNCE_MS = 250;

/** Where the reader's choice of how wide the source is kept in the browser. */
const SPLIT_KEY = "dgrm-example-split";
const SPLIT_MIN = 20;
const SPLIT_MAX = 80;

/** How much of an example its source takes, as a percentage. Every example
 * on the page shares it, so moving one divider moves them all. */
function split(): number {
	const stored = Number(globalThis.localStorage?.getItem(SPLIT_KEY));
	return stored >= SPLIT_MIN && stored <= SPLIT_MAX ? stored : 40;
}

function showSplit(percent: number): void {
	document.documentElement.style.setProperty("--dgrm-split", String(percent));
	for (const divider of document.querySelectorAll("dgrm-example .divider")) {
		divider.setAttribute("aria-valuenow", String(percent));
	}
}

function setSplit(percent: number): void {
	const next = Math.round(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, percent)));
	globalThis.localStorage?.setItem(SPLIT_KEY, String(next));
	showSplit(next);
}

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
	setSplit(split() + step);
}

/**
 * Defines `<dgrm-example>`, which brings alive what `diagram` wrote. Called
 * by the page, so the definition is kept when the page is bundled: this
 * package says its modules have no side effects. Where there is no browser it
 * does nothing.
 */
export function defineExample(): void {
	if (!globalThis.customElements || customElements.get("dgrm-example")) return;
	customElements.define(
		"dgrm-example",
		class extends HTMLElement {
			#timer: ReturnType<typeof setTimeout> | undefined;
			#alive = false;

			connectedCallback(): void {
				const editor = this.querySelector<HTMLElement>(".editor");
				const divider = this.querySelector<HTMLElement>(".divider");
				const open = this.querySelector<HTMLAnchorElement>(".open");
				const problems = this.querySelector<HTMLElement>(".problems");
				const drawing = this.querySelector<HTMLElement>(".drawing");
				if (!editor || !divider || !open || !problems || !drawing) return;
				paintHighlights(editor);
				showSplit(split());
				if (this.#alive) return;
				this.#alive = true;

				editor.contentEditable = "plaintext-only";
				divider.tabIndex = 0;
				divider.setAttribute("aria-valuemin", String(SPLIT_MIN));
				divider.setAttribute("aria-valuemax", String(SPLIT_MAX));
				divider.addEventListener("pointerdown", onDividerDown);
				divider.addEventListener("keydown", onDividerKey);

				const redraw = (): void => {
					const source = editorText(editor);
					const reading = read(source);
					open.href = PLAYGROUND + sourceHash(source);
					problems.replaceChildren(
						...reading.problems.map(({ severity, line, message }) => {
							const item = document.createElement("li");
							item.className = severity;
							item.textContent = `${line}: ${message}`;
							return item;
						}),
					);
					// A source with nothing to draw leaves the last drawing in place.
					if (reading.svg !== undefined) drawing.innerHTML = reading.svg;
					drawing.classList.toggle("stale", reading.failed);
				};
				editor.addEventListener("input", () => {
					paintHighlights(editor);
					clearTimeout(this.#timer);
					this.#timer = setTimeout(redraw, DEBOUNCE_MS);
				});
			}

			disconnectedCallback(): void {
				clearTimeout(this.#timer);
			}
		},
	);
}
