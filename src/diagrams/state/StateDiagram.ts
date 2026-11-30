import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult, Token } from "../../types.ts";
import { stateHighlight } from "./stateHighlight.ts";
import { StateParser } from "./StateParser.ts";
import { StateRenderer } from "./StateRenderer.ts";
import type { StateDiagramAST } from "./stateTypes.ts";

export class StateDiagram extends Diagram<StateDiagramAST> {
	readonly type = "stateDiagram";
	readonly name = "State Diagram";

	detect(firstLine: string): boolean {
		// A statement may follow the header on its line.
		const head = firstLine.trim().split(/\s+/)[0]?.toLowerCase();
		return head === "statediagram-v2" || head === "statediagram";
	}

	parse(tokens: Token[], source?: string): ParseResult<StateDiagramAST> {
		const parser = new StateParser(tokens);
		if (source) parser.setSource(source.split("\n"));
		return parser.parse();
	}

	render(ast: StateDiagramAST): string {
		return new StateRenderer(ast).render();
	}

	toPlaintext(ast: StateDiagramAST): string {
		return new StateRenderer(ast).toPlaintext();
	}

	override highlight(tokens: Token[], lines: string[]): HighlightRange[] {
		return stateHighlight(tokens, lines);
	}
}
