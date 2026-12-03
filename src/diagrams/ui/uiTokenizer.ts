import type { StringPart, Token, TokenType } from "./uiTokens.ts";

// Two-spaces or a tab count as one indent level.
const INDENT_WIDTH = 2;

/** `=>` is the ui arrow. Any other run of dashes or equals signs that ends
 * in `>`, and two or more dashes, is an arrow as well (`-->`, `->`, `==>`,
 * `--`): not the language's, but one token, so where the parser wants `=>`
 * it can say which arrow it got. A lone `-` is punctuation. */
const ARROW = /[-=]+>|--+/y;

/** A word, with any dotted segments: `Stack`, `band.name`, `Tickets.Show`. */
const WORD = /[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*/y;

/** A module path written bare on a `use` line: `@scope/pkg`. */
const MODULE = /@[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+/y;

/** A number, and a ratio of two: `2`, `-1`, `1.5`, `16/9`, `4:3`, `1x1`. */
const NUMBER = /-?[0-9]+(?:\.[0-9]+)?/y;
const RATIO = /([0-9]+(?:\.[0-9]+)?)[:/x]([0-9]+(?:\.[0-9]+)?)/y;

/** A screen's path, directly after an `=`: `/bands/:id`. */
const ROUTE = /\/[^\s;{}(),"]*/y;
const ROUTE_PARAM = /:([A-Za-z_][A-Za-z0-9_]*)/g;

/** `{path}` in a string: a data path, or one that starts at a handle. */
const INTERPOLATION =
	/\{\s*(#)?([a-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)\s*\}/g;

/** A line that is `title`, `accTitle`, or `accDescr`, then text: the
 * keyword, an optional `:`, and the rest of the line as it is written. */
const TEXT_LINE = /^(title|accTitle|accDescr)(?![\w$.=])\s*:?\s*(.*)$/s;

type LexState = {
	tokens: Token[];
	currentIndent: number;
};

/**
 * Tokenize a ui document into a flat Token[].
 *
 * The tokenizer works at the lexical level only: words, numbers, strings
 * and the data in them, the arrow, the sigils, lists, routes, comments,
 * directives, and the text of a title line. It knows the three words
 * whose line is text and no other keyword: which word is one, and what a
 * statement is, are `UiParser`'s to say. Every character of a line is
 * whitespace or part of a token, but for the colon a text line may have
 * after its keyword: one the language has no use for is an `unknown`
 * token, which the parser reports.
 */
export function tokenize(source: string): Token[] {
	const lines = source.split(/\r?\n/);
	const state: LexState = { tokens: [], currentIndent: 0 };

	for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
		const line = lines[lineIdx] ?? "";
		const lineNum = lineIdx + 1;
		lexLine(state, line, lineNum);
	}

	return state.tokens;
}

function lexLine(state: LexState, line: string, lineNum: number): void {
	// Measure indentation
	let col = 0;
	while (col < line.length && (line[col] === " " || line[col] === "\t")) {
		col++;
	}

	const raw = col < line.length ? line.slice(col) : "";

	// Blank line — skip entirely, no indent change
	if (raw === "") {
		return;
	}

	const indentChars = col;
	const indentLevel = Math.floor(indentChars / INDENT_WIDTH);

	// Emit synthetic indent/dedent tokens when level changes
	if (indentLevel > state.currentIndent) {
		for (let i = state.currentIndent; i < indentLevel; i++) {
			emit(state, "indent", "", lineNum, 1, i + 1);
		}
		state.currentIndent = indentLevel;
	} else if (indentLevel < state.currentIndent) {
		for (let i = state.currentIndent; i > indentLevel; i--) {
			emit(state, "dedent", "", lineNum, 1, i - 1);
		}
		state.currentIndent = indentLevel;
	}

	// Directive: %%{...}%%
	if (raw.startsWith("%%{") && raw.endsWith("}%%")) {
		emit(
			state,
			"directive",
			raw,
			lineNum,
			col + 1,
			indentLevel,
			line.trimEnd().length + 1,
		);
		emit(state, "newline", "", lineNum, line.length + 1, indentLevel);
		return;
	}

	// Comment: %% ...
	if (raw.startsWith("%%")) {
		emit(
			state,
			"comment",
			raw.slice(2).trim(),
			lineNum,
			col + 1,
			indentLevel,
			line.trimEnd().length + 1,
		);
		emit(state, "newline", "", lineNum, line.length + 1, indentLevel);
		return;
	}

	// Title and accessibility text: the keyword, then one text token.
	const textLine = TEXT_LINE.exec(raw);
	if (textLine) {
		const keyword = textLine[1] ?? "";
		const text = (textLine[2] ?? "").trimEnd();
		emit(state, "identifier", keyword, lineNum, col + 1, indentLevel);
		if (text) {
			const end = line.trimEnd().length + 1;
			emit(state, "text", text, lineNum, end - text.length, indentLevel, end);
		}
		emit(state, "newline", "", lineNum, line.length + 1, indentLevel);
		return;
	}

	// Tokenize the content of the line
	lexContent(state, raw, lineNum, col, indentLevel);
	emit(state, "newline", "", lineNum, line.length + 1, indentLevel);
}

function lexContent(
	state: LexState,
	raw: string,
	lineNum: number,
	colOffset: number,
	indentLevel: number,
): void {
	let pos = 0;
	// How many lists are open. A list ends with its line.
	let depth = 0;
	const add = (
		type: TokenType,
		value: string,
		length: number,
		more: Partial<Token> = {},
	) => {
		const col = colOffset + pos + 1;
		state.tokens.push({
			type,
			value,
			line: lineNum,
			col,
			endCol: col + length,
			indentLevel,
			...more,
		});
		pos += length;
	};
	const match = (pattern: RegExp) => {
		pattern.lastIndex = pos;
		return pattern.exec(raw);
	};

	while (pos < raw.length) {
		const ch = raw[pos] as string;
		// Skip spaces between tokens
		if (ch === " " || ch === "\t") {
			pos++;
			continue;
		}
		const last = state.tokens[state.tokens.length - 1];
		const afterName = pos > 0 && /[A-Za-z0-9_]/.test(raw[pos - 1] as string);

		const arrow = match(ARROW)?.[0];
		if (arrow) {
			add("arrow", arrow, arrow.length);
			continue;
		}

		// String: "...", to its closing quote or to the end of the line.
		if (ch === '"') {
			const close = raw.indexOf('"', pos + 1);
			const text = raw.slice(pos + 1, close === -1 ? raw.length : close);
			add("string", text, close === -1 ? raw.length - pos : close + 1 - pos, {
				parts: stringParts(text, colOffset + pos + 2),
			});
			continue;
		}

		// A list: `(` directly after a name, then items and `,` up to `)`.
		// Parameters, arguments, or the one value of a mode or an event:
		// `Card(band)`, `go Band(id=picked.id)`, `@playing(picked)`.
		if (ch === "(" && afterName) {
			add("identifier", "(", 1);
			depth++;
			continue;
		}
		if (ch === ")" && depth > 0) {
			add("identifier", ")", 1);
			depth--;
			continue;
		}

		// A sigil and the name it marks. Handles and operations take dotted
		// segments: `#qty.value`, `~signIn.error`.
		if (ch === "#" || ch === "~" || ch === "@" || ch === "$") {
			// A module path written bare, `@scope/pkg`, is a word.
			const module = ch === "@" ? match(MODULE)?.[0] : undefined;
			if (module) {
				add("identifier", module, module.length);
				continue;
			}
			pos++;
			const word = match(WORD)?.[0];
			pos--;
			const dotted = ch === "#" || ch === "~";
			const name = dotted ? word : word?.split(".")[0];
			if (name) {
				add(SIGILS[ch] as TokenType, name, name.length + 1, {
					path: name.split("."),
				});
				continue;
			}
			// `@` alone is the mode as a `when`'s subject: `when @`.
			if (ch === "@") {
				add("identifier", ch, 1);
				continue;
			}
		}

		// A screen's path, as the value after `route=`.
		if (ch === "/" && depth === 0 && isPunctuation(last, "=")) {
			const route = match(ROUTE)?.[0] ?? ch;
			add("route", route, route.length, {
				params: [...route.matchAll(ROUTE_PARAM)].map((m) => m[1] ?? ""),
			});
			continue;
		}

		// A number is a word of its own kind, and so is a ratio of two.
		const ratio = match(RATIO);
		if (ratio) {
			add("identifier", ratio[0], ratio[0].length, {
				numbers: [Number(ratio[1]), Number(ratio[2])],
			});
			continue;
		}
		const number = match(NUMBER)?.[0];
		if (number) {
			add("identifier", number, number.length, { numbers: [Number(number)] });
			continue;
		}

		const word = match(WORD)?.[0];
		if (word) {
			add("identifier", word, word.length, { path: word.split(".") });
			continue;
		}

		// Punctuation that is a token of its own. `{`, `}`, and `;` shape
		// blocks, `,` separates the items of a list, `=` joins a name to its
		// value, and the parser has a message for a lone `-`.
		if ("{};,=-".includes(ch)) {
			add("identifier", ch, 1);
			continue;
		}

		// A character the language has no use for. A run of them is one
		// token, but a paren is always one of its own: a `(` that follows no
		// name, a `)` with no list open.
		if (
			last?.type === "unknown" &&
			last.line === lineNum &&
			last.endCol === colOffset + pos + 1 &&
			!/[()]/.test(last.value + ch)
		) {
			last.value += ch;
			last.endCol++;
			pos++;
		} else {
			add("unknown", ch, 1);
		}
	}
}

const SIGILS: Record<string, TokenType> = {
	"#": "hash",
	"~": "tilde",
	"@": "hook",
	$: "dollar",
};

function isPunctuation(t: Token | undefined, value: string): boolean {
	return t?.type === "identifier" && t.value === value && t.path === undefined;
}

/** A string's text and the data in it. `{…}` that holds anything but a
 * path is text like the rest. `col` is the column of the first character. */
function stringParts(text: string, col: number): StringPart[] {
	const parts: StringPart[] = [];
	let from = 0;
	for (const m of text.matchAll(INTERPOLATION)) {
		if (m.index > from)
			parts.push({ kind: "text", text: text.slice(from, m.index) });
		const path = (m[2] ?? "").split(".");
		const start = col + m.index;
		parts.push({
			kind: "data",
			...(m[1] ? { id: path.shift() } : {}),
			path,
			col: start,
			endCol: start + m[0].length,
		});
		from = m.index + m[0].length;
	}
	if (from < text.length) parts.push({ kind: "text", text: text.slice(from) });
	return parts;
}

function emit(
	state: LexState,
	type: TokenType,
	value: string,
	line: number,
	col: number,
	indentLevel: number,
	endCol: number = col + value.length,
): void {
	state.tokens.push({ type, value, line, col, endCol, indentLevel });
}
