import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { FileTreeParser } from "./FileTreeParser.ts";
import { FileTreeRenderer } from "./FileTreeRenderer.ts";
import type { FileTreeAST } from "./fileTreeTypes.ts";

export class FileTreeDiagram extends Diagram<FileTreeAST> {
	readonly type = "filetree";
	readonly name = "File Tree";

	detect(firstLine: string): boolean {
		return opensWith(firstLine, "filetree");
	}

	parse(source: string): ParseResult<FileTreeAST> {
		return new FileTreeParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new FileTreeParser(source).highlight();
	}

	render(ast: FileTreeAST): string {
		return new FileTreeRenderer(ast).render();
	}

	toPlaintext(ast: FileTreeAST): string {
		return new FileTreeRenderer(ast).toPlaintext();
	}

	override diagnostics(ast: FileTreeAST): RenderDiagnostics {
		return new FileTreeRenderer(ast).diagnostics();
	}
}
