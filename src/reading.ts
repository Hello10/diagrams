import { parse, render } from "./api.ts";
import { PLAYGROUND, sourceHash } from "./example/share.ts";
import { COLOR_BACKGROUND } from "./style.ts";
import type { ParseError } from "./types.ts";

/** One reading of a document: what the preview draws and what the editor
 * underlines. */
export type Reading = {
	/** The drawing. Absent when the source gave nothing to draw. */
	svg?: string;
	problems: ParseError[];
	/** The source has errors, so the drawing is of what could be read. */
	failed: boolean;
};

export function read(source: string): Reading {
	const result = parse(source);
	const problems = result.ok ? (result.warnings ?? []) : result.errors;
	const ast = result.ok ? result.ast : result.partialAst;
	try {
		return { svg: ast && render(ast), problems, failed: !result.ok };
	} catch (error) {
		// Part of a diagram need not draw. A whole one that does not is a fault.
		if (!result.ok) return { problems, failed: true };
		const fault: ParseError = {
			message: String(error),
			line: 1,
			col: 1,
			severity: "error",
		};
		return { problems: [...problems, fault], failed: true };
	}
}

const escape = (text: string): string =>
	text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

/**
 * A diagram's source as what a page shows: its drawing, on its own paper so
 * it reads the same on a light page and a dark one, and never wider than the
 * page.
 *
 * With `example` in `info`, it is the source beside the drawing, for a page
 * about the source itself. That is laid out by
 * `@hello10/diagrams/example.css`, and with `defineExample`, from
 * `@hello10/diagrams/example`, the source is an editor in the page and the
 * drawing follows what is typed.
 *
 * It is what a docs site puts in place of a fenced `dgrm` block, where `info`
 * is what follows `dgrm` on the block's first line. A source with errors
 * throws, naming each with its line, so the build that draws it fails.
 *
 * ```ts
 * diagram("flowchart TD\n  A --> B"); // '<figure class="dgrm" …><svg …'
 * diagram("flowchart TD\n  A --> B", "example"); // '<dgrm-example>…'
 * ```
 */
export function diagram(source: string, info = ""): string {
	const { svg, problems, failed } = read(source);
	if (failed || svg === undefined) {
		const found = problems.map(({ line, message }) => `${line}: ${message}`);
		throw new Error(
			`diagrams: the source does not draw\n${found.join("\n") || "it is empty"}`,
		);
	}
	if (!info.split(/\s+/).includes("example")) {
		return `<figure class="dgrm" style="margin:1rem 0;padding:1rem;border-radius:6px;background:${COLOR_BACKGROUND}">${svg.replace("<svg ", '<svg style="display:block;max-width:100%;height:auto" ')}</figure>`;
	}
	return `<dgrm-example><figure class="example"><div class="example-source"><div class="editor" spellcheck="false" role="textbox" aria-multiline="true" aria-label="Diagram source">${escape(source)}</div><a class="open" href="${escape(PLAYGROUND + sourceHash(source))}">Open in playground</a></div><div class="divider" role="separator" aria-orientation="vertical" aria-label="Width of the source"></div><div class="example-result"><ul class="problems"></ul><div class="drawing">${svg}</div></div></figure></dgrm-example>`;
}
