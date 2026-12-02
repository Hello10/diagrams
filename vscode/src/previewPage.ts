import { randomBytes } from "node:crypto";

import type { Reading } from "./reading.ts";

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

const STYLE = `
body { margin: 0; padding: 16px; background: #fff; color: #1f2328; }
#problems { list-style: none; margin: 0 0 12px; padding: 0; font-family: var(--vscode-editor-font-family); font-size: 12px; }
#problems:empty { display: none; }
#problems .error { color: #b42318; }
#problems .warning { color: #9a6700; }
#drawing svg { max-width: 100%; height: auto; cursor: zoom-in; }
#drawing.full svg { max-width: none; cursor: zoom-out; }
#drawing.stale { opacity: 0.4; }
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
<body>
<ul id="problems"></ul>
<div id="drawing"></div>
<script nonce="${nonce}">(${show.toString()})()</script>
</body>
</html>`;
}
