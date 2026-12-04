import { parse, render } from "./api.ts";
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

/** `type` is the diagram type, where the place the source sits in gives it. */
export function read(source: string, type?: string): Reading {
	const result = parse(source, type);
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
