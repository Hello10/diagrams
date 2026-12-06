import { parse, render } from "./api.ts";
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

/**
 * A diagram's source as what a page shows: its drawing, on its paper. A
 * drawing paints no background of its own, so it is given one here and
 * reads the same on a light page and a dark one. The drawing is never wider
 * than the page.
 *
 * It is what a docs site puts in place of a fenced `dgrm` block. A source
 * with errors throws, naming each with its line, so the build that draws it
 * fails.
 *
 * ```ts
 * diagram("flowchart TD\n  A --> B"); // '<figure class="dgrm" …><svg …'
 * ```
 */
export function diagram(source: string): string {
	const { svg, problems, failed } = read(source);
	if (failed || svg === undefined) {
		const found = problems.map(({ line, message }) => `${line}: ${message}`);
		throw new Error(
			`diagrams: the source does not draw\n${found.join("\n") || "it is empty"}`,
		);
	}
	return `<figure class="dgrm" style="margin:1rem 0;padding:1rem;border-radius:6px;background:${COLOR_BACKGROUND}">${svg.replace("<svg ", '<svg style="display:block;max-width:100%;height:auto;margin:0 auto" ')}</figure>`;
}
