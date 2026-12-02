import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { SankeyParser } from "./SankeyParser.ts";
import { SankeyRenderer } from "./SankeyRenderer.ts";
import type { SankeyAST } from "./sankeyTypes.ts";

export class SankeyDiagram extends Diagram<SankeyAST> {
	readonly type = "sankey";
	readonly name = "Sankey Diagram";

	/** `sankey` or `sankey-beta`, the two headers Mermaid's detector takes. */
	detect(firstLine: string): boolean {
		return opensWith(firstLine, "sankey", "sankey-beta");
	}

	parse(source: string): ParseResult<SankeyAST> {
		return new SankeyParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new SankeyParser(source).highlight();
	}

	render(ast: SankeyAST): string {
		return new SankeyRenderer(ast).render();
	}

	toPlaintext(ast: SankeyAST): string {
		return new SankeyRenderer(ast).toPlaintext();
	}

	override diagnostics(ast: SankeyAST): RenderDiagnostics {
		return new SankeyRenderer(ast).diagnostics();
	}
}
