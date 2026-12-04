import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { ClassParser } from "./ClassParser.ts";
import { ClassRenderer } from "./ClassRenderer.ts";
import type { ClassDiagramAST } from "./classTypes.ts";

export class ClassDiagram extends Diagram<ClassDiagramAST> {
	readonly type = "class";
	readonly name = "Class";

	/** `class`, or `classDiagram` and `classDiagram-v2` as Mermaid has them. */
	detect(firstLine: string): boolean {
		return opensWith(firstLine, "class", "classDiagram", "classDiagram-v2");
	}

	parse(source: string): ParseResult<ClassDiagramAST> {
		return new ClassParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new ClassParser(source).highlight();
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
}
