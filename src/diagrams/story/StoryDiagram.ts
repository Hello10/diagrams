import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult, RenderOptions } from "../../types.ts";
import { StoryParser } from "./StoryParser.ts";
import { StoryRenderer } from "./StoryRenderer.ts";
import type { StoryAST } from "./storyTypes.ts";

export class StoryDiagram extends Diagram<StoryAST> {
	readonly type = "story";
	readonly name = "Story";

	/** A story has no header: it opens with its persona. */
	detect(firstLine: string): boolean {
		return /^persona[ \t]*:/.test(firstLine.trim());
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
