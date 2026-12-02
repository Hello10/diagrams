/**
 * The tokens the ui diagram's source is read as. Only the ui diagram reads
 * through a tokenizer; the Mermaid diagrams read their source as text (see
 * `SourceParser`).
 */

export type TokenType =
	| "identifier" // A word: Stack, screen, band.name; a number or a ratio: 2, 1.5, 16/9; one of { } ; , - = and, for a list, ( )
	| "hook" // @name — a mode: @shows
	| "dollar" // $name — an event: $click
	| "hash" // #id — an instance handle, with what is read of it: #qty.value
	| "tilde" // ~name — an io operation, with its mode: ~band.loading
	| "string" // "double-quoted text"
	| "route" // /bands/:id — a screen's path, directly after an =
	| "arrow" // => — and an arrow that is not the language's, such as -->
	| "text" // The rest of a title, accTitle, or accDescr line, as written
	| "unknown" // A run of characters the language has no use for: [, &, a ( that follows no name
	| "indent" // Synthetic: emitted when indent level increases
	| "dedent" // Synthetic: emitted when indent level decreases
	| "newline" // Line boundary
	| "comment" // %% comment text
	| "directive"; // %%{...}%%

/** One run of a string: text as it stands, or `{path}`, the data shown in
 * its place. `id` is set when the path starts at a handle, `{#qty.value}`.
 * The columns are those of the braces. */
export type StringPart =
	| { kind: "text"; text: string }
	| { kind: "data"; id?: string; path: string[]; col: number; endCol: number };

export type Token = {
	type: TokenType;
	/** The token's text, without what marks its type: a string's quotes, a
	 * comment's `%%`, the sigil of a mode, an event, a handle, or an
	 * operation. */
	value: string;
	/** 1-indexed line number in the source. */
	line: number;
	/** 1-indexed column number of the token start. */
	col: number;
	/** 1-indexed column just past the token's source text. */
	endCol: number;
	/** Indentation depth of the line this token is on (0-based). */
	indentLevel: number;
	/** A word, a handle, or an operation, split at its dots: `band.name` is
	 * `["band", "name"]`. */
	path?: string[];
	/** A string's runs of text and the data between them. */
	parts?: StringPart[];
	/** A route's parameters: `/bands/:id` has `["id"]`. */
	params?: string[];
	/** A number's value, or a ratio's two: `16/9` has `[16, 9]`. */
	numbers?: number[];
};
