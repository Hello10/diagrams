import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { JourneyParser } from "./JourneyParser.ts";
import { JourneyRenderer } from "./JourneyRenderer.ts";
import type { JourneyAST } from "./journeyTypes.ts";

export class JourneyDiagram extends Diagram<JourneyAST> {
	readonly type = "journey";
	readonly name = "Journey";

	detect(firstLine: string): boolean {
		return opensWith(firstLine, "journey");
	}

	parse(source: string): ParseResult<JourneyAST> {
		return new JourneyParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new JourneyParser(source).highlight();
	}

	render(ast: JourneyAST): string {
		return new JourneyRenderer(ast).render();
	}

	toPlaintext(ast: JourneyAST): string {
		return new JourneyRenderer(ast).toPlaintext();
	}
}
