/**
 * The tokens the ui diagram's source is read as. Only the ui diagram reads
 * through a tokenizer; the Mermaid diagrams read their source as text (see
 * `SourceParser`).
 */

export type TokenType =
	| "identifier" // Any bare word: Stack, screen, band.name, $click; a run of digits; one of { } ; , -
	| "hook" // @name — a mode: @shows
	| "string" // "double-quoted values"
	| "attribute" // key=value pairs
	| "arrow" // => — and an arrow that is not the language's, such as -->
	| "bracket" // (…) directly after a name — parameters, arguments, a value
	| "hash" // #id — an instance handle
	| "tilde" // ~name — an io operation
	| "text" // The rest of a title, accTitle, or accDescr line, as written
	| "unknown" // A run of characters the language has no use for: [, &, a stray (
	| "indent" // Synthetic: emitted when indent level increases
	| "dedent" // Synthetic: emitted when indent level decreases
	| "newline" // Line boundary
	| "comment" // %% comment text
	| "directive"; // %%{...}%%

export type Token = {
	type: TokenType;
	/** Raw text value of the token. For 'bracket': includes brackets, e.g. "(band)". */
	value: string;
	/** 1-indexed line number in the source. */
	line: number;
	/** 1-indexed column number of the token start. */
	col: number;
	/** 1-indexed column just past the token's source text. `value` can be
	 * shorter than that text: strings lose their quotes, comments their `%%`,
	 * handles and operations their sigil. */
	endCol: number;
	/** Indentation depth of the line this token is on (0-based). */
	indentLevel: number;
};
