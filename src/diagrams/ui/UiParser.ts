import type { ParseError, ParseResult } from "../../types.ts";
import { getUiLibraryAdapter } from "./uiAdapters.ts";
import {
	canBeReadInto,
	componentUsed,
	instancesIn,
	readsInto,
	type UiDocumentOf,
	type UiReads,
} from "./uiReads.ts";
import { UiTokenParser } from "./UiTokenParser.ts";
import type { Token } from "./uiTokens.ts";
import {
	renderValue,
	UI_ATTRIBUTE_KINDS,
	UI_IO_MODES,
	UI_STANDARD_ELEMENTS,
	UI_STANDARD_MODULE,
	UI_UNIVERSAL_EVENT,
	UI_UNIVERSAL_FLAGS,
	type UiAction,
	type UiApi,
	type UiArgs,
	type UiAST,
	type UiCase,
	type UiComponent,
	type UiCondition,
	type UiContent,
	type UiData,
	type UiHandler,
	type UiImport,
	type UiImportedDecl,
	type UiIo,
	type UiIoMode,
	type UiMode,
	type UiNode,
	type UiOverride,
	type UiTheme,
	type UiValue,
} from "./uiTypes.ts";

export const KEYWORDS = new Set([
	"ui",
	"use",
	"api",
	"in",
	"out",
	"screen",
	"component",
	"layout",
	"list",
	"as",
	"modal",
	"when",
	"else",
	"end",
	"go",
	"title",
	"accTitle",
	"accDescr",
	...UI_IO_MODES,
]);

/** What a message calls a value of each kind. */
const KIND_NAMES: Record<UiValue["kind"], string> = {
	text: "text",
	number: "a number",
	ratio: "a ratio",
	name: "a name",
	list: "a list",
	call: "a call",
	data: "data",
	handle: "a handle",
};

/** Words from earlier drafts of the language, with what replaced them. */
const RETIRED: Record<string, string> = {
	state: "modes are declared on the header: `component Name @a @b`",
	entry: "the screen whose route is / is where the app opens",
	repeat: "`list data as item … end`",
	reads: "`in ~name(args)`",
	writes: "`out ~name(args)`",
	read: "`in ~name(args)`",
	write: "`out ~name(args)`",
	load: "`in ~name(args)`",
	send: "`out ~name(args)`",
	emit: "an action: `=> $event(value)`",
	emits: "a handler on the element: `$click => $open(band)`",
	on: "a handler on the element: `$event => action`",
	if: "`when`",
	done: "`ready`",
	failed: "`error`",
	pending: "`loading`",
	initial: "the first mode declared on the header is the start",
};

const IO_MODES = new Set<string>(UI_IO_MODES);

type Phase = "io" | "tree" | "whens";

/** Another document's AST, as parsed before its checks, for the
 * declarations an importer checks against. Undefined when the module is
 * not a document in reach. */
export type UiDocumentLookup = (module: string) => UiAST | undefined;

/** A `use` target once its module is known: an element module (the
 * standard library or a registered adapter), a document, or neither. */
type ModuleKind =
	| { kind: "elements" }
	| { kind: "document"; ast: UiAST }
	| { kind: "unresolved" };

export class UiParser extends UiTokenParser<UiAST> {
	private uses: UiImport[] = [];
	private apis: UiApi[] = [];
	private io: UiIo[] = [];
	private components: Record<string, UiComponent> = {};
	private order: string[] = [];
	private meta: { title?: string; accTitle?: string; accDescr?: string } = {};
	private theme?: Partial<UiTheme>;
	private keyCounter = 0;

	private nodeTokens = new Map<UiNode, Token>();
	private caseTokens = new Map<UiCase, Token>();
	private overrideTokens = new Map<UiOverride, Token>();
	private ioTokens = new Map<UiIo, Token>();
	private handlerTokens = new Map<UiHandler, Token>();
	/** Nodes whose line lost a handler to a parse error. What that handler
	 * would have handled is unknown, so no check is built on its absence. */
	private broken = new Set<UiNode>();
	private actionTokens = new Map<UiAction, Token>();
	private componentTokens = new Map<UiComponent, Token>();
	private layoutTokens = new Map<UiComponent, Token>();
	private modeTokens = new Map<UiMode, Token>();
	/** Where each argument's value was written, by the value. */
	private valueTokens = new Map<UiValue, Token>();
	/** Each declared name the document refers to, as written, with the
	 * segments its token had: `Tickets.Show` is `["Tickets", "Show"]`. */
	private written = new Map<string, string[]>();

	/** Parse and check a document on its own: imports from other documents
	 * are accepted unresolved, with a warning on the `use` line. */
	parse(): ParseResult<UiAST> {
		const ast = this.parseDocument();
		this.check(ast, () => undefined);
		this.checkUses(ast, () => undefined);
		return this.result(ast);
	}

	/** The syntactic pass alone: declarations, trees, and what is local to
	 * each component. Nothing here looks past this document, so a set of
	 * documents can all be read before any is checked. */
	parseDocument(): UiAST {
		this.skipTrivia();
		const first = this.peek();
		if (first?.type === "identifier" && first.value.toLowerCase() === "ui") {
			this.consume();
			this.skipToEndOfLine();
		}

		while (!this.isAtEnd()) {
			this.skipTrivia();
			const token = this.peek();
			if (!token) break;
			if (token.type === "identifier" && token.value === "end") {
				this.consume();
				this.consumeIf("newline");
				if (token.indentLevel > 0 && !this.isAtEnd()) {
					// The document's own end is at the margin; an indented one
					// here is left over from a block above it.
					this.error(`Extra end on line ${token.line}`, token);
					continue;
				}
				break;
			}
			this.parseTopLevel();
		}

		const ast: UiAST = {
			type: "ui",
			uses: this.uses,
			apis: this.apis,
			io: this.io,
			components: this.components,
			order: this.order,
			imports: {},
		};
		if (this.theme) ast.theme = this.theme;
		if (this.meta.title) ast.title = this.meta.title;
		if (this.meta.accTitle) ast.accTitle = this.meta.accTitle;
		if (this.meta.accDescr) ast.accDescr = this.meta.accDescr;

		// What a component emits depends on its own actions alone, and an
		// importer checks its handlers against it, so it is known here.
		for (const name of ast.order) {
			const component = ast.components[name];
			if (component) this.computeEmits(component);
		}
		return ast;
	}

	/** The checks: every name resolves, every argument is supplied, every
	 * emit is heard. `lookup` supplies the other documents a `use` line may
	 * name; the errors land in this parser, for `result()`. */
	check(ast: UiAST, lookup: UiDocumentLookup): void {
		this.finish(ast, lookup);
	}

	/** The check that looks inside the components a document uses: where a
	 * component reads into a parameter, `{item.name}`, every use gives that
	 * parameter something that can be read into. It follows a parameter
	 * from one component into the next, across documents, so it runs once
	 * every document in reach has had its own `check`. */
	checkUses(ast: UiAST, lookup: UiDocumentLookup): void {
		const documentOf: UiDocumentOf = (module, from) =>
			module === from.module ? from : lookup(module);
		for (const name of ast.order) {
			const component = ast.components[name];
			if (!component) continue;
			for (const node of instancesIn(component)) {
				const used = componentUsed(node, ast, documentOf);
				if (!used) continue;
				this.checkReadable(
					node.name ?? used.component.name,
					node.args,
					readsInto(used.component, used.doc, documentOf),
					this.nodeTokens.get(node),
				);
			}
			// A screen uses its layout the same way.
			const layout = component.layout;
			if (!layout || component.usesLayout === undefined) continue;
			const home =
				component.usesLayoutModule === undefined
					? ast
					: documentOf(component.usesLayoutModule, ast);
			const used = home?.components[component.usesLayout];
			if (!used || !home) continue;
			this.checkReadable(
				layout.name,
				layout.args,
				readsInto(used, home, documentOf),
				this.layoutTokens.get(component),
			);
		}
	}

	/** One use: each argument the component reads into is data, or what is
	 * read of an instance. Text, a number, a ratio, and a Name have nothing
	 * inside them to read. */
	private checkReadable(
		name: string,
		args: UiArgs,
		reads: UiReads,
		use: Token | undefined,
	): void {
		for (const [key, value] of Object.entries(args)) {
			const path = reads.get(key);
			if (!path || canBeReadInto(value)) continue;
			this.error(
				`${name} reads ${path.join(".")}, but ${key} is ${renderValue(value)} here: ${KIND_NAMES[value.kind]} has no "${path[1]}"`,
				this.valueTokens.get(value) ?? use,
			);
		}
	}

	/** Every error and warning so far. */
	collect(): ParseError[] {
		return this.errors;
	}

	// ─── Top level ─────────────────────────────────────────────────────────────

	private parseTopLevel(): void {
		const token = this.peek();
		if (!token) return;
		if (token.type === "directive") {
			this.consume();
			this.parseDirective(token);
			this.endStatement();
			return;
		}
		if (token.type === "dollar") {
			this.error(`Unknown keyword "${shown(token)}"`, token);
			this.skipToEndOfLine();
			return;
		}
		if (token.type !== "identifier") {
			this.error(
				`Unexpected ${token.type} "${shown(token)}" at top level`,
				token,
			);
			this.skipToEndOfLine();
			return;
		}
		switch (token.value) {
			case "use":
				this.parseUse();
				return;
			case "api":
				this.parseApi();
				return;
			case "in":
			case "out":
				if (token.value === "out")
					this.error("Document-level io is `in` only: app data", token);
				this.parseIo(this.io);
				return;
			case "screen":
				this.parseComponentDecl("screen");
				return;
			case "component":
				this.parseComponentDecl("component");
				return;
			case "layout":
				this.parseComponentDecl("layout");
				return;
			case "title":
			case "accTitle":
			case "accDescr":
				this.consume();
				this.parseMeta(token.value as "title" | "accTitle" | "accDescr");
				return;
		}
		if (isPascal(token.value)) {
			this.error(
				`"${shown(token)}" must be inside a screen, layout, or component`,
				token,
			);
		} else if (RETIRED[token.value]) {
			this.error(
				`"${shown(token)}" is not a keyword; ${RETIRED[token.value]}`,
				token,
			);
		} else {
			this.error(`Unknown keyword "${shown(token)}"`, token);
		}
		this.skipToEndOfLine();
	}

	/** `%%{theme ink=#002676 accent=#FDB515}%%`: the directive name, then
	 * key=value pairs in the language's own form. */
	private parseDirective(token: Token): void {
		const inner = token.value.replace(/^%%\{/, "").replace(/\}%%$/, "").trim();
		const [name, ...pairs] = inner.split(/\s+/).filter(Boolean);
		if (name !== "theme") {
			this.error(
				`Unknown directive "${name ?? ""}"; the ui diagram takes \`%%{theme ink=… accent=…}%%\``,
				token,
			);
			return;
		}
		const theme: Partial<UiTheme> = { ...this.theme };
		for (const pair of pairs) {
			const eq = pair.indexOf("=");
			const key = eq === -1 ? pair : pair.slice(0, eq);
			const value = eq === -1 ? "" : pair.slice(eq + 1);
			if (key !== "ink" && key !== "accent") {
				this.error(
					`theme has no setting "${key}"; it takes ink and accent`,
					token,
				);
				continue;
			}
			if (!/^#[0-9A-Fa-f]{3,8}$/.test(value)) {
				this.error(`theme ${key} is a hex color, got "${value}"`, token);
				continue;
			}
			theme[key] = value;
		}
		this.theme = theme;
	}

	/** `title Text`: the rest of the line is the text, as written. */
	private parseMeta(field: "title" | "accTitle" | "accDescr"): void {
		const text = this.consumeIf("text");
		if (text) this.meta[field] = text.value;
		if (!this.atStatementEnd()) {
			this.error(
				`${field} is a line of its own: \`${field} Text\``,
				this.peek(),
			);
			this.skipStatement();
		}
		this.endStatement();
	}

