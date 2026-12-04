/**
 * Diagrams written inside a Markdown document, each in a fenced code block.
 * `dgrm` after the fence says the block holds a diagram, of the type its
 * first line names. A second word names the diagram.
 */

/** The word after a fence that holds a diagram. */
const FENCE_WORD = "dgrm";

/** What a fence says of the diagram it holds. */
export type DiagramFence = {
	/** The name written after the fence word. */
	name?: string;
};

/** A diagram found in a Markdown document. */
export type FencedDiagram = DiagramFence & {
	source: string;
	/** The line of the document the source starts on, 1-indexed. */
	line: number;
	/** The columns of indentation taken off each line of the source. */
	indents: number[];
};

/**
 * Read the text after a fence, its info string. Returns undefined when the
 * fence holds something other than a diagram.
 */
export function diagramFence(info: string): DiagramFence | undefined {
	const [word, name] = info.trim().split(/\s+/);
	if (word !== FENCE_WORD) return undefined;
	return name === undefined ? {} : { name };
}

/**
 * Find the diagrams in a Markdown document, in order. A fence is three or
 * more backticks or tildes and may be indented, as it is inside a list item.
 * It closes at a fence of the same character at least as long, or at the end
 * of the document, so a block still being typed is found too. A fence inside
 * another code block is that block's text.
 */
export function fencedDiagrams(markdown: string): FencedDiagram[] {
	const found: FencedDiagram[] = [];
	let open:
		| {
				marker: string;
				indent: number;
				diagram?: FencedDiagram;
				lines: string[];
		  }
		| undefined;

	const close = () => {
		if (open?.diagram) {
			open.diagram.source = open.lines.join("\n");
			found.push(open.diagram);
		}
		open = undefined;
	};

	for (const [index, written] of markdown.split("\n").entries()) {
		const text = written.replace(/\r$/, "");
		const fence = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(text);
		const [, indent = "", marker = "", info = ""] = fence ?? [];
		if (!open) {
			// A backtick in what follows makes the line inline code, not a fence.
			if (!fence || (marker.startsWith("`") && info.includes("`"))) continue;
			const diagram = diagramFence(info);
			open = {
				marker,
				indent: indent.length,
				lines: [],
				...(diagram && {
					diagram: { ...diagram, source: "", line: index + 2, indents: [] },
				}),
			};
		} else if (fence && marker.startsWith(open.marker) && info.trim() === "") {
			close();
		} else if (open.diagram) {
			const cut = Math.min(
				open.indent,
				/^[ \t]*/.exec(written)?.[0].length ?? 0,
			);
			open.diagram.indents.push(cut);
			open.lines.push(written.slice(cut));
		}
	}
	close();
	return found;
}
