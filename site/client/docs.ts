import { read } from "../../src/reading.ts";
import { editorText, paintHighlights } from "./editorHighlight.ts";
import { sourceHash } from "./share.ts";

/** Each example on a page is drawn when the page is built. Here its source
 * becomes an editor, and the drawing follows what is typed. */

const DEBOUNCE_MS = 250;

function listProblems(list: HTMLElement, reading: ReturnType<typeof read>) {
	list.replaceChildren(
		...reading.problems.map(({ severity, line, message }) => {
			const item = document.createElement("li");
			item.className = severity;
			item.textContent = `${line}: ${message}`;
			return item;
		}),
	);
}

for (const example of document.querySelectorAll<HTMLElement>(".example")) {
	const editor = example.querySelector<HTMLElement>(".editor");
	const drawing = example.querySelector<HTMLElement>(".drawing");
	const problems = example.querySelector<HTMLElement>(".problems");
	if (!editor || !drawing || !problems) continue;
	const type = example.dataset.type;

	const open = document.createElement("a");
	open.className = "open";
	open.textContent = "Open in playground";
	const link = () => {
		open.href = `/playground${sourceHash(editorText(editor))}`;
	};
	link();
	example.querySelector(".example-source")?.append(open);

	paintHighlights(editor, type);
	let timer: ReturnType<typeof setTimeout> | undefined;
	editor.addEventListener("input", () => {
		paintHighlights(editor, type);
		clearTimeout(timer);
		timer = setTimeout(() => {
			const reading = read(editorText(editor), type);
			if (reading.svg !== undefined) drawing.innerHTML = reading.svg;
			drawing.classList.toggle("stale", reading.failed);
			listProblems(problems, reading);
			link();
		}, DEBOUNCE_MS);
	});
}
