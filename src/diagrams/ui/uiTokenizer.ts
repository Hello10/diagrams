import type { Token, TokenType } from "./uiTokens.ts";

// Two-spaces or a tab count as one indent level.
const INDENT_WIDTH = 2;

/** `=>` is the ui arrow. Any other run of dashes or equals signs that ends
 * in `>`, and two or more dashes, is an arrow as well (`-->`, `->`, `==>`,
 * `--`): not the language's, but one token, so where the parser wants `=>`
 * it can say which arrow it got. A lone `-` is punctuation. */
const ARROW = /[-=]+>|--+/y;

const NUMBER = /[0-9]+(\.[0-9]+)?/y;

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
 * The tokenizer works at the lexical level only: words, strings,
 * attributes, the arrow, the sigils, argument lists, comments,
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

	while (pos < raw.length) {
		// Skip spaces between tokens
		if (raw[pos] === " " || raw[pos] === "\t") {
			pos++;
			continue;
		}

		const col = colOffset + pos + 1; // 1-indexed

		ARROW.lastIndex = pos;
		const arrow = ARROW.exec(raw)?.[0];
		if (arrow) {
			emit(state, "arrow", arrow, lineNum, col, indentLevel);
			pos += arrow.length;
			continue;
		}

		// String: "..."
		if (raw[pos] === '"') {
			const closeQuote = raw.indexOf('"', pos + 1);
			if (closeQuote !== -1) {
				emit(
					state,
					"string",
					raw.slice(pos + 1, closeQuote),
					lineNum,
					col,
					indentLevel,
					colOffset + closeQuote + 2,
				);
				pos = closeQuote + 1;
			} else {
				// Unclosed string — consume to end of line
				emit(
					state,
					"string",
					raw.slice(pos + 1),
					lineNum,
					col,
					indentLevel,
					colOffset + raw.length + 1,
				);
				pos = raw.length;
			}
			continue;
		}

		// A list: `(` directly after a name, then items and `,` up to `)`.
		// Parameters, arguments, or the one value of a mode or an event:
		// `Card(band)`, `go Band(id=picked.id)`, `@playing(picked)`. In a list
		// `=` is a token of its own, between an argument's name and its value.
		if (raw[pos] === "(" && pos > 0 && isIdentChar(raw[pos - 1] ?? "")) {
			emit(state, "identifier", "(", lineNum, col, indentLevel);
			depth++;
			pos++;
			continue;
		}
		if (depth > 0 && (raw[pos] === ")" || raw[pos] === "=")) {
			emit(state, "identifier", raw[pos] ?? "", lineNum, col, indentLevel);
			if (raw[pos] === ")") depth--;
			pos++;
			continue;
		}

		// Handle: #id, an instance in a tree, with dotted segments
		// (`#qty.value`).
		if (raw[pos] === "#" && isIdentStart(raw[pos + 1] ?? "")) {
			const start = pos;
			pos++;
			while (pos < raw.length && isIdentChar(raw[pos] as string)) pos++;
			emit(
				state,
				"hash",
				raw.slice(start + 1, pos),
				lineNum,
				col,
				indentLevel,
				colOffset + pos + 1,
			);
			continue;
		}

		// Io operation: ~name, with dotted segments (`~signIn.error`).
		if (raw[pos] === "~" && isIdentStart(raw[pos + 1] ?? "")) {
			const start = pos;
			pos++;
			while (pos < raw.length && isIdentChar(raw[pos] as string)) pos++;
			emit(
				state,
				"tilde",
				raw.slice(start + 1, pos),
				lineNum,
				col,
				indentLevel,
				colOffset + pos + 1,
			);
			continue;
		}

		// Mode: @name. A module path written bare, `@scope/pkg`, has a `/` in it
		// and is an identifier. An `@` with no name after it is not a token.
		if (raw[pos] === "@" && isIdentStart(raw[pos + 1] ?? "")) {
			const start = pos;
			pos++; // skip @
			while (
				pos < raw.length &&
				raw[pos] !== " " &&
				raw[pos] !== "\t" &&
				raw[pos] !== "," &&
				raw[pos] !== ")" &&
				raw[pos] !== "(" &&
				raw[pos] !== "{" &&
				raw[pos] !== "}" &&
				raw[pos] !== ";"
			) {
				pos++;
			}
			const rawValue = raw.slice(start, pos);
			if (rawValue.includes("/")) {
				emit(state, "identifier", rawValue, lineNum, col, indentLevel);
			} else {
				emit(state, "hook", rawValue, lineNum, col, indentLevel);
			}
			continue;
		}

		// Identifier or attribute (key=value)
		if (isIdentStart(raw[pos] as string)) {
			const start = pos;
			while (pos < raw.length && isIdentChar(raw[pos] as string)) {
				pos++;
			}
			const word = raw.slice(start, pos);

			// Check for attribute: key=value. In a list the word is a name
			// and `=` follows as its own token.
			if (raw[pos] === "=" && depth === 0) {
				pos++; // skip '='
				let value: string;
				if (raw[pos] === '"') {
					const closeQuote = raw.indexOf('"', pos + 1);
					if (closeQuote !== -1) {
						value = raw.slice(pos + 1, closeQuote);
						pos = closeQuote + 1;
					} else {
						value = raw.slice(pos + 1);
						pos = raw.length;
					}
				} else {
					// An unquoted value ends at whitespace or at a statement or
					// block terminator, so `value=a.b;` and `{ k=v }` lex cleanly.
					// It ends at `(` too: what follows a name there is the list
					// of a call, `layout=AppShell(current=Search)`.
					const valueStart = pos;
					while (pos < raw.length && !" \t;}(".includes(raw[pos] as string))
						pos++;
					value = raw.slice(valueStart, pos);
				}
				emit(
					state,
					"attribute",
					`${word}=${value}`,
					lineNum,
					col,
					indentLevel,
					colOffset + pos + 1,
				);
			} else {
				emit(state, "identifier", word, lineNum, col, indentLevel);
			}
			continue;
		}

		// A number is a word: digits, with a decimal part or without. A
		// `when` case matches one, and an argument may be one.
		if (raw[pos] !== undefined && /[0-9]/.test(raw[pos] as string)) {
			const start = pos;
			NUMBER.lastIndex = pos;
			pos += NUMBER.exec(raw)?.[0].length ?? 1;
			emit(
				state,
				"identifier",
				raw.slice(start, pos),
				lineNum,
				col,
				indentLevel,
			);
			continue;
		}

		// Punctuation that is a token of its own. `{`, `}`, and `;` shape
		// blocks, `,` separates the items of a list, and the parser has a
		// message for a lone `-`.
		if (
			raw[pos] === "{" ||
			raw[pos] === "}" ||
			raw[pos] === ";" ||
			raw[pos] === "," ||
			raw[pos] === "-"
		) {
			const punctuation = raw[pos];
			if (punctuation) {
				emit(
					state,
					"identifier",
					punctuation,
					lineNum,
					colOffset + pos + 1,
					indentLevel,
				);
			}
			pos++;
			continue;
		}

		// A character the language has no use for. A run of them is one
		// token, but a paren is always one of its own: a `(` that follows no
		// name, a `)` with no list open.
		const last = state.tokens[state.tokens.length - 1];
		if (
			last?.type === "unknown" &&
			last.line === lineNum &&
			last.endCol === col &&
			!/[()]/.test(last.value + raw[pos])
		) {
			last.value += raw[pos];
			last.endCol++;
		} else {
			emit(state, "unknown", raw[pos] ?? "", lineNum, col, indentLevel);
		}
		pos++;
	}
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

function isIdentStart(ch: string): boolean {
	return /[a-zA-Z_$]/.test(ch);
}

function isIdentChar(ch: string): boolean {
	return /[a-zA-Z0-9_$.]/.test(ch);
}
