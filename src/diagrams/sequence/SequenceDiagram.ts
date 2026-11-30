import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult, Token } from "../../types.ts";
import { sequenceHighlight } from "./sequenceHighlight.ts";
import { SequenceParser } from "./SequenceParser.ts";
import { SequenceRenderer } from "./SequenceRenderer.ts";
import type { SequenceDiagramAST } from "./sequenceTypes.ts";

export class SequenceDiagram extends Diagram<SequenceDiagramAST> {
	readonly type = "sequenceDiagram";
	readonly name = "Sequence Diagram";

	/** `sequenceDiagram`, as Mermaid's own detector reads it. The header may
	 * share its line with statements: `sequenceDiagram;A->>B: hi`. */
	detect(firstLine: string): boolean {
		return /^\s*sequenceDiagram(?![A-Za-z0-9_])/.test(firstLine);
	}

	/** The parser scans the source text; the shared token stream cannot
	 * carry this grammar. */
	parse(_tokens: Token[], source = ""): ParseResult<SequenceDiagramAST> {
		return new SequenceParser(source).parse();
	}

	render(ast: SequenceDiagramAST): string {
		return new SequenceRenderer(ast).render();
	}

	toPlaintext(ast: SequenceDiagramAST): string {
		return new SequenceRenderer(ast).toPlaintext();
	}

	override highlight(tokens: Token[], lines: string[]): HighlightRange[] {
		return sequenceHighlight(tokens, lines);
	}
}
