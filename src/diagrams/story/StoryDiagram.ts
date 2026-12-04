import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram, opensWith } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult, RenderOptions } from "../../types.ts";
import { StoryParser } from "./StoryParser.ts";
import { StoryRenderer } from "./StoryRenderer.ts";
import type { StoryAST } from "./storyTypes.ts";

export class StoryDiagram extends Diagram<StoryAST> {
	readonly type = "story";
	readonly name = "Story";

	detect(firstLine: string): boolean {
		return opensWith(firstLine, "story");
	}

	parse(source: string): ParseResult<StoryAST> {
		return new StoryParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new StoryParser(source).highlight();
	}

	render(ast: StoryAST, options?: RenderOptions): string {
		return new StoryRenderer(ast, options).render();
	}

	toPlaintext(ast: StoryAST): string {
		return new StoryRenderer(ast).toPlaintext();
	}

	override diagnostics(ast: StoryAST): RenderDiagnostics {
		return new StoryRenderer(ast).diagnostics();
	}
}
