import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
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

	parse(source: string): ParseResult<StateDiagramAST> {
		return new StateParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new StateParser(source).highlight();
	}

	render(ast: StateDiagramAST): string {
		return new StateRenderer(ast).render();
	}

	toPlaintext(ast: StateDiagramAST): string {
		return new StateRenderer(ast).toPlaintext();
	}
}
