// Explicit registration of built-in diagram types.
import { ClassDiagram } from "./diagrams/class/index.ts";
import { FlowchartDiagram } from "./diagrams/flowchart/index.ts";
import { GitGraphDiagram } from "./diagrams/gitgraph/index.ts";
import { JourneyDiagram } from "./diagrams/journey/index.ts";
import { SankeyDiagram } from "./diagrams/sankey/index.ts";
import { SequenceDiagram } from "./diagrams/sequence/index.ts";
import { StateDiagram } from "./diagrams/state/index.ts";
import { StoryDiagram } from "./diagrams/story/index.ts";
import { UiDiagram } from "./diagrams/ui/index.ts";
import { XyChartDiagram } from "./diagrams/xychart/index.ts";
import { type HighlightSpan, highlightSpans } from "./highlight.ts";
import { detectDiagram, getDiagram, registerDiagram } from "./registry.ts";
import { withThemeVariables } from "./style.ts";
import type { DiagramAST, ParseResult, RenderOptions } from "./types.ts";

registerDiagram(new FlowchartDiagram());
registerDiagram(new SequenceDiagram());
registerDiagram(new StateDiagram());
registerDiagram(new ClassDiagram());
registerDiagram(new UiDiagram());
registerDiagram(new GitGraphDiagram());
registerDiagram(new XyChartDiagram());
registerDiagram(new SankeyDiagram());
registerDiagram(new JourneyDiagram());
registerDiagram(new StoryDiagram());

/**
 * Parse a plaintext diagram source string into a JSON AST.
 *
 * The first non-trivial line is used to detect the diagram type.
 * Returns a ParseResult — never throws.
 */
export function parse<AST extends DiagramAST = DiagramAST>(
	original: string,
): ParseResult<AST> {
	const { body, title } = splitFrontMatter(original);
	const source = body;
	const firstLine = getFirstMeaningfulLine(source);
	if (!firstLine) {
		return {
			ok: false,
			errors: [
				{ message: "Empty diagram source", line: 1, col: 1, severity: "error" },
			],
		};
	}

	const diagram = detectDiagram(firstLine);
	if (!diagram) {
		return {
			ok: false,
			errors: [
				{
					message: `Unknown diagram type. First line: "${firstLine}"`,
					line: 1,
					col: 1,
					severity: "error",
				},
			],
		};
	}

	const result = diagram.parse(source) as ParseResult<AST>;
	// A front-matter title names the diagram unless the diagram names itself.
	if (title && result.ok && !result.ast.title) result.ast.title = title;
	return result;
}

/**
 * Classify a source string for syntax highlighting: spans of source text with
 * a kind, in order and never overlapping. Editor-neutral, and works on
 * half-typed source: each diagram highlights from the same reading it parses
 * with. Never throws. A source of no known type gets no spans.
 */
export function highlight(source: string): HighlightSpan[] {
	const { body, block } = splitFrontMatter(source);
	const firstLine = getFirstMeaningfulLine(body);
	const diagram = firstLine ? detectDiagram(firstLine) : undefined;
	if (!diagram) return [];
	const ranges = diagram.highlight(body);
	// Front matter is settings, not diagram: one directive.
	const lines = block === undefined ? [] : source.slice(0, block).split("\n");
	lines.forEach((text, index) => {
		const col = text.length - text.trimStart().length + 1;
		if (text.trim()) {
			ranges.push({
				line: index + 1,
				col,
				endCol: text.trimEnd().length + 1,
				kind: "directive",
			});
		}
	});
	return highlightSpans(source, ranges);
}

/**
 * Render a parsed diagram AST to an SVG string.
 */
export function render(ast: DiagramAST, options?: RenderOptions): string {
	const diagram = getDiagram(ast.type);
	if (!diagram) {
		throw new Error(
			`No renderer registered for diagram type "${ast.type}". ` +
				`Ensure the diagram type is registered with registerDiagram() before rendering.`,
		);
	}
	return withThemeVariables(options?.themeVariables, () =>
		diagram.render(ast, options),
	);
}

/**
 * Convert a parsed diagram AST to a JSON string.
 */
export function toJSON(ast: DiagramAST): string {
	return JSON.stringify(ast, null, 2);
}

/**
 * Parse a JSON string back into a DiagramAST.
 * The returned object is typed as DiagramAST; cast to the specific type if needed.
 */
export function fromJSON(json: string): DiagramAST {
	return JSON.parse(json) as DiagramAST;
}

/**
 * Convert a parsed diagram AST back to canonical plaintext.
 */
export function toPlaintext(ast: DiagramAST): string {
	const diagram = getDiagram(ast.type);
	if (!diagram) {
		throw new Error(
			`No toPlaintext implementation registered for diagram type "${ast.type}".`,
		);
	}
	return diagram.toPlaintext(ast);
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** Mermaid front matter: a `---` block before the diagram, holding a
 * `title` and `config`. The title is kept; the config is settings for
 * Mermaid's own renderer. The block is blanked, not removed, so every line
 * of the diagram keeps its number. */
function splitFrontMatter(source: string): {
	body: string;
	title?: string;
	/** Where the block ends in the source, when there is one. */
	block?: number;
} {
	const m =
		/^(\s*)---[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*---[ \t]*(?=\r?\n|$)/.exec(
			source,
		);
	if (!m) return { body: source };
	const titleLine = /^[ \t]*title[ \t]*:[ \t]*(.*)$/m.exec(m[2] ?? "");
	const raw = titleLine?.[1]?.trim();
	const title = raw && /^(".*"|'.*')$/.test(raw) ? raw.slice(1, -1) : raw;
	const body = m[0].replace(/[^\n]/g, " ") + source.slice(m[0].length);
	return { body, title: title || undefined, block: m[0].length };
}

function getFirstMeaningfulLine(source: string): string | undefined {
	for (const line of source.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "" || trimmed.startsWith("%%")) continue;
		return trimmed;
	}
	return undefined;
}
