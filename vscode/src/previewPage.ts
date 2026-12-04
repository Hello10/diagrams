import { randomBytes } from "node:crypto";

import type { Reading } from "../../src/reading.ts";
import { DRAWING_STYLE } from "./look.ts";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

/** What runs inside the preview. It is written into the page as text, so it
 * uses nothing from outside itself. */
function show(): void {
	const drawing = document.getElementById("drawing") as HTMLElement;
	const problems = document.getElementById("problems") as HTMLElement;

	window.addEventListener("message", ({ data }: MessageEvent<Reading>) => {
		// With nothing new to draw, the last drawing stays, dimmed.
		if (data.svg !== undefined) drawing.innerHTML = data.svg;
		drawing.classList.toggle("stale", data.failed);
		problems.replaceChildren(
			...data.problems.map((problem) => {
				const item = document.createElement("li");
				item.className = problem.severity;
				item.textContent = `${problem.line}:${problem.col} ${problem.message}`;
				return item;
			}),
		);
	});
	// A drawing wider than the pane is fitted to it. A click shows it full size.
	drawing.addEventListener("click", () => drawing.classList.toggle("full"));

	acquireVsCodeApi().postMessage("ready");
}

const STYLE = `${DRAWING_STYLE}
body.dgrm { margin: 0; }
#drawing svg { cursor: zoom-in; }
#drawing.full svg { max-width: none; cursor: zoom-out; }
`;

/** The preview's page. `source` is where the editor serves the page's own
 * files from, which the page's content policy has to name. */
export function previewPage(source: string): string {
	const nonce = randomBytes(16).toString("base64");
	const policy = [
		"default-src 'none'",
		`img-src ${source} https: data:`,
		"style-src 'unsafe-inline'",
		`script-src 'nonce-${nonce}'`,
	].join("; ");
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<style>${STYLE}</style>
</head>
<body class="dgrm">
<ul id="problems" class="dgrm-problems"></ul>
<div id="drawing" class="dgrm-drawing"></div>
<script nonce="${nonce}">(${show.toString()})()</script>
</body>
</html>`;
}