	/** `use "<module>" A, B` or `use "<module>" as X`. The module is a
	 * quoted string; a bare path is accepted too. */
	private parseModule(keyword: Token): string | undefined {
		const t = this.peek();
		if (t?.type === "string" || t?.type === "identifier") {
			this.consume();
			return t.value;
		}
		this.error(`Expected a module after ${keyword.value}: "@scope/name"`, t);
		this.skipToEndOfLine();
		return undefined;
	}

	private parseUse(): void {
		const keyword = this.consume("identifier", "use");
		const module = this.parseModule(keyword);
		if (module === undefined) return;
		const next = this.peek();
		if (next?.type === "identifier" && next.value === "as") {
			this.consume();
			const alias = this.peek();
			if (alias?.type !== "identifier" || !isPascal(alias.value)) {
				this.error("Expected a PascalCase alias after as", alias ?? next);
				this.skipToEndOfLine();
				return;
			}
			this.consume();
			this.uses.push({ kind: "namespace", module, alias: alias.value });
			this.endStatement();
			return;
		}
		const names: string[] = [];
		this.separated(
			'`use "@mod" A, B`',
			() => !this.atStatementEnd(),
			() => {
				const t = this.consume();
				if (t.type === "identifier" && isPascal(t.value)) {
					names.push(t.value);
					return true;
				}
				this.unexpected(
					t,
					(what) => `Expected an element or component name, got "${what}"`,
				);
				return false;
			},
		);
		this.endStatement();
		if (names.length === 0) {
			this.error(
				'use imports names (`use "@mod" A, B`) or a namespace (`use "@mod" as X`)',
				keyword,
			);
			return;
		}
		this.uses.push({ kind: "named", module, names });
	}

	/** `api "<module>" name, …`: operations by name, or none when the
	 * module is a formal source. */
	private parseApi(): void {
		const keyword = this.consume("identifier", "api");
		const module = this.parseModule(keyword);
		if (module === undefined) return;
		const names: string[] = [];
		this.separated(
			'`api "@mod" a, b`',
			() => !this.atStatementEnd(),
			() => {
				const t = this.consume();
				if (t.type === "identifier" && isLower(t.value)) {
					names.push(t.value);
					return true;
				}
				if (t.type === "tilde")
					this.error(
						`Operations are listed bare in api: ${shown(t)}; the sigil goes where one is used`,
						t,
					);
				else
					this.unexpected(
						t,
						(what) => `Expected an operation name, got "${what}"`,
					);
				return false;
			},
		);
		this.endStatement();
		this.apis.push({ module, names });
	}

	private parseComponentDecl(kind: "screen" | "component" | "layout"): void {
		const isScreen = kind === "screen";
		const keyword = this.consume();
		const nameToken = this.peek();
		if (nameToken?.type !== "identifier" || !isPascal(nameToken.value)) {
			this.error(
				`Expected a PascalCase name after ${keyword.value}`,
				nameToken ?? keyword,
			);
			this.skipToEndOfLine();
			return;
		}
		this.consume();
		const component: UiComponent = {
			name: nameToken.value,
			routeParams: [],
			params: [],
			modes: [],
			io: [],
			tree: [],
			whens: [],
			emits: {},
			scope: [],
		};
		if (kind === "layout") component.isLayout = true;
		this.componentTokens.set(component, nameToken);

		if (this.atList()) {
			const list = this.parseItems();
			component.params = list.items.map(written);
			for (const item of list.items) {
				if (!isName(item))
					this.error(
						`Parameters are lowercase names, got "${written(item)}"`,
						item.token,
					);
			}
			if (isScreen)
				this.error("Screens take route params, not parameters", list.open);
		}

		while (!this.atStatementEnd() && this.peek()?.value !== "{") {
			const routeKey = this.atPair("route");
			if (routeKey) {
				const pair = this.readPair();
				if (!isScreen) this.error("Only screens have a route", routeKey);
				if (pair) {
					if (pair.value.type !== "route")
						this.error(
							"A route is a path that starts with a slash: `route=/bands/:id`",
							pair.value,
						);
					component.route = pair.value.value;
					component.routeParams = pair.value.params ?? [];
				}
				this.rejectCall("route");
				continue;
			}
			const layoutKey = this.atPair("layout");
			if (layoutKey) {
				const pair = this.readPair();
				if (!isScreen) this.error("Only screens name a layout", layoutKey);
				if (!pair) continue;
				const list = this.atList()
					? this.parseItems()
					: { items: [], sound: true };
				if (!isWord(pair.value) || !isPascal(pair.value.value)) {
					this.error(
						"layout= names a layout, with arguments in parens: `layout=AppShell(current=Search)`",
						layoutKey,
					);
					continue;
				}
				component.layout = {
					kind: "call",
					name: this.named(pair.value),
					args: this.args(list),
				};
				this.layoutTokens.set(component, layoutKey);
				continue;
			}
			const t = this.consume();
			if (t.type === "hook") {
				const mode: UiMode = { name: t.value };
				if (!isLower(mode.name))
					this.error(`Mode names are lowercase: @${mode.name}`, t);
				if (this.atList()) {
					const param = this.one(
						`A mode takes at most one parameter: @${mode.name}(name)`,
						isName,
					);
					if (param) mode.param = param.value.value;
				}
				if (component.modes.some((m) => m.name === mode.name))
					this.error(`Duplicate mode @${mode.name}`, t);
				component.modes.push(mode);
				this.modeTokens.set(mode, t);
				continue;
			}
			this.unexpected(
				t,
				(what) => `Unexpected "${what}" on ${keyword.value} line`,
			);
		}
		if (isScreen && component.route === undefined) {
			this.error(
				`screen ${component.name} needs a route: \`screen ${component.name} route=/path\``,
				nameToken,
			);
		}

		if (this.components[component.name]) {
			this.error(`Duplicate declaration "${component.name}"`, nameToken);
		}
		this.components[component.name] = component;
		this.order.push(component.name);

		const phase = { current: "io" as Phase };
		this.parseBlock(
			() => this.parseBodyStatement(component, phase),
			keyword,
			`${kind} ${component.name}`,
		);
	}

	// ─── Component body ────────────────────────────────────────────────────────

	/** A body reads top down: io, then the tree, then component-level
	 * `when`. The order is enforced so a reader meets every name before it
	 * is used. */
	private parseBodyStatement(
		component: UiComponent,
		phase: { current: Phase },
	): void {
		const token = this.peek();
		if (!token) return;
		if (token.type === "hash") {
			this.error(
				`An override goes in a component-level when: \`when … => { #${token.path?.[0]} … }\``,
				token,
			);
			this.skipStatement();
			return;
		}
		if (token.type === "hook") {
			this.error(
				`Modes are declared on the header: \`${component.isLayout ? "layout" : component.route !== undefined ? "screen" : "component"} ${component.name} … ${shown(token)}\``,
				token,
			);
			this.skipStatement();
			return;
		}
		if (token.type === "tilde") {
			this.error(
				`An operation is declared with in or out: \`in ~${shown(token)}\``,
				token,
			);
			this.skipStatement();
			return;
		}
		if (token.type === "dollar") {
			this.error(`Unknown keyword "${shown(token)}"`, token);
			this.skipStatement();
			return;
		}
		if (token.type !== "identifier") {
			this.error(`Unexpected ${token.type} "${shown(token)}"`, token);
			this.skipStatement();
			return;
		}
		switch (token.value) {
			case "in":
			case "out":
				if (phase.current !== "io")
					this.error(
						`in and out declarations go before the tree in ${component.name}`,
						token,
					);
				this.parseIo(component.io);
				return;
			case "when": {
				const when = this.parseWhen();
				if (!when) return;
				if (when.level === "overrides") {
					phase.current = "whens";
					component.whens.push(when.node);
				} else {
					if (phase.current === "whens")
						this.error(
							"The tree comes before component-level when blocks",
							token,
						);
					else phase.current = "tree";
					component.tree.push(when.node);
				}
				return;
			}
			case "list":
			case "modal":
				break;
			case "use":
			case "api":
			case "screen":
			case "component":
			case "layout":
				this.error(`${shown(token)} is only valid at the top level`, token);
				this.skipStatement();
				return;
		}
		if (
			token.value === "list" ||
			token.value === "modal" ||
			isPascal(token.value)
		) {
			if (phase.current === "whens")
				this.error("The tree comes before component-level when blocks", token);
			else phase.current = "tree";
			const node = this.parseTreeStatement();
			if (node) component.tree.push(node);
			return;
		}
		if (RETIRED[token.value]) {
			this.error(
				`"${shown(token)}" is not a keyword; ${RETIRED[token.value]}`,
				token,
			);
			this.skipStatement();
			this.skipBlock();
			return;
		}
		if (isLower(token.value)) {
			this.error(
				`"${shown(token)}" is a bare name; a line starts with a keyword, a Type, #handle, or @mode`,
				token,
			);
			this.skipStatement();
			return;
		}
		this.error(`Unknown keyword "${shown(token)}"`, token);
		this.skipStatement();
	}

	// ─── Io ────────────────────────────────────────────────────────────────────

	/** `in ~name(args)` / `out ~name(args)`, with an optional block of
	 * outcome lines, `ready => go Search`. */
	private parseIo(target: UiIo[]): void {
		const keyword = this.consume();
		const kind = keyword.value as "in" | "out";
		const nameToken = this.peek();
		if (nameToken?.type !== "tilde") {
			this.error(
				`${kind} declares an operation by its sigil: \`${kind} ~name\``,
				nameToken ?? keyword,
			);
			this.skipStatement();
			return;
		}
		this.consume();
		const [name = "", ...rest] = nameToken.path ?? [];
		if (rest.length > 0) {
			this.error(
				`A declaration names the operation alone: ~${name}`,
				nameToken,
			);
		}
		const io: UiIo = {
			kind,
			name,
			args: {},
			outcomes: [],
		};
		this.ioTokens.set(io, nameToken);
		if (this.atList()) io.args = this.args(this.parseItems());
		while (!this.atStatementEnd() && this.peek()?.value !== "{") {
			const t = this.consume();
			if (t.type === "identifier" && t.value === "idle") {
				this.error(
					"idle is not a word; an in runs on entry and when an argument changes",
					t,
				);
				continue;
			}
			this.unexpected(t, (what) => `Unexpected "${what}" after ~${io.name}`);
		}
		target.push(io);
		if (this.peek()?.value === "{" || this.indentedBlockAhead()) {
			this.parseBlock(
				() => this.parseOutcome(io),
				keyword,
				`${kind} ~${io.name}`,
			);
			return;
		}
		this.endStatement();
	}

	private parseOutcome(io: UiIo): void {
		const token = this.peek();
		if (!token) return;
		if (token.type !== "identifier" || !IO_MODES.has(token.value)) {
			if (token.type === "hash" || isPascal(token.value)) {
				this.error(
					`An io block holds outcomes only (\`ready => action\`); what ~${io.name} looks like goes in the tree under \`when ~${io.name}.loading\``,
					token,
				);
			} else {
				this.error(
					`Expected an io mode (${UI_IO_MODES.join(", ")}) in ~${io.name}, got "${shown(token)}"`,
					token,
				);
			}
			this.skipStatement();
			return;
		}
		this.consume();
		const arrow = this.peek();
		if (arrow?.type !== "arrow") {
			this.error(
				`An outcome is \`${shown(token)} => action\`${arrow?.value === "{" ? "; overrides go in the tree under when" : ""}`,
				arrow ?? token,
			);
			this.skipStatement();
			this.skipBlock();
			return;
		}
		this.consume();
		this.checkArrow(arrow);
		if (this.peek()?.value === "{") {
			this.error(
				`An outcome is \`${shown(token)} => action\`; what ~${io.name} looks like while ${shown(token)} goes in the tree under \`when ~${io.name}.${shown(token)}\``,
				this.peek(),
			);
			this.skipBlock();
			return;
		}
		const action = this.parseAction();
		if (!action) return;
		io.outcomes.push({ mode: token.value as UiIoMode, action });
		this.finishStatement();
	}

