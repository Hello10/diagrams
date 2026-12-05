import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { ClassParser } from "./ClassParser.ts";
import { ClassRenderer } from "./ClassRenderer.ts";
import type { ClassAST } from "./classTypes.ts";

export class ClassDiagram extends Diagram<ClassAST> {
	readonly type = "class";
	readonly name = "Class";

	/** `class`, or `classDiagram` and `classDiagram-v2` as Mermaid has them. */
	detect(firstLine: string): boolean {
		return opensWith(firstLine, "class", "classDiagram", "classDiagram-v2");
	}

	parse(source: string): ParseResult<ClassAST> {
		return new ClassParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new ClassParser(source).highlight();
	}

	render(ast: ClassAST): string {
		return new ClassRenderer(ast).render();
	}

	toPlaintext(ast: ClassAST): string {
		return new ClassRenderer(ast).toPlaintext();
	}

	override diagnostics(ast: ClassAST): RenderDiagnostics {
		return new ClassRenderer(ast).diagnostics();
	}
}
