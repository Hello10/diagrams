import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { StateParser } from "./StateParser.ts";
import { StateRenderer } from "./StateRenderer.ts";
import type { StateAST } from "./stateTypes.ts";

export class StateDiagram extends Diagram<StateAST> {
	readonly type = "state";
	readonly name = "State";

	/** `state`, or `stateDiagram-v2` and `stateDiagram` as Mermaid has them. */
	detect(firstLine: string): boolean {
		return opensWith(firstLine, "state", "stateDiagram-v2", "stateDiagram");
	}

	parse(source: string): ParseResult<StateAST> {
		return new StateParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new StateParser(source).highlight();
	}

	render(ast: StateAST): string {
		return new StateRenderer(ast).render();
	}

	toPlaintext(ast: StateAST): string {
		return new StateRenderer(ast).toPlaintext();
	}
}