	// ─── Tree ──────────────────────────────────────────────────────────────────

	/** One line of a tree and what hangs under it. */
	private parseTreeStatement(): UiNode | undefined {
		const token = this.peek();
		if (!token) return undefined;
		if (token.type === "identifier") {
			if (token.value === "when") {
				const when = this.parseWhen();
				if (!when) return undefined;
				if (when.level === "overrides") {
					this.error(
						"Overrides belong in a component-level when, after the tree",
						token,
					);
					return undefined;
				}
				return when.node;
			}
			if (token.value === "list") return this.parseList();
			if (token.value === "modal") return this.parseModal();
			if (isPascal(token.value)) return this.parseNode();
			if (RETIRED[token.value]) {
				this.error(
					`"${shown(token)}" is not a keyword; ${RETIRED[token.value]}`,
					token,
				);
			} else if (isLower(token.value)) {
				this.error(
					`"${shown(token)}" is not an element; a tree line starts with a Type, list, modal, or when`,
					token,
				);
			} else {
				this.error(`Unexpected "${shown(token)}" in tree`, token);
			}
			this.skipStatement();
			return undefined;
		}
		if (token.type === "hash") {
			this.error(
				`#${shown(token)} is a reference; an override goes in a component-level when`,
				token,
			);
		} else if (token.type === "dollar") {
			this.error(`Unexpected "${shown(token)}" in tree`, token);
		} else {
			this.error(`Unexpected ${token.type} "${shown(token)}" in tree`, token);
		}
		this.skipStatement();
		return undefined;
	}

	private newNode(kind: UiNode["kind"], head: Token): UiNode {
		const node: UiNode = {
			key: `n${this.keyCounter++}`,
			kind,
			words: [],
			pairs: {},
			args: {},
			attributes: {},
			flags: [],
			handlers: [],
			children: [],
		};
		this.nodeTokens.set(node, head);
		return node;
	}

	/** `Type ["content"] [(args)] [#handle] [key=value …] [flag …]
	 * [$event[(param)] => action …]`, then children. */
	private parseNode(): UiNode | undefined {
		const head = this.consume();
		const node = this.newNode("instance", head);
		node.name = this.named(head);
		if (this.atList()) node.args = this.args(this.parseItems());
		this.parseNodeTail(node);
		this.parseChildren(node);
		return node;
	}

	private parseNodeTail(node: UiNode): void {
		while (!this.atStatementEnd() && this.peek()?.value !== "{") {
			const t = this.peek();
			if (!t) return;
			if (t.type === "dollar") {
				const handler = this.parseHandler();
				if (handler) node.handlers.push(handler);
				else this.broken.add(node);
				continue;
			}
			if (this.atPair()) {
				const pair = this.readPair();
				if (!pair) continue;
				const key = pair.key.value;
				const value = this.attributeValue(key, pair.value);
				if (key === "id") this.error("Ids are written #name", pair.key);
				else if (key === "data")
					this.error(
						'data= is gone: content is `"{path}"`, media is `src=path`',
						pair.key,
					);
				else node.pairs[key] = value;
				continue;
			}
			this.consume();
			if (t.type === "string") {
				if (node.content !== undefined)
					this.error("One content string per line", t);
				node.content = contentOf(t);
				continue;
			}
			if (t.type === "hash") {
				if ((t.path?.length ?? 0) > 1)
					this.error(`A handle is declared bare: #${t.path?.[0]}`, t);
				else if (node.id !== undefined) this.error("One #id per instance", t);
				else node.id = t.value;
				continue;
			}
			if (t.type === "arrow") {
				this.error(
					`An arrow follows an event: \`$click ${shown(t)} action\``,
					t,
				);
				this.skipStatement();
				return;
			}
			if (t.type === "hook") {
				this.error(
					`A mode is set on an instance in an override: \`#handle ${shown(t)}\`; on the tree line it means nothing`,
					t,
				);
				continue;
			}
			if (isPunctuation(t, "(")) {
				this.error("Arguments go directly after the name: `Nav(current)`", t);
				this.skipList();
				continue;
			}
			if (
				t.type === "identifier" &&
				isLower(t.value) &&
				!KEYWORDS.has(t.value)
			) {
				if (RETIRED[t.value]) {
					this.error(`"${shown(t)}" is not a keyword; ${RETIRED[t.value]}`, t);
					this.skipStatement();
					return;
				}
				node.words.push(t.value);
				continue;
			}
			const name = node.name ?? node.kind;
			this.error(
				t.type === "identifier" && node.content === undefined
					? `Unexpected "${shown(t)}" on ${name} line; text is quoted: ${name} "…"`
					: `Unexpected "${shown(t)}" on ${name} line`,
				t,
			);
			this.skipStatement();
			return;
		}
	}

	/** `list <data> as <item> [direction=row]` with a body. */
	private parseList(): UiNode | undefined {
		const head = this.consume();
		const node = this.newNode("list", head);
		const data = this.peek();
		if (
			data?.type !== "identifier" ||
			!isLowerPath(data.value) ||
			KEYWORDS.has(data.value)
		) {
			this.error(
				"list needs the data to repeat over: `list results as band`",
				data ?? head,
			);
			this.skipStatement();
			this.skipBlock();
			return undefined;
		}
		this.consume();
		node.data = { kind: "data", path: data.path ?? [] };
		const as = this.peek();
		if (as?.type !== "identifier" || as.value !== "as") {
			this.error(
				`list names its item with as: \`list ${shown(data)} as item\``,
				as ?? data,
			);
			this.skipStatement();
			this.skipBlock();
			return undefined;
		}
		this.consume();
		const item = this.peek();
		if (
			item?.type !== "identifier" ||
			!isLower(item.value) ||
			KEYWORDS.has(item.value)
		) {
			this.error("Expected an item name after as", item ?? as);
			this.skipStatement();
			this.skipBlock();
			return undefined;
		}
		this.consume();
		node.item = item.value;
		while (!this.atStatementEnd() && this.peek()?.value !== "{") {
			if (this.atPair()) {
				const pair = this.readPair();
				if (!pair) continue;
				node.pairs[pair.key.value] = this.attributeValue(
					pair.key.value,
					pair.value,
				);
				continue;
			}
			const t = this.consume();
			if (t.type === "hash") {
				this.error(
					"A list takes no handle; its items are addressed through the item name",
					t,
				);
				continue;
			}
			this.unexpected(t, (what) => `Unexpected "${what}" on list line`);
		}
		this.parseChildren(node);
		if (node.children.length === 0)
			this.error("list needs a body: the tree drawn for each item", head);
		return node;
	}

	private parseModal(): UiNode | undefined {
		const head = this.consume();
		const node = this.newNode("modal", head);
		while (!this.atStatementEnd() && this.peek()?.value !== "{") {
			const t = this.consume();
			this.unexpected(t, (what) => `Unexpected "${what}" on modal`);
		}
		this.parseChildren(node);
		if (node.children.length === 0) this.error("modal needs a body", head);
		return node;
	}

	private parseChildren(node: UiNode): void {
		const head = this.nodeTokens.get(node);
		const label = node.name ?? node.kind;
		// A standard leaf element (Text, Button, Input, …) has no body. A
		// line indented under one is the next line of the enclosing block,
		// which is what the author meant; a brace body is an error.
		if (node.kind === "instance" && node.name && this.standardLeaf(node.name)) {
			if (this.peek()?.value === "{") {
				this.error(`${label} takes no children`, this.peek());
				this.skipBlock();
				return;
			}
			this.endStatement();
			return;
		}
		if (this.peek()?.value === "{") {
			this.parseBlock(() => this.parseChildStatement(node), head, label);
			return;
		}
		if (!this.indentedBlockAhead()) {
			this.endStatement();
			return;
		}
		this.parseBlock(() => this.parseChildStatement(node), head, label);
	}

	/** Is `name` a standard element that draws no children? Known from the
	 * imports alone, so it holds while the tree is still being read. */
	private standardLeaf(name: string): boolean {
		const { alias, name: bare } = this.aliased(name);
		for (const use of this.uses) {
			if (use.module !== UI_STANDARD_MODULE) continue;
			const hit =
				use.kind === "named"
					? alias === undefined && use.names.includes(bare)
					: alias === use.alias;
			if (!hit) continue;
			const contract = UI_STANDARD_ELEMENTS[bare];
			return (
				!!contract &&
				contract.type !== "stack" &&
				contract.type !== "dialog" &&
				contract.type !== "outlet"
			);
		}
		return false;
	}

	private parseChildStatement(parent: UiNode): void {
		const child = this.parseTreeStatement();
		if (child) parent.children.push(child);
	}

	// ─── when ──────────────────────────────────────────────────────────────────

	/** `when [subject]` and its cases. A `when` is a block like any other;
	 * each case is `condition => result`. In the tree the result is one
	 * tree line, with its own block when it has one; at component level it
	 * is an override block. Which one a `when` is follows from its first
	 * case, and the rest must agree. */
	private parseWhen():
		| { node: UiNode; level: "tree" | "overrides" }
		| undefined {
		const head = this.consume("identifier", "when");
		const node = this.newNode("when", head);
		node.cases = [];
		const subject = this.peek();
		if (subject && !this.atStatementEnd() && subject.value !== "{") {
			if (
				subject.type === "identifier" &&
				isLowerPath(subject.value) &&
				!KEYWORDS.has(subject.value)
			) {
				this.consume();
				node.subject = { kind: "data", path: subject.path ?? [] };
			} else if (subject.type === "arrow") {
				this.error(
					"when has no condition of its own; each case does: `when` then `cond => result` lines",
					subject,
				);
				this.skipStatement();
				this.skipBlock();
				return undefined;
			} else {
				this.error(
					`when takes a data path as its subject, or nothing; got "${shown(subject)}"`,
					subject,
				);
				this.skipStatement();
			}
		}
		const state: { level?: "tree" | "overrides"; sawElse: boolean } = {
			sawElse: false,
		};
		this.parseBlock(() => this.parseCase(node, state), head, "when");
		if (node.cases.length === 0)
			this.error("when needs at least one case", head);
		return { node, level: state.level ?? "tree" };
	}

	private parseCase(
		when: UiNode,
		state: { level?: "tree" | "overrides"; sawElse: boolean },
	): void {
		const t = this.peek();
		if (!t) return;
		if (state.sawElse) this.error("else is the last case of a when", t);
		const condition = this.parseCondition(when.subject !== undefined);
		if (!condition) {
			this.skipStatement();
			return;
		}
		if (condition.kind === "else") state.sawElse = true;
		const arrow = this.peek();
		if (arrow?.type !== "arrow") {
			this.error(
				"A case is `condition => result`",
				arrow && !this.atStatementEnd() ? arrow : t,
			);
			this.skipStatement();
			return;
		}
		this.consume();
		this.checkArrow(arrow);
		const kase: UiCase = { condition, nodes: [], overrides: [] };
		this.caseTokens.set(kase, t);

		const next = this.peek();
		const overrides =
			next?.value === "{" ||
			(this.atStatementEnd() && this.nextLineStartsWith("hash"));
		if (overrides) {
			if (state.level === "tree")
				this.error(
					"This when draws tree lines; overrides go in a component-level when",
					next,
				);
			state.level = state.level ?? "overrides";
			this.parseBlock(
				() => {
					const o = this.peek();
					if (o?.type !== "hash") {
						this.error(
							o && isPascal(o.value)
								? `"${shown(o)}" is a tree line; an override block changes instances the tree declares: #handle …`
								: `An override starts with a handle: #handle …; got "${shown(o)}"`,
							o,
						);
						this.skipStatement();
						return;
					}
					const override = this.parseOverride();
					if (override) kase.overrides.push(override);
				},
				t,
				`case ${shown(t)}`,
			);
		} else if (this.atStatementEnd()) {
			this.error(
				"A case yields one tree line, with its own block when it has one; group several lines in a Stack",
				t,
			);
			this.endStatement();
			this.skipBlock();
			return;
		} else {
			if (state.level === "overrides")
				this.error(
					"This when holds overrides; tree lines go in a when inside the tree",
					t,
				);
			state.level = state.level ?? "tree";
			const child = this.parseTreeStatement();
			if (child) kase.nodes.push(child);
			this.rejectCaseContinuation(t);
		}
		when.cases?.push(kase);
	}

