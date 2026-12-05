import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { SequenceParser } from "./SequenceParser.ts";
import { SequenceRenderer } from "./SequenceRenderer.ts";
import type { SequenceAST } from "./sequenceTypes.ts";

export class SequenceDiagram extends Diagram<SequenceAST> {
	readonly type = "sequence";
	readonly name = "Sequence";

	/** `sequence`, or `sequenceDiagram` as Mermaid has it. The header may
	 * share its line with statements: `sequence;A->>B: hi`. */
	detect(firstLine: string): boolean {
		return opensWith(firstLine, "sequence", "sequenceDiagram");
	}

	parse(source: string): ParseResult<SequenceAST> {
		return new SequenceParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new SequenceParser(source).highlight();
	}

	render(ast: SequenceAST): string {
		return new SequenceRenderer(ast).render();
	}

	toPlaintext(ast: SequenceAST): string {
		return new SequenceRenderer(ast).toPlaintext();
	}
}
