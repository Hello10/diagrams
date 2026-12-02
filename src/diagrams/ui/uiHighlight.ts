import type { HighlightRange } from "../../highlight.ts";
import { KEYWORDS } from "./UiParser.ts";
import { isWord, mark, statements } from "./uiTokenHighlight.ts";
import type { Token } from "./uiTokens.ts";
import { UI_IO_MODES } from "./uiTypes.ts";

const PUNCTUATION = new Set(["{", "}", ";", ",", "="]);
const IO_MODES = new Set<string>(UI_IO_MODES);

export function uiHighlight(tokens: Token[]): HighlightRange[] {
	const out: HighlightRange[] = [];
	for (const statement of statements(tokens)) {
		const first = statement[0];
		if (!first) continue;
		for (let i = 0; i < statement.length; i++) {
			const t = statement[i] as Token;
			if (t.type === "identifier" && t.value === "(") {
				// A list is data, from its `(` through its `)`; one still
				// being typed runs to the end of its line.
				const close = closeOf(statement, i);
				const end = statement[close] as Token;
				out.push({
					line: t.line,
					col: t.col,
					endCol: end.endCol,
					kind: "data",
				});
				i = close;
				continue;
			}
			out.push(...classify(t, statement, i, first));
		}
	}
	return out;
}

function classify(
	t: Token,
	statement: Token[],
	i: number,
	first: Token,
): HighlightRange[] {
	const prev = statement[i - 1];
	const next = statement[i + 1];
	// `name=value`: the name is a property, and what it is given is data,
	// or a string when it is quoted.
	if (isEquals(prev)) return t.type === "string" ? [] : [mark(t, "data")];
	switch (t.type) {
		case "hash":
			return [mark(t, "handle")];
		case "hook":
			return [mark(t, "mode")];
		case "dollar":
			return [mark(t, "event")];
		case "tilde":
			return [mark(t, "operation")];
		case "string":
			return interpolations(t);
		case "identifier":
			break;
		default:
			return [];
	}
	const word = t.value;
	if (t.path === undefined && PUNCTUATION.has(word)) return [];
	if (isEquals(next)) return [mark(t, "property")];
	if (isWord(first, "api") && i > 0) return [mark(t, "operation")];
	// An outcome's mode: `ready => go Login`. Elsewhere those words are reserved.
	if (next?.type === "arrow" && IO_MODES.has(word)) return [mark(t, "mode")];
	if (KEYWORDS.has(word) || word === "go") return [mark(t, "keyword")];
	if (/^[A-Z]/.test(word)) return [mark(t, "type")];
	// A case's condition: `show.soldOut => …`.
	if (next?.type === "arrow") return [mark(t, "data")];
	if (isWord(prev, "when", "list", "as")) return [mark(t, "data")];
	// A lone lowercase word on a line is a flag: `primary`, `disabled`.
	return [mark(t, "property")];
}

/** Where the list that opens at `open` closes: the index of its `)`, or of
 * the statement's last token when it has none. */
function closeOf(statement: Token[], open: number): number {
	let depth = 0;
	for (let i = open; i < statement.length; i++) {
		const t = statement[i];
		if (t?.type !== "identifier") continue;
		if (t.value === "(") depth++;
		if (t.value === ")" && --depth === 0) return i;
	}
	return statement.length - 1;
}

function isEquals(t: Token | undefined): boolean {
	return t?.type === "identifier" && t.path === undefined && t.value === "=";
}

/** A string, with each `{path}` in it marked as the data it is. */
function interpolations(t: Token): HighlightRange[] {
	const out: HighlightRange[] = [mark(t, "string")];
	for (const part of t.parts ?? []) {
		if (part.kind === "data")
			out.push({
				line: t.line,
				col: part.col,
				endCol: part.endCol,
				kind: "data",
			});
	}
	return out;
}