	/** After a case's one tree line: a further line indented under the
	 * case is not its second line. One error; the lines are skipped. */
	private rejectCaseContinuation(caseToken: Token): void {
		const next = this.nextNonTrivia();
		if (
			!next ||
			next.indentLevel <= caseToken.indentLevel ||
			(next.type === "identifier" &&
				(next.value === "end" || next.value === "}"))
		)
			return;
		this.error(
			"A case yields one tree line, with its own block when it has one; group several lines in a Stack",
			next,
		);
		while (true) {
			const t = this.nextNonTrivia();
			if (!t || t.indentLevel <= caseToken.indentLevel) return;
			this.skipTrivia();
			this.skipStatement();
			this.endStatement();
		}
	}

	private nextNonTrivia(): Token | undefined {
		for (let i = this.pos; i < this.tokens.length; i++) {
			const t = this.tokens[i];
			if (!t) continue;
			if (
				t.type === "newline" ||
				t.type === "comment" ||
				t.type === "indent" ||
				t.type === "dedent"
			)
				continue;
			return t;
		}
		return undefined;
	}

	/** After a statement end: does the next line, past the indent, start
	 * with a token of this type? */
	private nextLineStartsWith(type: Token["type"]): boolean {
		for (let i = this.pos; i < this.tokens.length; i++) {
			const t = this.tokens[i];
			if (!t) continue;
			if (
				t.type === "newline" ||
				t.type === "comment" ||
				t.type === "indent" ||
				t.type === "dedent"
			)
				continue;
			return t.type === type;
		}
		return false;
	}

	private parseCondition(hasSubject: boolean): UiCondition | undefined {
		const t = this.consume();
		const needsSubject = (what: string) => {
			if (!hasSubject) {
				this.error(
					`${what} is a value; matching values needs a subject: \`when path\``,
					t,
				);
				return undefined;
			}
			return { kind: "value", value: literal(t) } as const;
		};
		switch (t.type) {
			case "string":
				return needsSubject(`"${shown(t)}"`);
			case "tilde": {
				const [name = "", ...rest] = t.path ?? [];
				const mode = rest.join(".");
				if (!IO_MODES.has(mode)) {
					this.error(
						`~${name} needs a mode: ~${name}.${UI_IO_MODES.join("|")}`,
						t,
					);
					return undefined;
				}
				if (hasSubject)
					this.error("With a subject, cases are values, not conditions", t);
				return { kind: "io", name, mode: mode as UiIoMode };
			}
			case "hook": {
				if (this.atList()) {
					this.error(
						`A mode condition takes no value: ${shown(t)}`,
						this.consume(),
					);
					this.skipList();
				}
				if (hasSubject)
					this.error("With a subject, cases are values, not conditions", t);
				return { kind: "mode", mode: t.value };
			}
			case "dollar":
				this.error(`Unexpected "${shown(t)}" as a case`, t);
				return undefined;
			case "identifier":
				if (t.value === "else") return { kind: "else" };
				if (t.numbers !== undefined) return needsSubject(t.value);
				if (isPascal(t.value)) return needsSubject(t.value);
				if (isLowerPath(t.value) && !KEYWORDS.has(t.value)) {
					if (hasSubject) {
						this.error(
							`With a subject, cases are values: a string, a number, or a Name; "${shown(t)}" reads as a path`,
							t,
						);
						return undefined;
					}
					return { kind: "data", path: t.path ?? [] };
				}
				if (IO_MODES.has(t.value)) {
					this.error(
						`An io mode belongs to an operation: ~name.${shown(t)}`,
						t,
					);
					return undefined;
				}
				this.error(`Unexpected "${shown(t)}" as a case`, t);
				return undefined;
			case "hash":
				this.error(
					`#${shown(t)} is an instance, not a condition; an input's value is data: \`when #${t.path?.[0]}.value\` is not valid either, bind it through an in`,
					t,
				);
				return undefined;
			default:
				this.error(`Unexpected ${t.type} "${shown(t)}" as a case`, t);
				return undefined;
		}
	}

	private parseOverride(): UiOverride | undefined {
		const handleToken = this.consume();
		if ((handleToken.path?.length ?? 0) > 1) {
			this.error(
				`An override names an instance: #${handleToken.path?.[0]}; its events are handled with \`$event => action\``,
				handleToken,
			);
			this.skipStatement();
			return undefined;
		}
		const override: UiOverride = {
			handle: handleToken.value,
			attributes: {},
			flags: [],
			handlers: [],
		};
		this.overrideTokens.set(override, handleToken);
		while (!this.atStatementEnd()) {
			const t = this.peek();
			if (!t) break;
			if (t.type === "dollar") {
				const handler = this.parseHandler();
				if (handler) override.handlers.push(handler);
				continue;
			}
			if (this.atPair()) {
				const pair = this.readPair();
				if (!pair) continue;
				const key = pair.key.value;
				override.attributes[key] = this.attributeValue(key, pair.value);
				continue;
			}
			this.consume();
			if (t.type === "string") {
				override.content = contentOf(t);
				continue;
			}
			if (t.type === "hook") {
				const mode: { mode: string; value?: UiValue } = {
					mode: t.value,
				};
				if (this.atList()) {
					const value = this.oneValue(
						`A mode takes one value: ${shown(t)}(value)`,
					);
					if (value !== undefined) mode.value = value;
				}
				override.mode = mode;
				continue;
			}
			if (t.type === "identifier" && t.value === "-") {
				this.error(
					"Flags are not cleared in an override; a when case decides what is drawn",
					t,
				);
				this.skipStatement();
				return override;
			}
			if (
				t.type === "identifier" &&
				isLower(t.value) &&
				!KEYWORDS.has(t.value)
			) {
				override.flags.push(t.value);
				continue;
			}
			this.unexpected(
				t,
				(what) => `Unexpected "${what}" in override of #${override.handle}`,
			);
		}
		this.endStatement();
		return override;
	}

	// ─── Handlers and actions ──────────────────────────────────────────────────

	/** `$event[(param)] => action` */
	private parseHandler(): UiHandler | undefined {
		const eventToken = this.consume();
		const event = eventToken.value;
		if (!isLower(event)) {
			this.error(`Event names are lowercase: $${event}`, eventToken);
			this.skipStatement();
			return undefined;
		}
		const param = this.atList()
			? this.one(
					`A handler binds the event's one value to a name: $${event}(name)`,
					isName,
				)?.value.value
			: undefined;
		const arrow = this.peek();
		if (arrow?.type !== "arrow") {
			this.error(
				`$${event} needs an action: \`$${event} => action\``,
				arrow && !this.atStatementEnd() ? arrow : eventToken,
			);
			this.skipStatement();
			return undefined;
		}
		this.consume();
		this.checkArrow(arrow);
		const action = this.parseAction();
		if (!action) return undefined;
		const handler: UiHandler = param
			? { event, param, action }
			: { event, action };
		this.handlerTokens.set(handler, eventToken);
		return handler;
	}

	/** `@mode[(value)]`, `$event[(value)]`, `~op`, `go Screen[(args)]` */
	private parseAction(): UiAction | undefined {
		const t = this.peek();
		if (!t || this.atStatementEnd()) {
			this.error("Expected an action after =>", t);
			return undefined;
		}
		this.consume();
		let action: UiAction | undefined;
		switch (t.type) {
			case "hook": {
				action = { kind: "mode", mode: t.value };
				if (this.atList()) {
					const value = this.oneValue(
						`A mode takes one value: @${action.mode}(value)`,
					);
					if (value !== undefined) action.value = value;
				}
				break;
			}
			case "tilde": {
				const [name = "", ...rest] = t.path ?? [];
				if (rest.length > 0) {
					this.error(`An action names the operation alone: ~${name}`, t);
				}
				action = { kind: "io", name };
				break;
			}
			case "dollar":
				action = { kind: "emit", event: t.value };
				if (this.atList()) {
					const value = this.oneValue(
						`An event carries one value: $${action.event}(value)`,
					);
					if (value !== undefined) action.value = value;
				}
				break;
			case "identifier":
				if (t.value === "go") {
					const screen = this.peek();
					if (screen?.type !== "identifier" || !isPascal(screen.value)) {
						this.error(
							"go names a screen: `go Band(id=picked.id)`",
							screen ?? t,
						);
						this.skipStatement();
						return undefined;
					}
					this.consume();
					action = { kind: "go", screen: this.named(screen), args: {} };
					if (this.atList()) action.args = this.args(this.parseItems());
					break;
				}
				if (isPascal(t.value)) {
					this.error(`Navigation is an action with a verb: go ${shown(t)}`, t);
					this.skipStatement();
					return undefined;
				}
				if (RETIRED[t.value]) {
					this.error(`"${shown(t)}" is not a keyword; ${RETIRED[t.value]}`, t);
					this.skipStatement();
					return undefined;
				}
				this.error(
					`Unknown action "${shown(t)}"; actions are @mode, $event, ~op, go Screen`,
					t,
				);
				this.skipStatement();
				return undefined;
			case "hash":
				this.error(
					`#${shown(t)} is an instance; an action is @mode, $event, ~op, or go Screen`,
					t,
				);
				this.skipStatement();
				return undefined;
			default:
				this.error(`Unexpected ${t.type} "${shown(t)}" as an action`, t);
				this.skipStatement();
				return undefined;
		}
		this.actionTokens.set(action, t);
		return action;
	}

	private checkArrow(arrow: Token): void {
		if (arrow.value !== "=>")
			this.error(`The ui arrow is =>, got ${shown(arrow)}`, arrow);
	}

	// ─── Lists ─────────────────────────────────────────────────────────────────

	/** A declared name as its token writes it, remembered with its
	 * segments so that resolving it does not split it again. */
	private named(t: Token): string {
		this.written.set(t.value, t.path ?? [t.value]);
		return t.value;
	}

	/** A name as written, as the namespace alias it goes through, when it
	 * has one, and the name declared there. */
	private aliased(raw: string): { alias?: string; name: string } {
		const [first = raw, second] = this.written.get(raw) ?? [];
		return second === undefined
			? { name: first }
			: { alias: first, name: second };
	}

	/** Is the next token the `(` that opens a list? */
	private atList(): boolean {
		return isPunctuation(this.peek(), "(");
	}

	/** Items with exactly one comma between each two, while `more` says
	 * there are any: the names of a `use` or an `api`, and what a `(…)`
	 * holds. `item` reads one, or reports what stands in its place and
	 * returns false. A comma that is missing, doubled, leading, or trailing
	 * is one error, which shows the form; the items around it are still
	 * read. Returns whether the list was sound. */
	private separated(
		form: string,
		more: () => boolean,
		item: () => boolean,
	): boolean {
		let sound = true;
		const misplaced = (at: Token) => {
			if (sound)
				this.error(`Items are separated by one comma each, as in ${form}`, at);
			sound = false;
		};
		let last: "none" | "item" | "comma" = "none";
		let comma: Token | undefined;
		while (more()) {
			const t = this.peek() as Token;
			if (isPunctuation(t, ",")) {
				if (last !== "item") misplaced(t);
				comma = this.consume();
				last = "comma";
				continue;
			}
			if (!item()) sound = false;
			else if (last === "item") misplaced(t);
			last = "item";
		}
		if (last === "comma" && comma) misplaced(comma);
		return sound;
	}

