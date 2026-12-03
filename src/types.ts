import type { ThemeVariables } from "./style.ts";

// ─── Parse result ─────────────────────────────────────────────────────────────

export type ParseError = {
	message: string;
	line: number;
	col: number;
	severity: "error" | "warning";
	/** The document the error is in, when several are parsed together. */
	module?: string;
};

export type ParseResult<T extends DiagramAST> =
	/** Warnings, when any, ride along with a successful parse. */
	| { ok: true; ast: T; warnings?: ParseError[] }
	| { ok: false; errors: ParseError[]; partialAst?: T };

// ─── Base AST types ───────────────────────────────────────────────────────────

/**
 * Base type for all parsed diagram documents.
 * `type` matches `Diagram.type` — the opening keyword that identified this grammar.
 */
export type DiagramAST = {
	type: string;
	title?: string;
	accTitle?: string;
	accDescr?: string;
	/** The theme variables the document gives itself, in its front matter
	 * or an `init` directive. They are laid over the ones it is drawn with. */
	themeVariables?: Partial<ThemeVariables>;
};

/**
 * Base type for all element nodes within a diagram.
 * Diagram-type-specific fields are declared in subtypes — never added here.
 */
export type BaseElementNode = {
	id: string;
	type: string;
	/** Quoted string content of the element, if any. */
	content?: string;
	/** Open key=value attribute pairs. Values are unvalidated strings. */
	attributes: Record<string, string>;
	/** Bare word flags (e.g. bold, primary, disabled). */
	flags: string[];
	/** Child element IDs (for container elements). */
	children?: string[];
};

// ─── Render options ───────────────────────────────────────────────────────────

/** What a drawn thing is: its `kind`, and the fields that name it. A story
 * draws `element` (`interface`, `element`), `reference` (`type`, `id`),
 * `scenario` (`name`), and `event` (`name`). */
export type Identity = { kind: string } & Record<string, string | undefined>;

/** Where a drawn thing leads. */
export type Link = { href: string; title?: string };

export type RenderOptions = {
	/** The faces and colours to draw in, laid over the default ones. A
	 * diagram's own `themeVariables` are laid over these. */
	themeVariables?: Partial<ThemeVariables>;
	/** The link for a drawn thing, when it has one. The library knows what
	 * it drew, never where that lives: whoever shows the diagram says. */
	link?: (identity: Identity) => Link | string | undefined;
};

// The `Diagram<AST>` extension contract has moved to ./Diagram.ts as an
// abstract class. Import it from there.
