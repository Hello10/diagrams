import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import { tokenHighlight } from "../../tokenHighlight.ts";
import { tokenize } from "../../tokenizer.ts";
import type { ParseResult } from "../../types.ts";
import { classHighlight } from "./classHighlight.ts";
import { ClassParser } from "./ClassParser.ts";
import { ClassRenderer } from "./ClassRenderer.ts";
import type { ClassDiagramAST } from "./classTypes.ts";

export class ClassDiagram extends Diagram<ClassDiagramAST> {
	readonly type = "classDiagram";
	readonly name = "Class Diagram";

	detect(firstLine: string): boolean {
		const l = firstLine.trim().toLowerCase();
		return l === "classdiagram" || l === "class";
	}

	parse(source: string): ParseResult<ClassDiagramAST> {
		const parser = new ClassParser(tokenize(source));
		parser.setSource(source.split("\n"));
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

	highlight(source: string): HighlightRange[] {
		return tokenHighlight(source, classHighlight);
	}
}
