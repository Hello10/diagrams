import type { HighlightKind, HighlightRange } from "../../highlight.ts";
import { tokenize } from "./uiTokenizer.ts";
import type { Token } from "./uiTokens.ts";

/**
 * Highlighting for a diagram that reads its source through the tokenizer:
 * what the token types say on their own, then what the diagram's own
 * classifier adds from the same tokens.
 */
export function tokenHighlight(
	source: string,
	classify: (tokens: Token[], lines: string[]) => HighlightRange[],
): HighlightRange[] {
	const tokens = tokenize(source);
	const lines = source.split("\n");
	return [...lexicalRanges(tokens, lines), ...classify(tokens, lines)];
}

/** What every diagram shares, known from the token type alone. */
function lexicalRanges(tokens: Token[], lines: string[]): HighlightRange[] {
	const out: HighlightRange[] = [];
	for (const t of tokens) {
		switch (t.type) {
			case "comment":
				out.push(mark(t, "comment"));
				break;
			case "directive":
				out.push(mark(t, "directive"));
				break;
			case "string":
				out.push(mark(t, "string"));
				break;
			case "arrow":
				out.push(mark(t, "operator"));
				break;
			case "bracket":
				out.push(mark(t, "label"));
				break;
			case "labeled-arrow": {
				const bar = t.value.indexOf("|");
				const barCol = t.col + bar;
				out.push({ ...span(t.line, t.col, barCol), kind: "operator" });
				out.push({ ...span(t.line, barCol, t.endCol), kind: "label" });
				break;
			}
			case "attribute": {
				const eq = t.value.indexOf("=");
				const valueCol = t.col + eq + 1;
				const quoted = lines[t.line - 1]?.[valueCol - 1] === '"';
				out.push({ ...span(t.line, t.col, valueCol - 1), kind: "property" });
				out.push({
					...span(t.line, valueCol, t.endCol),
					kind: quoted ? "string" : "data",
				});
				break;
			}
			default:
		}
	}
	return out;
}

function span(line: number, col: number, endCol: number) {
	return { line, col, endCol };
}

// ─── For classifiers ─────────────────────────────────────────────────────────

/** A token as a range of one kind. */
export function mark(token: Token, kind: HighlightKind): HighlightRange {
	return { line: token.line, col: token.col, endCol: token.endCol, kind };
}

/** The tokens of each line that carries a statement, in order. */
export function statements(tokens: Token[]): Token[][] {
	const out: Token[][] = [];
	let current: Token[] = [];
	let line = -1;
	for (const t of tokens) {
		if (
			t.type === "newline" ||
			t.type === "indent" ||
			t.type === "dedent" ||
			t.type === "comment" ||
			t.type === "directive"
		)
			continue;
		if (t.line !== line) {
			if (current.length > 0) out.push(current);
			current = [];
			line = t.line;
		}
		current.push(t);
	}
	if (current.length > 0) out.push(current);
	return out;
}

/** From `col` to the end of the line, without the whitespace at either end. */
export function restOfLine(
	lines: string[],
	line: number,
	col: number,
	kind: HighlightKind,
): HighlightRange[] {
	const text = lines[line - 1] ?? "";
	let start = col - 1;
	while (start < text.length && /\s/.test(text[start] as string)) start++;
	const end = text.trimEnd().length;
	return start < end ? [{ line, col: start + 1, endCol: end + 1, kind }] : [];
}

export function isWord(token: Token | undefined, ...words: string[]): boolean {
	return token?.type === "identifier" && words.includes(token.value);
}

/** `title`, `accTitle`, and `accDescr` read the same in every diagram: a
 * keyword, then free text. Returns undefined for any other statement. */
export function metaLine(
	statement: Token[],
	lines: string[],
): HighlightRange[] | undefined {
	const first = statement[0];
	if (!first || !isWord(first, "title", "accTitle", "accDescr"))
		return undefined;
	const next = statement[1];
	const from = isWord(next, ":") ? next?.endCol : first.endCol;
	return [
		mark(first, "keyword"),
		...restOfLine(lines, first.line, from ?? first.endCol, "label"),
	];
}
