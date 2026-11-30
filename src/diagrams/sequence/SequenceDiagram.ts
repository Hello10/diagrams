import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import { tokenHighlight } from "../../tokenHighlight.ts";
import { tokenize } from "../../tokenizer.ts";
import type { ParseResult } from "../../types.ts";
import { sequenceHighlight } from "./sequenceHighlight.ts";
import { SequenceParser } from "./SequenceParser.ts";
import { SequenceRenderer } from "./SequenceRenderer.ts";
import type { SequenceDiagramAST } from "./sequenceTypes.ts";

export class SequenceDiagram extends Diagram<SequenceDiagramAST> {
	readonly type = "sequenceDiagram";
	readonly name = "Sequence Diagram";

	detect(firstLine: string): boolean {
		const l = firstLine.trim().toLowerCase();
		return l === "sequencediagram" || l === "sequence";
	}

	parse(source: string): ParseResult<SequenceDiagramAST> {
		return new SequenceParser(tokenize(source))
			.setSource(source.split("\n"))
			.parse();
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