	/** `(item, item)`, from its `(` through its `)`. An item is a value, or
	 * `name=value`. `sound` is false when the list itself was an error. */
	private parseItems(): ItemList {
		const open = this.consume();
		const items: ListItem[] = [];
		let given = false;
		let sound = this.separated(
			"`(a, b=c)`",
			() =>
				!given && !this.atStatementEnd() && !isPunctuation(this.peek(), ")"),
			() => {
				const item = this.parseItem();
				if (item) items.push(item);
				else {
					// What stands there is no item, so what the rest is is unknown.
					this.skipList();
					given = true;
				}
				return item !== undefined;
			},
		);
		if (given) return { open, items, sound: false };
		if (isPunctuation(this.peek(), ")")) this.consume();
		else {
			this.error('"(" is never closed; a list ends with ")"', open);
			sound = false;
		}
		return { open, items, sound };
	}

	/** One item, or an error where one should be, with nothing consumed
	 * past what was read. */
	private parseItem(): ListItem | undefined {
		const first = this.peek() as Token;
		if (!isValue(first)) {
			this.error(
				`Unexpected "${shown(first)}" in a list; an item is a value or name=value`,
				first,
			);
			return undefined;
		}
		this.consume();
		if (!isPunctuation(this.peek(), "=")) {
			return { token: first, value: first };
		}
		this.consume();
		const value = this.peek();
		if (!value || !isValue(value)) {
			const found =
				!value ||
				this.atStatementEnd() ||
				isPunctuation(value, ")") ||
				isPunctuation(value, ",")
					? ""
					: `, got "${shown(value)}"`;
			this.error(
				`Expected a value after ${asWritten(first)}=${found}`,
				found && value ? value : first,
			);
			return undefined;
		}
		this.consume();
		return { token: first, key: asWritten(first), value };
	}

	/** Give up on a list whose `(` is consumed: on to its `)`, or to the end
	 * of the statement when it has none. */
	private skipList(): void {
		let depth = 1;
		while (!this.atStatementEnd()) {
			const t = this.consume();
			if (isPunctuation(t, "(")) depth++;
			if (isPunctuation(t, ")") && --depth === 0) return;
		}
	}

	/** A list of exactly one item with no name, for what takes one: a mode's
	 * or an event's value, a handler's parameter. */
	private one(
		message: string,
		accepts: (item: ListItem) => boolean = () => true,
	): ListItem | undefined {
		const list = this.parseItems();
		if (!list.sound) return undefined;
		const [only] = list.items;
		if (
			list.items.length !== 1 ||
			!only ||
			only.key !== undefined ||
			!accepts(only)
		) {
			this.error(message, list.open);
			return undefined;
		}
		return only;
	}

	/** The one value a mode or an event is given. */
	private oneValue(message: string): UiValue | undefined {
		const only = this.one(message);
		return only && this.valueFrom(only.value);
	}

	/** `(a=b, c)` → { a: b, c: c } */
	private args(list: Pick<ItemList, "items" | "sound">): UiArgs {
		const out: UiArgs = {};
		for (const item of list.items) {
			const key = item.key ?? asWritten(item.value);
			if (!isLower(key)) {
				// In a list that is already an error, this may be its doing.
				if (list.sound)
					this.error(
						`Arguments are named: (name=value), with name short for name=name; got "${written(item)}"`,
						item.token,
					);
				continue;
			}
			if (out[key] !== undefined)
				this.error(`Duplicate argument "${key}"`, item.token);
			const value = this.valueFrom(item.value);
			if (!value) continue;
			out[key] = value;
			this.valueTokens.set(value, item.token);
		}
		return out;
	}

	/** A value token as the value it is: quoted text, a number, a ratio, a
	 * data path, what is read of a handle, or a Name. An operation, a
	 * mode, and an event are not values, and each is an error. */
	private valueFrom(t: Token): UiValue | undefined {
		switch (t.type) {
			case "tilde":
				this.error(
					`An operation's data is its bare name: ${t.value}; ~${t.path?.[0]} is the request`,
					t,
				);
				return undefined;
			case "hook":
			case "dollar":
				this.error(`"${shown(t)}" is not data`, t);
				return undefined;
			case "hash":
				return handleOf(t);
			default:
				if (isWord(t) && startsLower(t)) return dataOf(t);
				return literal(t);
		}
	}

	/** The value of a `key=value` on an element line, a list line, or in an
	 * override, read as its key says (see `UI_ATTRIBUTE_KINDS`): a link's
	 * `to=` is a screen by name with the list that follows it; `src=` and
	 * `options=` are data; `value=` is data when it is a dotted path;
	 * `columns=` is names between commas. Anything else is what it says: a
	 * number, a ratio, or text. */
	private attributeValue(key: string, t: Token): UiValue {
		const kind = UI_ATTRIBUTE_KINDS[key];
		if (kind === "call" && isWord(t) && isPascal(t.value)) {
			const args = this.atList() ? this.args(this.parseItems()) : {};
			return { kind: "call", name: this.named(t), args };
		}
		// What is no screen's name is reported as that; its list goes with it.
		if (kind === "call" && this.atList()) {
			this.consume();
			this.skipList();
		}
		this.rejectCall(key);
		const dotted = (t.path?.length ?? 0) > 1;
		if (kind === "data" || (kind === "value" && dotted)) {
			if (isWord(t) && startsLower(t)) return dataOf(t);
			if (t.type === "hash") return handleOf(t);
		}
		if (kind === "list") {
			const items = valueText(t)
				.split(",")
				.map((item) => item.trim())
				.filter(Boolean);
			return { kind: "list", items };
		}
		return plainOf(t);
	}

	/** Are the next tokens `name=`, a pair's start? With `key`, only that
	 * name. Returns the name's token. */
	private atPair(key?: string): Token | undefined {
		const t = this.peek();
		if (!isWord(t) || !isPunctuation(this.peek(1), "=")) return undefined;
		return key === undefined || t.value === key ? t : undefined;
	}

	/** `name=value`: the value is one token, a word, a number, quoted text,
	 * a handle, or a route. */
	private readPair(): { key: Token; value: Token } | undefined {
		const key = this.consume();
		this.consume();
		const value = this.peek();
		if (!value || this.atStatementEnd() || !isPairValue(value)) {
			this.error(`Expected a value after ${key.value}=`, key);
			return undefined;
		}
		this.consume();
		return { key, value };
	}

	/** A list after a `key=value` that is not a call. */
	private rejectCall(key: string): void {
		if (!this.atList()) return;
		this.error(
			`${key}= takes a value, not a call; text with parens in it is quoted: ${key}="…"`,
			this.consume(),
		);
		this.skipList();
	}

	/** A token nothing on its line takes. A list is given up whole, and so
	 * is a `name=value`, which the message quotes whole. */
	private unexpected(t: Token, message: (what: string) => string): void {
		let what = shown(t);
		if (isWord(t) && isPunctuation(this.peek(), "=")) {
			this.consume();
			const value = this.peek();
			if (value && !this.atStatementEnd() && isPairValue(value))
				what = `${what}=${valueText(this.consume())}`;
			else what = `${what}=`;
		}
		this.error(message(what), t);
		if (isPunctuation(t, "(")) this.skipList();
	}

	// ─── Blocks and statements ─────────────────────────────────────────────────

	/** A block is either `{ a; b }` or a newline followed by statements up
	 * to `end`. Both call `statement` once per statement. */
	/** A block: `{ a; b }` on one line, or lines closed by `end`. With the
	 * opener's token, a body the author indents is also bounded by that
	 * indent: a line that comes back to the opener's level, or an `end`
	 * shallower than it, means this block never got its `end`. That is one
	 * error, at the opener, and the enclosing block carries on. */
	private parseBlock(
		statement: () => void,
		opener?: Token,
		label = opener?.value ?? "block",
	): void {
		if (this.peek()?.value === "{") {
			const open = this.consume();
			while (true) {
				this.skipSeparators();
				const t = this.peek();
				if (!t) {
					this.error("Missing }", open);
					return;
				}
				if (t.type === "identifier" && t.value === "}") {
					this.consume();
					this.endStatement();
					return;
				}
				const before = this.pos;
				statement();
				if (this.pos === before) this.consume();
			}
		}
		this.consumeIf("newline");
		let bodyIndent: number | undefined;
		const missingEnd = (at: Token) => {
			this.error(
				`${label} on line ${opener?.line} is missing its end; its block ends before line ${at.line}`,
				opener,
			);
		};
		while (true) {
			this.skipTrivia();
			const t = this.peek();
			if (!t) {
				if (opener) missingEnd(this.peek(-1) ?? opener);
				else this.error("Missing end", this.peek(-1));
				return;
			}
			if (t.type === "identifier" && t.value === "end") {
				if (opener && t.indentLevel < opener.indentLevel) {
					missingEnd(t);
					return;
				}
				if (
					opener &&
					bodyIndent !== undefined &&
					bodyIndent > opener.indentLevel &&
					t.indentLevel > opener.indentLevel
				) {
					// An `end` sits at the indent of the line that opened its
					// block; one deeper, inside an indented body, closes nothing.
					this.error(
						`Extra end on line ${t.line}; ${label} on line ${opener.line} closes with an end at its own indent`,
						t,
					);
					this.consume();
					this.endStatement();
					continue;
				}
				this.consume();
				this.endStatement();
				return;
			}
			if (t.type === "identifier" && t.value === "}") {
				this.error("Unexpected }", t);
				this.consume();
				continue;
			}
			if (
				opener &&
				bodyIndent !== undefined &&
				bodyIndent > opener.indentLevel &&
				t.indentLevel <= opener.indentLevel
			) {
				missingEnd(t);
				return;
			}
			bodyIndent ??= t.indentLevel;
			const before = this.pos;
			statement();
			if (this.pos === before) this.consume();
		}
	}

	private atStatementEnd(): boolean {
		const t = this.peek();
		if (!t) return true;
		if (t.type === "newline") return true;
		return t.type === "identifier" && (t.value === ";" || t.value === "}");
	}

	/** Consume a statement terminator (`;` or newline). A closing brace is
	 * left for the block. */
	private endStatement(): void {
		const t = this.peek();
		if (!t) return;
		if (t.type === "newline" || (t.type === "identifier" && t.value === ";"))
			this.consume();
	}

	/** After an action: nothing else may follow on the line. */
	private finishStatement(): void {
		if (!this.atStatementEnd()) {
			this.error(
				`Unexpected "${shown(this.peek())}" after action`,
				this.peek(),
			);
			this.skipStatement();
			return;
		}
		this.endStatement();
	}

	private skipSeparators(): void {
		while (true) {
			const t = this.peek();
			if (!t) return;
			if (
				t.type === "newline" ||
				t.type === "comment" ||
				t.type === "indent" ||
				t.type === "dedent" ||
				(t.type === "identifier" && t.value === ";")
			) {
				this.consume();
				continue;
			}
			return;
		}
	}

	/** Give up on the rest of this statement. The terminator is left for
	 * the enclosing loop, so a line that failed halfway is one error and
	 * the next line parses on its own. */
	private skipStatement(): void {
		while (!this.atStatementEnd()) this.consume();
	}

	private indentedBlockAhead(): boolean {
		for (let i = this.pos; i < this.tokens.length; i++) {
			const t = this.tokens[i];
			if (!t) continue;
			if (
				t.type === "newline" ||
				t.type === "comment" ||
				t.type === "directive"
			)
				continue;
			return t.type === "indent";
		}
		return false;
	}

