import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import { tokenHighlight } from "../../tokenHighlight.ts";
import type { ParseResult } from "../../types.ts";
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

	parse(source: string): ParseResult<SequenceDiagramAST> {
		return new SequenceParser(source).parse();
	}

	render(ast: SequenceDiagramAST): string {
		return new SequenceRenderer(ast).render();
	}

	toPlaintext(ast: SequenceDiagramAST): string {
		return new SequenceRenderer(ast).toPlaintext();
	}

	highlight(source: string): HighlightRange[] {
		return tokenHighlight(source, sequenceHighlight);
	}
}
