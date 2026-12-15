/**
 * A diagram in a page: its source beside its drawing. `diagram` writes it
 * when the page is built. `defineExample` brings it alive in the browser: the
 * source is an editor, the drawing follows what is typed, and the divider
 * between them is dragged, or moved with the arrow keys, to give either more
 * room. The drawing starts fitted to its pane, and is zoomed from the buttons
 * in the pane's corner or with ⌘ or Ctrl and a scroll.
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

/** The sizes the buttons show a drawing at: 1 is fitted to its pane. */
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4];

/**
 * Gives a drawing its zoom: buttons in the corner of its pane, and ⌘ or Ctrl
 * with a scroll. A drawing larger than its pane is dragged to move over it.
 * Returns what is called when the drawing is drawn again.
 */
function zoomable(result: HTMLElement, drawing: HTMLElement): () => void {
	let zoom = 1;

	const button = (label: string, text: string): HTMLButtonElement => {
		const made = document.createElement("button");
		made.type = "button";
		made.title = label;
		made.setAttribute("aria-label", label);
		made.textContent = text;
		return made;
	};
	const out = button("Zoom out", "−");
	const fit = button("Fit to the pane", "100%");
	const into = button("Zoom in", "+");
	const tools = document.createElement("div");
	tools.className = "example-zoom";
	tools.setAttribute("role", "group");
	tools.setAttribute("aria-label", "Zoom");
	tools.append(out, fit, into);
	const corner = document.createElement("div");
	corner.className = "example-zoom-corner";
	corner.append(tools);
	result.prepend(corner);

	/** The drawing's own width, which it is never fitted wider than. */
	const measure = (): void => {
		const width = drawing.querySelector("svg")?.viewBox.baseVal.width;
		if (width) drawing.style.setProperty("--dgrm-natural", String(width));
	};

	const show = (to: number): void => {
		const next = Math.min(ZOOMS.at(-1) ?? 1, Math.max(ZOOMS[0] ?? 1, to));
		if (next === zoom) return;
		const middle = {
			x: (result.scrollLeft + result.clientWidth / 2) / result.scrollWidth,
			y: (result.scrollTop + result.clientHeight / 2) / result.scrollHeight,
		};
		// The pane keeps the height it has fitted, and scrolls within it.
		if (zoom === 1) result.style.maxHeight = `${result.offsetHeight}px`;
		zoom = next;
		if (zoom === 1) result.style.maxHeight = "";
		drawing.classList.toggle("zoomed", zoom !== 1);
		drawing.classList.toggle("movable", zoom > 1);
		drawing.style.setProperty("--dgrm-zoom", String(zoom));
		fit.textContent = `${Math.round(zoom * 100)}%`;
		out.disabled = zoom === ZOOMS[0];
		into.disabled = zoom === ZOOMS.at(-1);
		result.scrollLeft = middle.x * result.scrollWidth - result.clientWidth / 2;
		result.scrollTop = middle.y * result.scrollHeight - result.clientHeight / 2;
	};
	const step = (by: 1 | -1): void => {
		const steps = by > 0 ? ZOOMS : [...ZOOMS].reverse();
		show(
			steps.find((to) => (by > 0 ? to > zoom + 0.001 : to < zoom - 0.001)) ??
				zoom,
		);
	};

	out.addEventListener("click", () => step(-1));
	fit.addEventListener("click", () => show(1));
	into.addEventListener("click", () => step(1));
	result.addEventListener(
		"wheel",
		(event) => {
			// A page that hides the buttons has no zoom.
			if (!(event.ctrlKey || event.metaKey) || !tools.offsetParent) return;
			event.preventDefault();
			show(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
		},
		{ passive: false },
	);
	drawing.addEventListener("pointerdown", (down) => {
		if (zoom <= 1 || down.button !== 0 || down.pointerType !== "mouse") return;
		down.preventDefault();
		drawing.setPointerCapture(down.pointerId);
		const from = {
			x: down.clientX + result.scrollLeft,
			y: down.clientY + result.scrollTop,
		};
		const move = (moved: PointerEvent): void => {
			result.scrollLeft = from.x - moved.clientX;
			result.scrollTop = from.y - moved.clientY;
		};
		const up = (): void => {
			drawing.removeEventListener("pointermove", move);
			drawing.removeEventListener("pointerup", up);
			drawing.removeEventListener("pointercancel", up);
		};
		drawing.addEventListener("pointermove", move);
		drawing.addEventListener("pointerup", up);
		drawing.addEventListener("pointercancel", up);
	});

	measure();
	return measure;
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
				const result = drawing.parentElement;
				const drawn = result ? zoomable(result, drawing) : undefined;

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
					if (reading.svg !== undefined) {
						drawing.innerHTML = reading.svg;
						drawn?.();
					}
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
