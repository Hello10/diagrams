import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import { tokenHighlight } from "../../tokenHighlight.ts";
import { tokenize } from "../../tokenizer.ts";
import type { ParseResult } from "../../types.ts";
import { stateHighlight } from "./stateHighlight.ts";
import { StateParser } from "./StateParser.ts";
import { StateRenderer } from "./StateRenderer.ts";
import type { StateDiagramAST } from "./stateTypes.ts";

export class StateDiagram extends Diagram<StateDiagramAST> {
	readonly type = "stateDiagram";
	readonly name = "State Diagram";

	detect(firstLine: string): boolean {
		const l = firstLine.trim().toLowerCase();
		return l === "statediagram-v2" || l === "statediagram" || l === "state";
	}

	parse(source: string): ParseResult<StateDiagramAST> {
		return new StateParser(tokenize(source))
			.setSource(source.split("\n"))
			.parse();
	}

	render(ast: StateDiagramAST): string {
		return new StateRenderer(ast).render();
	}

	toPlaintext(ast: StateDiagramAST): string {
		return new StateRenderer(ast).toPlaintext();
	}

	highlight(source: string): HighlightRange[] {
		return tokenHighlight(source, stateHighlight);
	}
}
