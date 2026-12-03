import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { XyChartParser } from "./XyChartParser.ts";
import { XyChartRenderer } from "./XyChartRenderer.ts";
import type { XyChartAST } from "./xyChartTypes.ts";

export class XyChartDiagram extends Diagram<XyChartAST> {
	readonly type = "xychart";
	readonly name = "XY Chart";

	/** `xychart` or `xychart-beta`, the two headers Mermaid's detector
	 * reads, in that case. */
	detect(firstLine: string): boolean {
		return opensWith(firstLine, "xychart", "xychart-beta");
	}

	parse(source: string): ParseResult<XyChartAST> {
		return new XyChartParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new XyChartParser(source).highlight();
	}

	render(ast: XyChartAST): string {
		return new XyChartRenderer(ast).render();
	}

	toPlaintext(ast: XyChartAST): string {
		return new XyChartRenderer(ast).toPlaintext();
	}

	override diagnostics(ast: XyChartAST): RenderDiagnostics {
		return new XyChartRenderer(ast).diagnostics();
	}
}
