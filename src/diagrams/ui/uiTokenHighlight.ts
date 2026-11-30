import type { HighlightKind, HighlightRange } from "../../highlight.ts";
import { tokenize } from "./uiTokenizer.ts";
import type { Token } from "./uiTokens.ts";

/**
 * Highlighting for the ui diagram, from the tokens it parses: what the
 * token types say on their own, then what the classifier adds from the
 * same tokens.
 */
export function tokenHighlight(
	source: string,
	classify: (tokens: Token[]) => HighlightRange[],
): HighlightRange[] {
	const tokens = tokenize(source);
	const lines = source.split("\n");
	return [...lexicalRanges(tokens, lines), ...classify(tokens)];
}

/** What is known from the token type alone. */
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
			case "text":
				out.push(mark(t, "label"));
				break;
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

// ─── For the classifier ──────────────────────────────────────────────────────

/** A token as a range of one kind. */
export function mark(token: Token, kind: HighlightKind): HighlightRange {
	return { line: token.line, col: token.col, endCol: token.endCol, kind };
}

/** The tokens of each line that carries a statement, in order, as the
 * parser reads them. */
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
			t.type === "directive" ||
			t.type === "unknown"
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

export function isWord(token: Token | undefined, ...words: string[]): boolean {
	return token?.type === "identifier" && words.includes(token.value);
}
