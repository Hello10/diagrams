import type { Diagram } from "./Diagram.ts";
// Explicit registration of built-in diagram types.
import { ClassDiagram } from "./diagrams/class/index.ts";
import { FileTreeDiagram } from "./diagrams/filetree/index.ts";
import { FlowchartDiagram } from "./diagrams/flowchart/index.ts";
import { GitGraphDiagram } from "./diagrams/gitgraph/index.ts";
import { JourneyDiagram } from "./diagrams/journey/index.ts";
import { SankeyDiagram } from "./diagrams/sankey/index.ts";
import { SequenceDiagram } from "./diagrams/sequence/index.ts";
import { StateDiagram } from "./diagrams/state/index.ts";
import { StoryDiagram } from "./diagrams/story/index.ts";
import { UiDiagram } from "./diagrams/ui/index.ts";
import { XyChartDiagram } from "./diagrams/xychart/index.ts";
import {
	readDocumentSettings,
	withThemeVariablesWritten,
} from "./documentSettings.ts";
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
registerDiagram(new FileTreeDiagram());

/**
 * Parse a plaintext diagram source string into a JSON AST.
 *
 * The first non-trivial line is used to detect the diagram type, unless
 * `type` gives it: the place a source sits in may say what it holds, as a
 * `story` fence in a Markdown document does.
 * Returns a ParseResult — never throws.
 */
export function parse<AST extends DiagramAST = DiagramAST>(
	original: string,
	type?: string,
): ParseResult<AST> {
	const settings = readDocumentSettings(original);
	const source = settings.body;
	const firstLine = getFirstMeaningfulLine(source);
	if (!firstLine) {
		return {
			ok: false,
			errors: [
				{ message: "Empty diagram source", line: 1, col: 1, severity: "error" },
			],
		};
	}

	const diagram = diagramOf(firstLine, type);
	if (!diagram) {
		return {
			ok: false,
			errors: [
				{
					message:
						type === undefined
							? `Unknown diagram type. First line: "${firstLine}"`
							: `Unknown diagram type "${type}"`,
					line: 1,
					col: 1,
					severity: "error",
				},
			],
		};
	}

	const result = diagram.parse(source) as ParseResult<AST>;
	const ast = result.ok ? result.ast : result.partialAst;
	// A front-matter title names the diagram unless the diagram names itself.
	if (ast && settings.title && !ast.title) ast.title = settings.title;
	if (ast && settings.themeVariables) {
		ast.themeVariables = settings.themeVariables;
	}
	if (settings.warnings.length === 0) return result;
	return result.ok
		? {
				...result,
				warnings: [...settings.warnings, ...(result.warnings ?? [])],
			}
		: { ...result, errors: [...settings.warnings, ...result.errors] };
}

/**
 * Classify a source string for syntax highlighting: spans of source text with
 * a kind, in order and never overlapping. Editor-neutral, and works on
 * half-typed source: each diagram highlights from the same reading it parses
 * with. Never throws. A source of no known type gets no spans. `type` is as
 * for `parse`.
 */
export function highlight(source: string, type?: string): HighlightSpan[] {
	const { body, block } = readDocumentSettings(source);
	const firstLine = getFirstMeaningfulLine(body);
	const diagram = firstLine ? diagramOf(firstLine, type) : undefined;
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
	return withThemeVariables([options?.themeVariables, ast.themeVariables], () =>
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
	return withThemeVariablesWritten(
		diagram.toPlaintext(ast),
		ast.themeVariables,
	);
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** The diagram a source is: the type it is said to be, or the one its
 * first line picks. */
function diagramOf(firstLine: string, type?: string): Diagram | undefined {
	return type === undefined ? detectDiagram(firstLine) : getDiagram(type);
}

function getFirstMeaningfulLine(source: string): string | undefined {
	for (const line of source.split("\n")) {
		const trimmed = line.trim();
		if (trimmed === "" || trimmed.startsWith("%%")) continue;
		return trimmed;
	}
	return undefined;
}