	private skipBlock(): void {
		if (this.peek()?.value === "{") {
			let depth = 0;
			while (true) {
				const t = this.peek();
				if (!t) return;
				this.consume();
				if (t.value === "{") depth++;
				if (t.value === "}") {
					depth--;
					if (depth <= 0) break;
				}
			}
			this.endStatement();
			return;
		}
		if (!this.indentedBlockAhead()) return;
		let depth = 0;
		while (true) {
			const t = this.peek();
			if (!t) return;
			this.consume();
			if (t.type === "indent") depth++;
			if (t.type === "dedent") {
				depth--;
				if (depth <= 0) break;
			}
		}
		this.skipTrivia();
		if (this.peek()?.value === "end") {
			this.consume();
			this.endStatement();
		}
	}

	// ─── Resolution and checks ─────────────────────────────────────────────────

	/** The document ASTs a `use` line resolved to, and the modules that
	 * resolved to nothing, for the checks. */
	private modules = new Map<string, ModuleKind>();

	private moduleKind(module: string, lookup: UiDocumentLookup): ModuleKind {
		const known = this.modules.get(module);
		if (known) return known;
		let kind: ModuleKind;
		if (module === UI_STANDARD_MODULE || getUiLibraryAdapter(module)) {
			kind = { kind: "elements" };
		} else {
			const doc = lookup(module);
			kind = doc ? { kind: "document", ast: doc } : { kind: "unresolved" };
		}
		this.modules.set(module, kind);
		return kind;
	}

	/** An imported declaration as the importer sees it. */
	private importedDecl(
		module: string,
		name: string,
		doc: UiAST | undefined,
	): UiImportedDecl | undefined {
		if (!doc) {
			return { module, name, kind: "unresolved", routeParams: [], params: [] };
		}
		const c = doc.components[name];
		if (!c) return undefined;
		const decl: UiImportedDecl = {
			module,
			name,
			kind: c.isLayout
				? "layout"
				: c.route !== undefined
					? "screen"
					: "component",
			routeParams: c.routeParams,
			params: c.params,
		};
		if (c.route !== undefined) decl.route = c.route;
		return decl;
	}

	/** The imported declaration a name as written refers to: `Show`, or
	 * `Tickets.Show` through a namespace. Resolved on first use. */
	private imported(
		raw: string,
		ast: UiAST,
		namespaces: Map<string, string>,
		named: Map<string, string>,
	): UiImportedDecl | undefined {
		const known = ast.imports[raw];
		if (known) return known;
		const { alias, name } = this.aliased(raw);
		const module = alias === undefined ? named.get(raw) : namespaces.get(alias);
		if (module === undefined) return undefined;
		const kind = this.modules.get(module);
		if (!kind || kind.kind === "elements") return undefined;
		const decl = this.importedDecl(
			module,
			name,
			kind.kind === "document" ? kind.ast : undefined,
		);
		if (decl) ast.imports[raw] = decl;
		return decl;
	}

	private finish(ast: UiAST, lookup: UiDocumentLookup): void {
		const namespaces = new Map<string, string>();
		const named = new Map<string, string>();
		for (const use of ast.uses) {
			const kind = this.moduleKind(use.module, lookup);
			const useToken = this.findString(use.module);
			if (kind.kind === "unresolved") {
				this.warn(
					`"${use.module}" is not a registered adapter or a document in this set; its names are accepted unchecked and draw as placeholders`,
					useToken,
				);
			}
			if (use.kind === "namespace") {
				if (namespaces.has(use.alias))
					this.error(
						`Duplicate namespace alias "${use.alias}"`,
						this.findIdentifier(use.alias),
					);
				namespaces.set(use.alias, use.module);
				continue;
			}
			for (const name of use.names) {
				if (named.has(name))
					this.error(`Duplicate import "${name}"`, this.findIdentifier(name));
				named.set(name, use.module);
				if (kind.kind === "document") {
					const decl = this.importedDecl(use.module, name, kind.ast);
					if (decl) ast.imports[name] = decl;
					else
						this.error(
							`"${use.module}" declares no ${name}`,
							this.findIdentifier(name) ?? useToken,
						);
				} else if (kind.kind === "unresolved") {
					ast.imports[name] = {
						module: use.module,
						name,
						kind: "unresolved",
						routeParams: [],
						params: [],
					};
				}
			}
		}
		const operations = new Set<string>();
		let openApi = false;
		for (const api of ast.apis) {
			if (api.names.length === 0) openApi = true;
			for (const name of api.names) operations.add(name);
		}

		for (const name of ast.order) {
			const component = ast.components[name];
			if (!component) continue;
			if (named.has(name)) {
				this.error(
					`"${name}" is both imported and declared`,
					this.componentTokens.get(component),
				);
			}
			for (const node of this.allNodes(component))
				this.resolveNode(node, ast, namespaces, named);
		}
		// Targets named outside the tree resolve here too, so the flow and
		// the frames can read every imported name from `imports`.
		for (const name of ast.order) {
			const component = ast.components[name];
			if (!component) continue;
			if (component.layout)
				this.imported(component.layout.name, ast, namespaces, named);
			for (const nav of this.navigationTargets(component))
				this.imported(nav, ast, namespaces, named);
		}

		const checkOperation = (io: UiIo) => {
			if (openApi || operations.has(io.name)) return;
			const token = this.ioTokens.get(io);
			if (ast.apis.length === 0)
				this.error(
					`~${io.name} needs an api declaration: \`api "<module>" ${io.name}\``,
					token,
				);
			else
				this.error(
					`~${io.name} is not an operation of any declared api; add it to the api line`,
					token,
				);
		};
		for (const io of ast.io) checkOperation(io);
		for (const name of ast.order) {
			for (const io of ast.components[name]?.io ?? []) checkOperation(io);
		}

		for (const name of ast.order) {
			const component = ast.components[name];
			if (component) this.computeScope(component, ast);
		}
		for (const name of ast.order) {
			const component = ast.components[name];
			if (component) this.checkComponent(component, ast);
		}

		this.checkLayouts(ast);

		// Where the app opens: the screen at `/`. A document need not have
		// one; the set it is rendered in must have exactly one.
		const entry = ast.order.find((n) => ast.components[n]?.route === "/");
		if (entry) ast.entry = entry;
	}

	/** Every screen name a component navigates to, as written. */
	private navigationTargets(component: UiComponent): string[] {
		const out: string[] = [];
		for (const { action } of this.allActions(component))
			if (action.kind === "go") out.push(action.screen);
		for (const node of this.allNodes(component)) {
			const to = node.pairs.to ?? node.attributes.to;
			if (to?.kind === "call") out.push(to.name);
		}
		for (const when of component.whens)
			for (const kase of when.cases ?? [])
				for (const o of kase.overrides) {
					const to = o.attributes.to;
					if (to?.kind === "call") out.push(to.name);
				}
		return out;
	}

	private resolveNode(
		node: UiNode,
		ast: UiAST,
		namespaces: Map<string, string>,
		named: Map<string, string>,
	): void {
		const token = this.nodeTokens.get(node);
		if (node.kind === "when") return;
		if (node.kind === "modal") return;
		if (node.kind === "list") {
			for (const [key, value] of Object.entries(node.pairs)) {
				if (key !== "direction") {
					this.error(`list has no attribute "${key}"`, token);
					continue;
				}
				node.attributes[key] = value;
			}
			return;
		}
		const raw = node.name ?? "";
		const aliased = this.aliased(raw);
		const decl = this.imported(raw, ast, namespaces, named);
		// A name of a module out of reach used with arguments is taken for
		// a component; used otherwise, for an element an adapter may draw.
		const outOfReach =
			decl?.kind === "unresolved" && Object.keys(node.args).length > 0;
		if (decl?.kind === "component" || (decl && outOfReach)) {
			node.ref = { kind: "component", name: decl.name, module: decl.module };
		} else if (decl?.kind === "screen" || decl?.kind === "layout") {
			this.error(
				`${raw} is a ${decl.kind} of "${decl.module}"; only components go in a tree`,
				token,
			);
			return;
		} else if (aliased.alias !== undefined) {
			const { alias, name } = aliased;
			const module = namespaces.get(alias);
			if (!module) {
				this.error(
					`Unknown namespace "${alias}"; import it with \`use "@module" as ${alias}\``,
					token,
				);
				return;
			}
			node.ref = { kind: "unknown", module, name };
			if (module === UI_STANDARD_MODULE && UI_STANDARD_ELEMENTS[name])
				node.ref = { kind: "element", module, name };
		} else if (ast.components[raw]) {
			node.ref = { kind: "component", name: raw };
		} else {
			const module = named.get(raw);
			if (!module) {
				if (UI_STANDARD_ELEMENTS[raw]) {
					this.error(
						`"${raw}" is not imported; add \`use "${UI_STANDARD_MODULE}" ${raw}\``,
						token,
					);
				} else {
					this.error(
						`Unresolved "${raw}"; import it or declare it with component ${raw}`,
						token,
					);
				}
				return;
			}
			node.ref =
				module === UI_STANDARD_MODULE && UI_STANDARD_ELEMENTS[raw]
					? { kind: "element", module, name: raw }
					: { kind: "unknown", module, name: raw };
		}

		if (node.ref.kind === "component") {
			const params = decl
				? decl.params
				: (ast.components[node.ref.name]?.params ?? []);
			for (const key of Object.keys(node.args)) {
				if (!outOfReach && !params.includes(key))
					this.error(`${node.ref.name} has no parameter "${key}"`, token);
			}
			for (const word of node.words) {
				if ((UI_UNIVERSAL_FLAGS as readonly string[]).includes(word)) {
					node.flags.push(word);
					continue;
				}
				this.error(
					`${node.ref.name} is a component; "${word}" is not a flag it takes. Arguments go in parens: ${node.ref.name}(${word})`,
					token,
				);
			}
			for (const key of Object.keys(node.pairs)) {
				this.error(
					`Arguments to ${node.ref.name} go in parens: ${node.ref.name}(${key}=…)`,
					token,
				);
			}
			if (node.content !== undefined)
				this.error(
					`${node.ref.name} is a component; it takes arguments, not content`,
					token,
				);
			if (node.children.length > 0)
				this.error(
					`${node.ref.name} is a component; it takes arguments, not children`,
					token,
				);
			return;
		}

		if (Object.keys(node.args).length > 0)
			this.error(
				`${node.ref.name} is an element; it takes attributes (key=value), not arguments`,
				token,
			);
		const contract =
			node.ref.kind === "element"
				? UI_STANDARD_ELEMENTS[node.ref.name]
				: undefined;
		for (const word of node.words) {
			if (
				contract &&
				!contract.flags.includes(word) &&
				!(UI_UNIVERSAL_FLAGS as readonly string[]).includes(word)
			) {
				this.error(`${node.ref.name} has no flag "${word}"`, token);
				continue;
			}
			node.flags.push(word);
		}
		for (const [key, value] of Object.entries(node.pairs)) {
			if (contract && !contract.attributes.includes(key)) {
				this.error(`${node.ref.name} has no attribute "${key}"`, token);
				continue;
			}
			node.attributes[key] = value;
		}
	}

	private computeEmits(component: UiComponent): void {
		for (const { action } of this.allActions(component)) {
			if (action.kind === "emit")
				component.emits[action.event] =
					component.emits[action.event] || action.value !== undefined;
		}
	}

	private computeScope(component: UiComponent, ast: UiAST): void {
		const scope = new Set<string>([
			...component.params,
			...component.routeParams,
		]);
		for (const io of ast.io) scope.add(io.name);
		for (const io of component.io) scope.add(io.name);
		component.scope = [...scope];
	}

