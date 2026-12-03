import type { HighlightRange } from "../../highlight.ts";
import { KEYWORDS } from "./UiParser.ts";
import { isWord, mark, statements } from "./uiTokenHighlight.ts";
import type { Token } from "./uiTokens.ts";
import { UI_IO_MODES } from "./uiTypes.ts";

const PUNCTUATION = new Set(["{", "}", ";", ",", "="]);
const IO_MODES = new Set<string>(UI_IO_MODES);

/** An open `when`, by the indent of its line and what it switches on. Its
 * cases sit one level in. */
type OpenWhen = { indent: number; on: "state" | "value" };

export function uiHighlight(tokens: Token[]): HighlightRange[] {
	const out: HighlightRange[] = [];
	const open: OpenWhen[] = [];
	for (const statement of statements(tokens)) {
		const first = statement[0];
		if (!first) continue;
		while ((open.at(-1)?.indent ?? -1) >= first.indentLevel) open.pop();
		const when = isWord(first, "when") ? switchedOn(statement[1]) : undefined;
		const enclosing = open.at(-1);
		for (let i = 0; i < statement.length; i++) {
			const t = statement[i] as Token;
			// A case's label takes its kind from what the when switches on. On
			// its own line it comes first; in a when written on one line it is
			// whatever a `{` follows.
			const on =
				i === 0 && enclosing && first.indentLevel === enclosing.indent + 1
					? enclosing.on
					: i > 1
						? when
						: undefined;
			if (on && isLabel(t, statement[i + 1])) {
				out.push(mark(t, on === "state" ? "mode" : valueKind(t)));
				continue;
			}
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
		if (when) open.push({ indent: first.indentLevel, on: when });
	}
	return out;
}

/** What a `when` with this subject switches on: a mode or an operation's
 * state, or a value. */
function switchedOn(subject: Token | undefined): OpenWhen["on"] {
	return subject?.type === "tilde" || isWord(subject, "@") ? "state" : "value";
}

/** Is `t` a case's label: a word or a string, alone or before its block? */
function isLabel(t: Token, next: Token | undefined): boolean {
	if (isWord(t, "else")) return false;
	const value =
		t.type === "string" ||
		(t.type === "identifier" && (t.path ?? t.numbers) !== undefined);
	return value && (next === undefined || isWord(next, "{"));
}

function valueKind(t: Token): "string" | "type" | "data" {
	if (t.type === "string") return "string";
	return /^[A-Z]/.test(t.value) ? "type" : "data";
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
	if (t.path === undefined && word === "@") return [mark(t, "mode")];
	if (isEquals(next)) return [mark(t, "property")];
	if (isWord(first, "api") && i > 0) return [mark(t, "operation")];
	// An outcome's mode: `ready => go Login`. Elsewhere those words are reserved.
	if (next?.type === "arrow" && IO_MODES.has(word)) return [mark(t, "mode")];
	if (KEYWORDS.has(word) || word === "go") return [mark(t, "keyword")];
	if (/^[A-Z]/.test(word)) return [mark(t, "type")];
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
