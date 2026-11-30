import {
	type HighlightKind,
	type HighlightRange,
	mark,
	restOfLine,
	statements,
} from "../../highlight.ts";
import type { Token } from "../../types.ts";

/** Statements that open with a keyword and then take free text. */
const STYLE_KEYWORDS = ["classdef", "class", "style", "click"];
const DIRECTIONS = ["tb", "td", "bt", "lr", "rl"];

/** Keywords are matched in any case, as Mermaid's lexer does. */
function isKey(token: Token | undefined, ...words: string[]): boolean {
	return (
		token?.type === "identifier" && words.includes(token.value.toLowerCase())
	);
}

/** Where a `%%` comment starts on a line, outside any quoted text; the
 * line's length when it has none. 0-indexed. */
function commentStart(text: string): number {
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === '"') quoted = !quoted;
		if (!quoted && text.startsWith("%%", i)) return i;
	}
	return text.length;
}

export function stateHighlight(
	tokens: Token[],
	lines: string[],
): HighlightRange[] {
	const out: HighlightRange[] = [];
	const range = (
		line: number,
		from: number,
		to: number,
		kind: HighlightKind,
	) => {
		if (to > from) out.push({ line, col: from + 1, endCol: to + 1, kind });
	};
	/** Free text from 0-indexed `from` to the end of the statement. */
	const text = (line: number, from: number, end: number) => {
		const source = (lines[line - 1] ?? "").slice(0, end);
		out.push(
			...restOfLine([source], 1, from + 1, "label").map((r) => ({
				...r,
				line,
			})),
		);
	};

	let inNote = false;
	let inAccDescr = false;
	for (const [index, all] of statements(tokens).entries()) {
		const line = all[0]?.line;
		if (line === undefined) continue;
		const source = lines[line - 1] ?? "";

		if (inNote) {
			const closing = /^(\s*)end\s+note\b/i.exec(source);
			if (closing) {
				inNote = false;
				range(line, closing[1]?.length ?? 0, closing[0].length, "keyword");
			} else {
				out.push(...restOfLine(lines, line, 1, "label"));
			}
			continue;
		}
		if (inAccDescr) {
			const close = source.indexOf("}");
			if (close !== -1) inAccDescr = false;
			text(line, 0, close === -1 ? source.length : close);
			continue;
		}

		// A trailing comment ends the statement.
		const end = commentStart(source);
		range(line, end, source.trimEnd().length, "comment");
		const statement = all.filter((t) => t.col - 1 < end);
		const first = statement[0];
		if (!first) continue;
		const second = statement[1];
		const last = statement[statement.length - 1] ?? first;

		// `stateDiagram-v2` lexes as three tokens; it is one keyword.
		if (index === 0 && first.value.toLowerCase().startsWith("state")) {
			const head = /^\s*stateDiagram(-v2)?(?=\s|$)/i.exec(source);
			if (head) {
				range(line, first.col - 1, head[0].length, "keyword");
				continue;
			}
		}
		if (isKey(first, "acctitle", "accdescr") && isKey(second, ":")) {
			out.push(mark(first, "keyword"));
			text(line, (second?.endCol ?? first.endCol) - 1, end);
			continue;
		}
		if (isKey(first, "accdescr") && isKey(second, "{")) {
			out.push(mark(first, "keyword"));
			inAccDescr = true;
			continue;
		}
		if (isKey(first, "direction") && isKey(second, ...DIRECTIONS)) {
			out.push(mark(first, "keyword"));
			if (second) out.push(mark(second, "keyword"));
			continue;
		}
		if (
			isKey(first, "hide") &&
			isKey(second, "empty") &&
			isKey(statement[2], "description")
		) {
			for (const t of statement.slice(0, 3)) out.push(mark(t, "keyword"));
			continue;
		}
		if (isKey(first, "scale") && isKey(statement[2], "width")) {
			out.push(mark(first, "keyword"));
			if (second) out.push(mark(second, "data"));
			if (statement[2]) out.push(mark(statement[2], "keyword"));
			continue;
		}
		if (isKey(first, ...STYLE_KEYWORDS) && second) {
			out.push(mark(first, "keyword"));
			if (isKey(first, "classdef")) {
				// classDef name property:value,…
				out.push(mark(second, "property"));
				text(line, second.endCol - 1, end);
			} else if (isKey(first, "class")) {
				// class id[, id] name
				for (const t of statement.slice(1)) {
					if (t.type !== "identifier" || t.value === ",") continue;
					out.push(mark(t, t === last ? "property" : "type"));
				}
			} else if (isKey(first, "click")) {
				// click id [href] "url" ["tooltip"]
				out.push(mark(second, "type"));
				const href = statement[2];
				if (isKey(href, "href") && href) out.push(mark(href, "keyword"));
			} else {
				// style id[,id] property:value,…
				const styles = /^\s*style\s+\S+\s*/i.exec(source);
				for (const t of statement.slice(1)) {
					if (!styles || t.col - 1 >= styles[0].length) break;
					if (t.type === "identifier" && t.value !== ",") {
						out.push(mark(t, "type"));
					}
				}
				if (styles) text(line, styles[0].length, end);
			}
			continue;
		}
		if (isKey(first, "note") && second) {
			const colon = statement.find((t) => isKey(t, ":"));
			for (const t of statement) {
				if (t === colon) break;
				if (t.type !== "identifier") continue;
				const word = isKey(t, "note", "left", "right", "of", "as");
				out.push(mark(t, word ? "keyword" : "type"));
			}
			if (colon) text(line, colon.endCol - 1, end);
			else if (second.type !== "string") inNote = true;
			continue;
		}

		// A state declaration, a state with a description, or a transition.
		const declared = isKey(first, "state") && second !== undefined;
		// `<<choice>>`, `<<fork>>`, `<<join>>`, or the same in `[[ ]]`.
		const marker = declared
			? /<<(fork|join|choice)>>|\[\[(fork|join|choice)\]\]/i.exec(
					source.slice(0, end),
				)
			: null;
		let skipTo = 0;
		let previous: Token | undefined;
		for (const t of statement) {
			const before = previous;
			previous = t;
			const at = t.col - 1;
			if (at < skipTo) continue;
			if (marker && at >= marker.index) break;
			if (source.startsWith(":::", at)) {
				// id:::class
				const name = /^:::[ \t]*([^\s:\-{};]+)?/.exec(source.slice(at));
				const length = name?.[0].length ?? 3;
				range(line, at, at + 3, "operator");
				range(line, at + 3, at + length, "property");
				skipTo = at + length;
				continue;
			}
			if (isKey(t, ":")) {
				text(line, t.endCol - 1, end);
				break;
			}
			if (t.type === "bracket" && t.value === "[*]") {
				out.push(mark(t, "keyword"));
			} else if (
				declared &&
				(t === first || (isKey(t, "as") && before?.type === "string"))
			) {
				out.push(mark(t, "keyword"));
			} else if (
				t.type === "identifier" &&
				t.value !== "{" &&
				t.value !== "}"
			) {
				out.push(mark(t, "type"));
			}
		}
		if (marker) {
			range(line, marker.index, marker.index + marker[0].length, "keyword");
		}
	}
	return out;
}
