/**
 * The tokens the ui diagram's source is read as. Only the ui diagram reads
 * through a tokenizer; the Mermaid diagrams read their source as text (see
 * `SourceParser`).
 */

export type TokenType =
	| "identifier" // Any bare word: PascalCase, camelCase, lowercase, $param
	| "hook" // @-prefixed identifier: @onSignIn — navigation/action hooks
	| "string" // "double-quoted values"
	| "attribute" // key=value pairs
	| "arrow" // -->
	| "labeled-arrow" // -->|"label"|
	| "bracket" // [...] — screen state labels: [loading], [loaded]
	| "hash" // #id — instance handle in the UI diagram
	| "tilde" // ~name — an io operation in the UI diagram
	| "indent" // Synthetic: emitted when indent level increases
	| "dedent" // Synthetic: emitted when indent level decreases
	| "newline" // Line boundary
	| "comment" // %% comment text
	| "directive"; // %%{...}%%

export type Token = {
	type: TokenType;
	/** Raw text value of the token. For 'bracket': includes brackets, e.g. "[loading]". */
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
