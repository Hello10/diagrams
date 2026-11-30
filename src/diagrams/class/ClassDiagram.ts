import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult, Token } from "../../types.ts";
import { classHighlight } from "./classHighlight.ts";
import { ClassParser } from "./ClassParser.ts";
import { ClassRenderer } from "./ClassRenderer.ts";
import type { ClassDiagramAST } from "./classTypes.ts";

export class ClassDiagram extends Diagram<ClassDiagramAST> {
	readonly type = "classDiagram";
	readonly name = "Class Diagram";

	/** `classDiagram` or `classDiagram-v2`, as Mermaid has them. */
	detect(firstLine: string): boolean {
		const head = firstLine.trim();
		return head === "classDiagram" || head === "classDiagram-v2";
	}

	parse(tokens: Token[], source?: string): ParseResult<ClassDiagramAST> {
		const parser = new ClassParser(tokens);
		if (source) parser.setSource(source.split("\n"));
		return parser.parse();
	}

	render(ast: ClassDiagramAST): string {
		return new ClassRenderer(ast).render();
	}

	toPlaintext(ast: ClassDiagramAST): string {
		return new ClassRenderer(ast).toPlaintext();
	}

	override diagnostics(ast: ClassDiagramAST): RenderDiagnostics {
		return new ClassRenderer(ast).diagnostics();
	}

	override highlight(tokens: Token[], lines: string[]): HighlightRange[] {
		return classHighlight(tokens, lines);
	}
}
