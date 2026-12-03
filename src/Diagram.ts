import type { RenderDiagnostics } from "./diagnostics.ts";
import type { HighlightRange } from "./highlight.ts";
import type { DiagramAST, ParseResult, RenderOptions } from "./types.ts";

/** True when a source's first line opens with one of `headers`: the
 * header alone, or followed by a space or a `;` and more. Case matters, as
 * it does to Mermaid. */
export function opensWith(firstLine: string, ...headers: string[]): boolean {
	const head = firstLine.trim().split(/[\s;]+/)[0];
	return head !== undefined && headers.includes(head);
}

/**
 * Abstract base class for all diagram types.
 *
 * Each diagram subclass holds its registry metadata (`type`, `name`), a
 * `detect()` predicate that matches the opening line of its plaintext form,
 * and the operations the package surfaces: `parse` (source → AST),
 * `highlight` (source → what each stretch of it is), `render` (AST → SVG),
 * and `toPlaintext` (AST → canonical source). `parse` and `highlight` must
 * come from one reading of the source, so they cannot disagree.
 *
 * Register concrete subclasses with `registerDiagram(new XDiagram())`.
 */
export abstract class Diagram<AST extends DiagramAST = DiagramAST> {
	/** Registry key. Must match the opening keyword in plaintext
	 * (e.g. "ui", "sequenceDiagram", "flowchart"). */
	abstract readonly type: string;

	/** Human-readable label (e.g. "UI", "Sequence Diagram"). */
	abstract readonly name: string;

	/** True if the given first non-trivial line indicates this diagram type. */
	abstract detect(firstLine: string): boolean;

	/** Read diagram source into a typed AST. Never throws: every problem
	 * surfaces in the ParseResult. */
	abstract parse(source: string): ParseResult<AST>;

	/** Render the AST to an SVG string. */
	abstract render(ast: AST, options?: RenderOptions): string;

	/** Convert the AST back to canonical plaintext. Used for display, editing,
	 * and round-trip validation. */
	abstract toPlaintext(ast: AST): string;

	/** What each stretch of the source is, for syntax highlighting: the
	 * same reading `parse` makes. Runs on source that may be half-typed, and
	 * never throws. Later ranges win where they overlap. */
	abstract highlight(source: string): HighlightRange[];

	/** What `render` draws, as geometry, for the overlap check every
	 * fixture runs through (see `diagnostics.ts`). */
	diagnostics?(ast: AST): RenderDiagnostics;
}
