import type { RenderDiagnostics } from "../../diagnostics.ts";
import { Diagram } from "../../Diagram.ts";
import type { HighlightRange } from "../../highlight.ts";
import type { ParseResult } from "../../types.ts";
import { GitGraphParser } from "./GitGraphParser.ts";
import { GitGraphRenderer } from "./GitGraphRenderer.ts";
import type { GitGraphAST } from "./gitGraphTypes.ts";

export class GitGraphDiagram extends Diagram<GitGraphAST> {
	readonly type = "gitGraph";
	readonly name = "Git Graph";

	/** `gitGraph`, alone or before a space or a `:`. The header may share
	 * its line with statements: `gitGraph: commit`. */
	detect(firstLine: string): boolean {
		return /^\s*gitGraph(?=[\s:]|$)/.test(firstLine);
	}

	parse(source: string): ParseResult<GitGraphAST> {
		return new GitGraphParser(source).parse();
	}

	highlight(source: string): HighlightRange[] {
		return new GitGraphParser(source).highlight();
	}

	render(ast: GitGraphAST): string {
		return new GitGraphRenderer(ast).render();
	}

	toPlaintext(ast: GitGraphAST): string {
		return new GitGraphRenderer(ast).toPlaintext();
	}

	override diagnostics(ast: GitGraphAST): RenderDiagnostics {
		return new GitGraphRenderer(ast).diagnostics();
	}
}
