/** What a span of source is. Editors map these to their own colors; the
 * library ships no colors and no editor code. */
export type HighlightKind =
	| "comment"
	| "directive"
	| "keyword"
	/** A declared name: a component, participant, state, node, or class. */
	| "type"
	| "string"
	/** Free text a diagram draws: a message, transition, or shape label. */
	| "label"
	| "operator"
	/** An attribute key, a flag, or a class member. */
	| "property"
	/** A value: an attribute value, a data path, or a call's arguments. */
	| "data"
	| "handle"
	| "mode"
	| "event"
	| "operation";

/** Part of one line. `line` and `col` are 1-indexed; `endCol` is exclusive. */
export type HighlightRange = {
	line: number;
	col: number;
	endCol: number;
	kind: HighlightKind;
};

/** A range, with UTF-16 offsets into the source for editors that use them. */
export type HighlightSpan = HighlightRange & { from: number; to: number };

/** Ranges as ordered, non-overlapping spans with offsets. */
export function highlightSpans(
	source: string,
	ranges: HighlightRange[],
): HighlightSpan[] {
	return flatten(source.split("\n"), ranges);
}

/** Later ranges win where they overlap. The result is ordered, never overlaps,
 * and stays inside its lines whatever a classifier returned. */
function flatten(lines: string[], ranges: HighlightRange[]): HighlightSpan[] {
	const painted = new Map<number, (HighlightKind | undefined)[]>();
	for (const { line, col, endCol, kind } of ranges) {
		const text = lines[line - 1];
		if (text === undefined) continue;
		let row = painted.get(line);
		if (!row) {
			row = Array.from({ length: text.length }, () => undefined);
			painted.set(line, row);
		}
		for (let i = Math.max(col, 1) - 1; i < endCol - 1 && i < text.length; i++) {
			row[i] = kind;
		}
	}

	const spans: HighlightSpan[] = [];
	let offset = 0;
	for (const [index, text] of lines.entries()) {
		const line = index + 1;
		const row = painted.get(line);
		for (let i = 0; row && i < row.length;) {
			const kind = row[i];
			let end = i + 1;
			while (end < row.length && row[end] === kind) end++;
			if (kind) {
				spans.push({
					line,
					col: i + 1,
					endCol: end + 1,
					kind,
					from: offset + i,
					to: offset + end,
				});
			}
			i = end;
		}
		offset += text.length + 1;
	}
	return spans;
}
