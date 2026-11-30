import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { FlowchartParser } from "./FlowchartParser.ts";
import { FlowchartRenderer } from "./FlowchartRenderer.ts";
import type { FlowchartAST } from "./flowchartTypes.ts";

export class FlowchartDiagram extends Diagram<FlowchartAST> {
	readonly type = "flowchart";
	readonly name = "Flowchart";

	detect(firstLine: string): boolean {
		const head = firstLine.trim().split(/[\s;]+/)[0];
		return head === "flowchart" || head === "graph" || head === "flowchart-elk";
	}

	parse(source: string): ParseResult<FlowchartAST> {
		return new FlowchartParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new FlowchartParser(source).highlight();
	}

	render(ast: FlowchartAST): string {
		return new FlowchartRenderer(ast).render();
	}

	toPlaintext(ast: FlowchartAST): string {
		return new FlowchartRenderer(ast).toPlaintext();
	}
}
