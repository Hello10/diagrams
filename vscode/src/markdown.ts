import {
	diagramFence,
	type FencedDiagram,
	fencedDiagrams,
	type HighlightRange,
	highlight,
	type ParseError,
} from "../../src/index.ts";
import { read } from "../../src/reading.ts";
import { DRAWING_STYLE } from "./look.ts";

/** A place in a fenced diagram's source, as a place in its document. */
function place(
	fence: FencedDiagram,
	line: number,
	col: number,
): { line: number; col: number } {
	return {
		line: fence.line + line - 1,
		col: col + (fence.indents[line - 1] ?? 0),
	};
}

/** The errors and warnings of every diagram in a Markdown document. */
export function markdownProblems(markdown: string): ParseError[] {
	return fencedDiagrams(markdown).flatMap((fence) =>
		read(fence.source, fence.type).problems.map((problem) => ({
			...problem,
			...place(fence, problem.line, problem.col),
		})),
	);
}

/** The highlighting of every diagram in a Markdown document. */
export function markdownHighlight(markdown: string): HighlightRange[] {
	return fencedDiagrams(markdown).flatMap((fence) =>
		highlight(fence.source, fence.type).map(({ line, col, endCol, kind }) => {
			const at = place(fence, line, col);
			return { ...at, endCol: endCol + at.col - col, kind };
		}),
	);
}

/** As much of markdown-it as drawing a fenced block takes. */
type Token = { info: string; content: string; map: [number, number] | null };
type FenceRule = (
	tokens: Token[],
	index: number,
	options: unknown,
	env: unknown,
	self: { renderAttrs(token: Token): string },
) => string;
export type MarkdownIt = {
	renderer: { rules: { fence?: FenceRule } };
	utils: { escapeHtml(text: string): string };
};

/**
 * Draw each fenced diagram of a Markdown preview in place of its source.
 * Problems are listed above the drawing, by their line in the document. A
 * block with nothing to draw keeps its source, under its problems.
 */
export function extendMarkdownIt(md: MarkdownIt): MarkdownIt {
	const plain = md.renderer.rules.fence;
	if (!plain) return md;
	md.renderer.rules.fence = (tokens, index, options, env, self) => {
		const token = tokens[index];
		const fence = token && diagramFence(token.info);
		if (!token || !fence) return plain(tokens, index, options, env, self);

		// markdown-it ends the source with a line break the document's own
		// reading (`fencedDiagrams`) leaves off; without it both count lines alike.
		const reading = read(token.content.replace(/\n$/, ""), fence.type);
		// The fence is on the line before its source's first.
		const fenceLine = (token.map?.[0] ?? 0) + 1;
		const problems = reading.problems
			.map(({ severity, line, message }) => {
				const text = md.utils.escapeHtml(`${fenceLine + line}: ${message}`);
				return `<li class="${severity}">${text}</li>`;
			})
			.join("");
		const list = `<style>${DRAWING_STYLE}</style><ul class="dgrm-problems">${problems}</ul>`;
		if (reading.svg === undefined) {
			return `<div class="dgrm">${list}</div>\n${plain(tokens, index, options, env, self)}`;
		}
		const stale = reading.failed ? " stale" : "";
		// The token's attributes are what the preview scrolls to.
		return `<div${self.renderAttrs(token)}><div class="dgrm">${list}<div class="dgrm-drawing${stale}">${reading.svg}</div></div></div>\n`;
	};
	return md;
}