	private checkComponent(component: UiComponent, ast: UiAST): void {
		const token = this.componentTokens.get(component);
		if (component.tree.length === 0)
			this.error(`${component.name} has no tree`, token);

		// Every name is declared once.
		const declared = new Map<string, Token | undefined>();
		const declare = (name: string, at: Token | undefined) => {
			if (declared.has(name)) {
				this.error(
					`"${name}" is declared twice in ${component.name}; every name in a component is declared once`,
					at,
				);
				return;
			}
			declared.set(name, at);
		};
		for (const io of ast.io) declared.set(io.name, this.ioTokens.get(io));
		for (const p of component.params) declare(p, token);
		for (const p of component.routeParams) declare(p, token);
		for (const io of component.io) declare(io.name, this.ioTokens.get(io));
		for (const mode of component.modes)
			if (mode.param) declare(mode.param, this.modeTokens.get(mode));
		const handles = this.handles(component);
		for (const node of this.allNodes(component)) {
			const nt = this.nodeTokens.get(node);
			if (node.kind === "list" && node.item) declare(node.item, nt);
			for (const h of node.handlers)
				if (h.param) declare(h.param, this.handlerTokens.get(h));
		}
		for (const when of component.whens) {
			for (const kase of when.cases ?? []) {
				for (const o of kase.overrides) {
					for (const h of o.handlers)
						if (h.param) declare(h.param, this.handlerTokens.get(h));
				}
			}
		}

		const ids = new Set<string>();
		for (const node of this.allNodes(component)) {
			if (node.id === undefined) continue;
			if (ids.has(node.id))
				this.error(
					`Duplicate #${node.id} in ${component.name}`,
					this.nodeTokens.get(node),
				);
			ids.add(node.id);
		}

		const modeParams = new Map(
			component.modes.map((m) => [m.name, m.param] as const),
		);

		// The tree, with what is local where.
		this.walk(
			component.tree,
			new Set(),
			(node, locals) => {
				const nt = this.nodeTokens.get(node);
				switch (node.kind) {
					case "list":
						if (node.data)
							this.checkDataRef(node.data, component, locals, handles, nt);
						break;
					case "when":
						this.checkWhen(node, component, locals, handles, ast);
						break;
					case "instance": {
						for (const value of Object.values(node.args))
							this.checkDataRef(value, component, locals, handles, nt);
						for (const [key, value] of Object.entries(node.attributes))
							this.checkAttribute(
								key,
								value,
								component,
								locals,
								handles,
								ast,
								nt,
							);
						for (const part of node.content ?? [])
							this.checkDataRef(part, component, locals, handles, nt);
						for (const h of node.handlers)
							this.checkHandler(h, node, component, locals, handles, ast);
						break;
					}
				}
			},
			component,
		);

		// Component-level when: overrides.
		for (const when of component.whens) {
			this.checkWhen(when, component, new Set(), handles, ast);
			for (const kase of when.cases ?? []) {
				const locals = new Set<string>();
				if (kase.condition.kind === "mode") {
					const param = modeParams.get(kase.condition.mode);
					if (param) locals.add(param);
				}
				for (const o of kase.overrides)
					this.checkOverride(o, component, locals, handles, ast);
			}
		}

		// Io: arguments and outcomes.
		for (const io of component.io) {
			const it = this.ioTokens.get(io);
			for (const value of Object.values(io.args))
				this.checkDataRef(value, component, new Set(), handles, it);
			for (const outcome of io.outcomes) {
				if (outcome.mode === "empty" && io.kind === "out")
					this.error(`empty is a mode of an in, not of ~${io.name}`, it);
				this.checkAction(
					outcome.action,
					component,
					new Set(),
					handles,
					ast,
					this.actionTokens.get(outcome.action) ?? it,
				);
			}
		}

		// A child that emits must be heard.
		for (const node of this.allNodes(component)) {
			if (node.ref?.kind !== "component" || this.broken.has(node)) continue;
			const child = this.componentOf(node, ast);
			const handled = new Set(node.handlers.map((h) => h.event));
			for (const event of Object.keys(child?.emits ?? {})) {
				if (handled.has(event)) continue;
				this.error(
					`${node.ref.name} emits $${event} and ${component.name} never handles it: \`${node.ref.name}(…) $${event} => …\``,
					this.nodeTokens.get(node),
				);
			}
		}
	}

	/** Visit every node of a tree with the names local to it: list items
	 * inside a list body, a mode's parameter inside `when @mode`. */
	private walk(
		nodes: UiNode[],
		locals: Set<string>,
		visit: (node: UiNode, locals: Set<string>) => void,
		component?: UiComponent,
	): void {
		for (const node of nodes) {
			visit(node, locals);
			if (node.kind === "list") {
				const inner = new Set(locals);
				if (node.item) inner.add(node.item);
				this.walk(node.children, inner, visit, component);
				continue;
			}
			if (node.kind === "when") {
				for (const kase of node.cases ?? []) {
					const inner = new Set(locals);
					if (kase.condition.kind === "mode" && component) {
						const param = component.modes.find(
							(m) => m.name === (kase.condition as { mode: string }).mode,
						)?.param;
						if (param) inner.add(param);
					}
					this.walk(kase.nodes, inner, visit, component);
				}
				continue;
			}
			this.walk(node.children, locals, visit, component);
		}
	}

	private checkWhen(
		when: UiNode,
		component: UiComponent,
		locals: Set<string>,
		handles: Map<string, UiNode>,
		ast: UiAST,
	): void {
		const token = this.nodeTokens.get(when);
		if (when.subject !== undefined)
			this.checkDataRef(when.subject, component, locals, handles, token);
		for (const kase of when.cases ?? []) {
			const ct = this.caseTokens.get(kase);
			const c = kase.condition;
			switch (c.kind) {
				case "io":
					if (!this.ioDeclared(c.name, component, ast))
						this.error(
							`~${c.name} is not declared in ${component.name}: \`in ~${c.name}\` or \`out ~${c.name}\``,
							ct,
						);
					break;
				case "mode":
					if (!component.modes.some((m) => m.name === c.mode))
						this.error(
							`@${c.mode} is not a mode of ${component.name}; declare it on the header`,
							ct,
						);
					break;
				case "data":
					this.checkDataRef(c, component, locals, handles, ct);
					break;
				case "value":
					if (
						c.value.kind === "name" &&
						!ast.components[c.value.name] &&
						!ast.imports[c.value.name]
					)
						this.error(`"${c.value.name}" is not declared`, ct);
					break;
			}
		}
	}

	private checkOverride(
		o: UiOverride,
		component: UiComponent,
		locals: Set<string>,
		handles: Map<string, UiNode>,
		ast: UiAST,
	): void {
		const token = this.overrideTokens.get(o);
		const node = handles.get(o.handle);
		if (!node) {
			this.error(`#${o.handle} is not a handle in ${component.name}`, token);
			return;
		}
		const child = this.componentOf(node, ast);
		const contract =
			node.ref?.kind === "element"
				? UI_STANDARD_ELEMENTS[node.ref.name]
				: undefined;
		if (o.content !== undefined) {
			if (child)
				this.error(`${child.name} is a component; it takes no content`, token);
			else
				for (const part of o.content)
					this.checkDataRef(part, component, locals, handles, token);
		}
		for (const [key, value] of Object.entries(o.attributes)) {
			if (child) {
				this.error(
					`#${o.handle} is a ${child.name}; its arguments are set where it is used, not in an override`,
					token,
				);
				continue;
			}
			if (contract && !contract.attributes.includes(key))
				this.error(`${node.name} has no attribute "${key}"`, token);
			else
				this.checkAttribute(key, value, component, locals, handles, ast, token);
		}
		for (const flag of o.flags) {
			if (
				contract &&
				!contract.flags.includes(flag) &&
				!(UI_UNIVERSAL_FLAGS as readonly string[]).includes(flag)
			)
				this.error(`${node.name} has no flag "${flag}"`, token);
			if (child && !(UI_UNIVERSAL_FLAGS as readonly string[]).includes(flag))
				this.error(
					`${child.name} is a component; "${flag}" is not a flag it takes`,
					token,
				);
		}
		if (o.mode) {
			if (!child) {
				if (node.ref?.kind !== "component")
					this.error(
						`@${o.mode.mode} sets a component's mode; #${o.handle} is not a component instance`,
						token,
					);
			} else {
				const mode = child.modes.find((m) => m.name === o.mode?.mode);
				if (!mode)
					this.error(`${child.name} has no mode @${o.mode.mode}`, token);
				else if (mode.param && o.mode.value === undefined)
					this.error(
						`@${mode.name} takes a value: @${mode.name}(${mode.param})`,
						token,
					);
				else if (!mode.param && o.mode.value !== undefined)
					this.error(`@${mode.name} takes no value`, token);
				if (o.mode.value !== undefined)
					this.checkDataRef(o.mode.value, component, locals, handles, token);
			}
		}
		for (const h of o.handlers)
			this.checkHandler(h, node, component, locals, handles, ast);
	}

	private checkHandler(
		h: UiHandler,
		node: UiNode,
		component: UiComponent,
		locals: Set<string>,
		handles: Map<string, UiNode>,
		ast: UiAST,
	): void {
		const token = this.handlerTokens.get(h) ?? this.nodeTokens.get(node);
		const events = this.eventsOf(node, ast);
		let carries = false;
		if (events && !events.includes(h.event)) {
			this.error(
				`${node.name ?? "it"} does not fire $${h.event}${events.length ? `; it fires ${events.map((e) => `$${e}`).join(", ")}` : ""}`,
				token,
			);
		} else if (node.ref?.kind === "component") {
			// A component out of reach carries whatever it is asked for.
			carries = this.componentOf(node, ast)?.emits[h.event] ?? true;
		}
		if (h.param && !carries) {
			this.error(
				`$${h.event} carries no value; nothing binds to "${h.param}"`,
				token,
			);
		}
		const inner = new Set(locals);
		if (h.param) inner.add(h.param);
		this.checkAction(
			h.action,
			component,
			inner,
			handles,
			ast,
			this.actionTokens.get(h.action) ?? token,
		);
	}

	private checkAction(
		action: UiAction,
		component: UiComponent,
		locals: Set<string>,
		handles: Map<string, UiNode>,
		ast: UiAST,
		token: Token | undefined,
	): void {
		switch (action.kind) {
			case "mode": {
				const mode = component.modes.find((m) => m.name === action.mode);
				if (!mode) {
					this.error(
						`@${action.mode} is not a mode of ${component.name}; declare it on the header: \`… @${action.mode}\``,
						token,
					);
					break;
				}
				if (mode.param && action.value === undefined)
					this.error(
						`@${mode.name} takes a value: @${mode.name}(${mode.param})`,
						token,
					);
				else if (!mode.param && action.value !== undefined)
					this.error(`@${mode.name} takes no value`, token);
				if (action.value !== undefined)
					this.checkDataRef(action.value, component, locals, handles, token);
				break;
			}
			case "emit":
				if (action.value !== undefined)
					this.checkDataRef(action.value, component, locals, handles, token);
				break;
			case "io":
				if (!this.ioDeclared(action.name, component, ast))
					this.error(
						`~${action.name} is not declared in ${component.name}: \`out ~${action.name}(…)\` before the tree`,
						token,
					);
				break;
			case "go":
				this.checkScreenArgs(
					action.screen,
					action.args,
					component,
					locals,
					handles,
					ast,
					token,
				);
				break;
		}
	}

	/** An attribute's value: a link's `to=` is a screen with its route
	 * params; data anywhere is supplied. */
	private checkAttribute(
		key: string,
		value: UiValue,
		component: UiComponent,
		locals: Set<string>,
		handles: Map<string, UiNode>,
		ast: UiAST,
		token: Token | undefined,
	): void {
		if (key !== "to") {
			this.checkDataRef(value, component, locals, handles, token);
			return;
		}
		if (value.kind !== "call") {
			this.error(
				`to= names a screen: to=Band(id=…); got "${value.kind === "text" ? value.text : renderValue(value)}"`,
				token,
			);
			return;
		}
		this.checkScreenArgs(
			value.name,
			value.args,
			component,
			locals,
			handles,
			ast,
			token,
		);
	}

