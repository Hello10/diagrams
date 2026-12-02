import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { JourneyParser } from "./JourneyParser.ts";
import { JourneyRenderer } from "./JourneyRenderer.ts";
import type { JourneyDiagramAST } from "./journeyTypes.ts";

export class JourneyDiagram extends Diagram<JourneyDiagramAST> {
	readonly type = "journey";
	readonly name = "User Journey";

	detect(firstLine: string): boolean {
		return opensWith(firstLine, "journey");
	}

	parse(source: string): ParseResult<JourneyDiagramAST> {
		return new JourneyParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new JourneyParser(source).highlight();
	}

	render(ast: JourneyDiagramAST): string {
		return new JourneyRenderer(ast).render();
	}

	toPlaintext(ast: JourneyDiagramAST): string {
		return new JourneyRenderer(ast).toPlaintext();
	}
}