	private checkScreenArgs(
		name: string,
		args: UiArgs,
		component: UiComponent,
		locals: Set<string>,
		handles: Map<string, UiNode>,
		ast: UiAST,
		token: Token | undefined,
	): void {
		const local = ast.components[name];
		const decl = local
			? {
					kind: local.isLayout
						? "layout"
						: local.route !== undefined
							? "screen"
							: "component",
					routeParams: local.routeParams,
				}
			: ast.imports[name];
		if (!decl) {
			this.error(`"${name}" is not declared`, token);
			return;
		}
		for (const value of Object.values(args))
			this.checkDataRef(value, component, locals, handles, token);
		// A screen of a module out of reach: nothing to check against.
		if (decl.kind === "unresolved") return;
		if (decl.kind !== "screen") {
			this.error(
				`${name} is a ${decl.kind}, not a screen; only screens are navigation targets`,
				token,
			);
			return;
		}
		for (const param of decl.routeParams) {
			if (args[param] === undefined)
				this.error(`${name} needs ${param}: \`${name}(${param}=…)\``, token);
		}
		for (const key of Object.keys(args)) {
			if (!decl.routeParams.includes(key))
				this.error(`${name} has no route param "${key}"`, token);
		}
	}

	/** A layout has exactly one Outlet; nothing else has any. A screen's
	 * `layout=` must name a layout, local or imported; a screen that names
	 * none has none. */
	private checkLayouts(ast: UiAST): void {
		for (const name of ast.order) {
			const component = ast.components[name];
			if (!component) continue;
			const outlets = this.allNodes(component).filter(
				(n) => n.ref?.kind === "element" && n.ref.name === "Outlet",
			);
			const token = this.componentTokens.get(component);
			if (component.isLayout) {
				if (outlets.length !== 1) {
					this.error(
						`layout ${name} needs exactly one Outlet, where the screen goes; it has ${outlets.length}`,
						token,
					);
				}
			} else if (outlets.length > 0) {
				this.error(
					`Outlet is only valid inside a layout`,
					this.nodeTokens.get(outlets[0] as UiNode),
				);
			}
			const layout = component.layout;
			if (component.route === undefined || !layout) continue;
			const lt = this.layoutTokens.get(component);
			const handles = this.handles(component);
			for (const value of Object.values(layout.args))
				this.checkDataRef(value, component, new Set(), handles, lt);
			const local = ast.components[layout.name];
			const decl = local
				? { kind: local.isLayout ? "layout" : "other", params: local.params }
				: ast.imports[layout.name];
			if (decl?.kind === "unresolved") continue;
			if (!decl || decl.kind !== "layout") {
				this.error(`layout=${layout.name} does not name a layout`, lt);
				continue;
			}
			component.usesLayout = local
				? layout.name
				: (decl as UiImportedDecl).name;
			if (!local) component.usesLayoutModule = (decl as UiImportedDecl).module;
			for (const key of Object.keys(layout.args)) {
				if (!decl.params.includes(key))
					this.error(`${layout.name} has no parameter "${key}"`, lt);
			}
		}
	}

	/** Data must be supplied: `band.name` by a parameter, a route param, an
	 * `in`, a list item, or a handler's parameter; `#qty.value` by an
	 * instance the tree declares. Any other value is what it says. */
	private checkDataRef(
		value: UiValue | UiContent[number],
		component: UiComponent,
		locals: Set<string>,
		handles: Map<string, UiNode>,
		token: Token | undefined,
	): void {
		if (value.kind === "handle") {
			if (!handles.has(value.id))
				this.error(`#${value.id} is not a handle in ${component.name}`, token);
			else if (value.path.length !== 1 || value.path[0] !== "value")
				this.error(
					`An instance has one readable property: #${value.id}.value`,
					token,
				);
			return;
		}
		if (value.kind !== "data") return;
		const head = value.path[0] ?? "";
		const written = renderValue(value);
		if (locals.has(head) || component.scope.includes(head)) return;
		if (handles.has(head)) {
			this.error(
				`"${written}" is a bare name; an instance's value is addressed through its handle: #${written}`,
				token,
			);
			return;
		}
		this.error(
			`"${written}" is not supplied in ${component.name}: no parameter, route param, in, list item, or handler param provides "${head}"`,
			token,
		);
	}

	private ioDeclared(
		name: string,
		component: UiComponent,
		ast: UiAST,
	): boolean {
		return (
			component.io.some((io) => io.name === name) ||
			ast.io.some((io) => io.name === name)
		);
	}

	/** The component an instance refers to: declared here, or in the
	 * document it is imported from. Undefined for an element, or for a
	 * component of a module out of reach. */
	private componentOf(node: UiNode, ast: UiAST): UiComponent | undefined {
		if (node.ref?.kind !== "component") return undefined;
		if (node.ref.module === undefined) return ast.components[node.ref.name];
		const kind = this.modules.get(node.ref.module);
		return kind?.kind === "document"
			? kind.ast.components[node.ref.name]
			: undefined;
	}

	private eventsOf(node: UiNode, ast: UiAST): string[] | undefined {
		if (!node.ref) return undefined;
		if (node.ref.kind === "component") {
			const child = this.componentOf(node, ast);
			// An instance of a component out of reach fires what it is
			// asked for.
			return child ? Object.keys(child.emits) : undefined;
		}
		if (node.ref.kind === "element")
			return [
				UI_UNIVERSAL_EVENT,
				...(UI_STANDARD_ELEMENTS[node.ref.name]?.events ?? []),
			];
		return undefined;
	}

	private handles(component: UiComponent): Map<string, UiNode> {
		const out = new Map<string, UiNode>();
		for (const node of this.allNodes(component)) {
			if (node.id !== undefined) out.set(node.id, node);
		}
		return out;
	}

	private allNodes(component: UiComponent): UiNode[] {
		const out: UiNode[] = [];
		this.walk(component.tree, new Set(), (node) => {
			out.push(node);
		});
		return out;
	}

	/** Every action in a component, wherever it is written. */
	private allActions(component: UiComponent): { action: UiAction }[] {
		const out: { action: UiAction }[] = [];
		for (const node of this.allNodes(component))
			for (const h of node.handlers) out.push({ action: h.action });
		for (const when of component.whens)
			for (const kase of when.cases ?? [])
				for (const o of kase.overrides)
					for (const h of o.handlers) out.push({ action: h.action });
		for (const io of component.io)
			for (const outcome of io.outcomes) out.push({ action: outcome.action });
		return out;
	}

	private findIdentifier(value: string): Token | undefined {
		return this.tokens.find(
			(t) => t.type === "identifier" && t.value === value,
		);
	}

	private findString(value: string): Token | undefined {
		return this.tokens.find(
			(t) =>
				(t.type === "string" || t.type === "identifier") && t.value === value,
		);
	}
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function isPascal(value: string): boolean {
	if (value.includes(".")) {
		const [alias, ...rest] = value.split(".");
		return (
			/^[A-Z][A-Za-z0-9_]*$/.test(alias ?? "") &&
			rest.length === 1 &&
			/^[A-Z][A-Za-z0-9_]*$/.test(rest[0] ?? "")
		);
	}
	return /^[A-Z][A-Za-z0-9_]*$/.test(value);
}

function isLower(value: string): boolean {
	return /^[a-z_][A-Za-z0-9_]*$/.test(value);
}

/** `show.soldOut`, `session.user.name`: a lowercase name with optional
 * dotted segments. */
function isLowerPath(value: string): boolean {
	return /^[a-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(value);
}

/** One item of a `(…)` list: a value, or `name=value`. `value` is the
 * value's token; `token` is where the item starts. */
type ListItem = { token: Token; key?: string; value: Token };

/** A `(…)` list as read: where it opens, its items, and whether it was
 * sound, which it is not once it has been reported as an error. */
type ItemList = { open: Token; items: ListItem[]; sound: boolean };

/** An item as written: `name=value`, or the value alone. */
function written(item: ListItem): string {
	const value = asWritten(item.value);
	return item.key === undefined ? value : `${item.key}=${value}`;
}

/** Is the item a lowercase name and nothing else: a parameter? */
function isName(item: ListItem): boolean {
	return (
		item.key === undefined && isWord(item.value) && isLower(item.value.value)
	);
}

/** Does the word start in lower case, as data does and a Name does not? */
function startsLower(t: Token): boolean {
	return isLower(t.path?.[0] ?? "");
}

function dataOf(t: Token): UiData {
	return { kind: "data", path: t.path ?? [] };
}

function handleOf(t: Token): UiValue {
	const [id = "", ...path] = t.path ?? [];
	return { kind: "handle", id, path };
}

/** Quoted text, a number, or a ratio, as the value it is. */
function scalarOf(t: Token): UiValue | undefined {
	if (t.type === "string") return { kind: "text", text: t.value };
	const [first, second] = t.numbers ?? [];
	if (first !== undefined && second !== undefined)
		return { kind: "ratio", width: first, height: second };
	if (first !== undefined)
		return { kind: "number", value: first, text: t.value };
	return undefined;
}

/** A value token that is no data: quoted text, a number, a ratio, or a
 * Name. */
function literal(t: Token): UiValue {
	return scalarOf(t) ?? { kind: "name", name: asWritten(t) };
}

/** What `key=` is given when its key reads nothing more into it: quoted
 * text, a number, a ratio, or the word as text. */
function plainOf(t: Token): UiValue {
	return scalarOf(t) ?? { kind: "text", text: asWritten(t) };
}

/** A string token as content: its text, and the data between. */
function contentOf(t: Token): UiContent {
	return (t.parts ?? []).map((part) => {
		if (part.kind === "text") return { kind: "text", text: part.text };
		return part.id === undefined
			? { kind: "data", path: part.path }
			: { kind: "handle", id: part.id, path: part.path };
	});
}

/** A token as a message quotes it. */
function shown(t: Token | undefined): string {
	if (t?.type === "hook") return `@${t.value}`;
	if (t?.type === "dollar") return `$${t.value}`;
	return `${t?.value}`;
}

/** Is `t` a word: a name or a path, not a number and not punctuation? */
function isWord(t: Token | undefined): t is Token {
	return t?.type === "identifier" && t.path !== undefined;
}

/** Is `t` the punctuation `value`? Punctuation is an identifier token. */
function isPunctuation(t: Token | undefined, value: string): boolean {
	return (
		t?.type === "identifier" &&
		t.path === undefined &&
		t.numbers === undefined &&
		t.value === value
	);
}

/** Can `t` stand as a value: a word, a number, a string, or something
 * with a sigil? Which of them a place takes is for its check to say. */
function isValue(t: Token): boolean {
	if (t.type === "identifier")
		return t.path !== undefined || t.numbers !== undefined;
	return (
		t.type === "string" ||
		t.type === "hash" ||
		t.type === "tilde" ||
		t.type === "hook" ||
		t.type === "dollar"
	);
}

/** Can `t` be the value after `name=`? A value, or a route. */
function isPairValue(t: Token): boolean {
	return isValue(t) || t.type === "route";
}

/** A value token's source text: the tokenizer strips quotes and sigils. */
function asWritten(t: Token): string {
	if (t.type === "string") return `"${t.value}"`;
	if (t.type === "hash") return `#${t.value}`;
	if (t.type === "tilde") return `~${t.value}`;
	return shown(t);
}

/** The value after `name=` as text: what is quoted without its quotes. */
function valueText(t: Token): string {
	return t.type === "string" ? t.value : asWritten(t);
}
