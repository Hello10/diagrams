import { DiagramParser } from "../../DiagramParser.ts";
import type { ParseResult, Token } from "../../types.ts";
import type {
	StateDiagramAST,
	StateDirection,
	StateLink,
	StateNode,
	StateNote,
	Transition,
} from "./stateTypes.ts";

/**
 * Parses Mermaid state diagram source (the 12.x grammar) straight from the
 * text.
 *
 * The shared tokenizer cannot carry this grammar: descriptions, note
 * bodies, and style declarations are free text, ids take almost any
 * character, and `%%` ends a statement wherever it appears. So the parser
 * scans the source itself, statement by statement, and anything it does not
 * recognise is an error rather than a guess.
 *
 * Front matter is not its business: `parse` in `api.ts` takes it off, and
 * the title in it, before the source gets here.
 */

const DIRECTIONS: Record<string, StateDirection> = {
	TB: "TB",
	TD: "TB",
	BT: "BT",
	LR: "LR",
	RL: "RL",
};

/** A state id, as Mermaid's lexer has it: any run of characters other
 * than whitespace, `:`, `-` and `{`, stopping before a `%%` comment. It
 * cannot open with a quote, with `#` (a comment), or with `}`. */
const ID = /(?!["#}])(?:(?!%%)[^\s:\-{])+/y;

/** The text after a colon: a description or a transition's text. It runs
 * to the end of the line, a `%%` comment, or a `;`, and a colon in it must
 * have text after it. An entity code (`#quot;`) keeps its semicolon. */
const DESCRIPTION = /[ \t]*:((?:(?!%%)(?:#\w+;|[^:\n;]|:[^:\n;]))+)/y;

/** The text of a note written on one line: the same, with no colon. */
const NOTE_TEXT = /[ \t]*:((?:(?!%%)(?:#\w+;|[^:\n;]))+)/y;

/** One end of a transition, or the subject of a state statement. */
type Endpoint = {
	/** The id, or `[*]`. */
	id: string;
	star: boolean;
	className?: string;
	at: number;
};

/** How far a composite's body has got through its regions. */
type Regions = { index: number; used: boolean };

export class StateParser extends DiagramParser<StateDiagramAST> {
	private src = "";
	private at = 0;
	private states: StateNode[] = [];
	private byId = new Map<string, StateNode>();
	/** The composite holding each state; null at the top level. */
	private parentOf = new Map<string, StateNode | null>();
	private regions = new Map<string, Regions>();
	private transitions: Transition[] = [];
	private notes: StateNote[] = [];
	private classDefs: Record<string, string[]> = Object.create(null) as Record<
		string,
		string[]
	>;
	/** `class`, `style` and `click` statements, applied once every state is
	 * known. */
	private pendingClasses: Array<{ id: string; name: string }> = [];
	private pendingStyles: Array<{ id: string; styles: string[] }> = [];
	private pendingClicks: Array<{ id: string; link: StateLink; at: number }> =
		[];
	/** Where each state got a description beyond its first. */
	private extraDescriptionAt = new Map<string, number>();
	private direction: StateDirection | undefined;
	private accTitle: string | undefined;
	private accDescr: string | undefined;
	private failures = 0;

	constructor(tokens: Token[] = []) {
		super(tokens);
	}

	setSource(lines: string[]): this {
		this.src = blankDirectives(
			lines.map((line) => line.replace(/\r$/, "")).join("\n"),
		);
		return this;
	}

	parse(): ParseResult<StateDiagramAST> {
		this.parseHeader();
		this.parseDocument(null, 0);
		this.finish();

		const ast: StateDiagramAST = {
			type: "stateDiagram",
			states: this.states,
			transitions: this.transitions,
			notes: this.notes,
		};
		if (this.accTitle) ast.accTitle = this.accTitle;
		if (this.accDescr) ast.accDescr = this.accDescr;
		if (this.direction) ast.direction = this.direction;
		if (Object.keys(this.classDefs).length > 0) ast.classDefs = this.classDefs;
		return this.result(ast);
	}

	// ─── Document ────────────────────────────────────────────────────────────

	/** `stateDiagram-v2` or `stateDiagram`; a statement may follow it on the
	 * same line. */
	private parseHeader(): void {
		this.skipBlank();
		if (this.match(/stateDiagram(-v2)?(?=\s|$)/iy)) return;
		this.fail(
			"A state diagram starts with stateDiagram-v2 or stateDiagram.",
			this.at,
		);
	}

	/** Statements up to the end of the source, or to the `}` that closes
	 * `within`. */
	private parseDocument(within: StateNode | null, openedAt: number): void {
		while (true) {
			this.skipBlank();
			if (this.at >= this.src.length) {
				if (within) {
					this.fail(`state ${within.id} { has no closing }.`, openedAt);
				}
				return;
			}
			if (this.src[this.at] === "}") {
				this.at += 1;
				if (within) return;
				this.fail("} without a composite state.", this.at - 1);
				continue;
			}
			const before = this.failures;
			this.parseStatement(within);
			if (this.failures === before) this.endStatement(within);
			if (this.failures > before) this.recover(within);
		}
	}

	/** After a statement: the end of the line, a comment, or the `}` of the
	 * composite it is in. Mermaid would read on, and take what follows as
	 * more states; one statement to a line is the rule here. */
	private endStatement(within: StateNode | null): void {
		this.skipSpaces();
		const c = this.src[this.at];
		if (c === undefined || c === "\n" || c === "#") return;
		if (c === "}" && within) return;
		if (this.src.startsWith("%%", this.at)) return;
		this.fail(`Unexpected ${this.describeHere()}.`, this.at);
	}

	private parseStatement(within: StateNode | null): void {
		const start = this.at;

		// `direction` is a keyword only before a direction: Mermaid lets a
		// state be called `direction`.
		const direction = this.match(/direction[ \t]+(?!-->|:)([^\s}]+)/iy);
		if (direction) {
			const value = DIRECTIONS[(direction[1] ?? "").toUpperCase()];
			if (!value) {
				this.fail("direction is one of TB, TD, BT, LR, RL.", start);
				return;
			}
			if (within) within.direction = value;
			else this.direction = value;
			return;
		}
		// Likewise `accTitle` and `accDescr`, keywords only before `:` or `{`.
		if (this.match(/accTitle[ \t]*:[ \t]*/iy)) {
			this.accTitle = this.restText() || undefined;
			return;
		}
		if (this.match(/accDescr[ \t]*:[ \t]*/iy)) {
			this.accDescr = this.restText() || undefined;
			return;
		}
		if (this.match(/accDescr[ \t]*\{/iy)) {
			const close = this.src.indexOf("}", this.at);
			if (close === -1) {
				this.fail("accDescr { has no closing }.", start);
				return;
			}
			this.accDescr =
				this.src
					.slice(this.at, close)
					.split("\n")
					.map((line) => line.trim())
					.filter(Boolean)
					.join("\n") || undefined;
			this.at = close + 1;
			return;
		}
		// Parsed for Mermaid's sake; neither changes the picture there or here.
		if (this.match(/hide[ \t]+empty[ \t]+description(?![^\s}%])/iy)) return;
		if (this.match(/scale[ \t]+/iy)) {
			if (!this.match(/\d+[ \t]+width(?![^\s}%])/iy)) {
				this.fail("scale takes a number and width: scale 350 width.", start);
			}
			return;
		}
		if (this.match(/classDef[ \t]+/iy)) {
			this.parseClassDef(start);
			return;
		}
		if (this.match(/class[ \t]+/iy)) {
			this.parseClass(start);
			return;
		}
		if (this.match(/style[ \t]+/iy)) {
			this.parseStyle(start);
			return;
		}
		if (this.match(/click[ \t]+/iy)) {
			this.parseClick(start);
			return;
		}
		if (this.match(/state[ \t]+/iy)) {
			this.parseState(within, start);
			return;
		}
		if (this.match(/note[ \t]+/iy)) {
			this.parseNote(within, start);
			return;
		}
		if (this.match(/--(?!>)/y)) {
			if (!within) {
				this.fail("-- separates regions inside a composite state.", start);
				return;
			}
			// A divider with nothing before it divides nothing.
			const regions = this.regionsOf(within);
			if (regions.used) {
				regions.index += 1;
				regions.used = false;
			}
			return;
		}
		this.parseIdStatement(within);
	}

	// ─── States and transitions ──────────────────────────────────────────────

	/** `id`, `id : description`, or `id --> id [: text]`, each id optionally
	 * with `:::class`. */
	private parseIdStatement(within: StateNode | null): void {
		const start = this.at;
		const before = this.failures;
		const from = this.readEndpoint();
		if (!from) {
			if (this.failures === before) {
				this.fail(`Unexpected ${this.describeHere()}.`, start);
			}
			return;
		}
		this.skipSpaces();
		if (this.match(/-->/y)) {
			this.skipSpaces();
			const toAt = this.at;
			const to = this.readEndpoint();
			if (!to) {
				if (this.failures === before) {
					this.fail("Expected a state after -->.", toAt);
				}
				return;
			}
			const label = this.readDescription();
			if (this.failures > before) return;
			this.addTransition(from, to, label, within);
			return;
		}
		const description = this.readDescription();
		if (this.failures > before) return;
		if (from.star) {
			this.caution("[*] on its own is not drawn.", from.at);
			return;
		}
		const node = this.mention(from.id, within, from.at);
		if (from.className) addClass(node, from.className);
		if (description !== undefined) this.describe(node, description, start);
	}

	private addTransition(
		from: Endpoint,
		to: Endpoint,
		label: string | undefined,
		within: StateNode | null,
	): void {
		for (const end of [from, to]) {
			if (end.star) {
				if (end.className) {
					this.caution("A class on [*] is not drawn.", end.at);
				}
				continue;
			}
			const node = this.mention(end.id, within, end.at);
			if (end.className) addClass(node, end.className);
		}
		const transition: Transition = { from: from.id, to: to.id };
		if (label !== undefined) transition.label = label;
		// Only `[*]` depends on where the transition is written.
		if (within && (from.star || to.star)) {
			const regions = this.regionsOf(within);
			regions.used = true;
			transition.scope = within.id;
			transition.region = regions.index;
		}
		this.transitions.push(transition);
	}

	/** `[*]` or an id, then `:::class` if there is one. */
	private readEndpoint(): Endpoint | null {
		const at = this.at;
		let id: string;
		let star = false;
		if (this.src.startsWith("[*]", this.at)) {
			this.at += 3;
			id = "[*]";
			star = true;
		} else {
			const m = this.match(ID);
			if (!m) return null;
			id = m[0];
		}
		const endpoint: Endpoint = { id, star, at };
		if (this.match(/[ \t]*:::[ \t]*/y)) {
			const name = this.match(ID);
			if (!name) {
				this.fail("Expected a class name after :::.", this.at);
				return null;
			}
			endpoint.className = name[0];
		}
		return endpoint;
	}

	/** `: text`, if a colon is next. */
	private readDescription(): string | undefined {
		const text = this.match(DESCRIPTION)?.[1]?.trim();
		if (text) return text;
		this.skipSpaces();
		if (this.src[this.at] === ":") {
			this.fail("Expected text after the colon.", this.at);
		}
		return undefined;
	}

	/** `state id`, `state "description" as id`, either with a `{ … }` body,
	 * or `state id <<choice>>` (`<<fork>>`, `<<join>>`, or in `[[ ]]`). */
	private parseState(within: StateNode | null, start: number): void {
		const line = this.peekLine().split("%%")[0] ?? "";
		const marker =
			/^([^\n"{]*?)[ \t]*(?:<<(fork|join|choice)>>|\[\[(fork|join|choice)\]\])/i.exec(
				line,
			);
		if (marker) {
			const id = (marker[1] ?? "").trim();
			if (!isId(id)) {
				this.fail("State name must be a single word.", this.at);
				return;
			}
			const node = this.mention(id, within, this.at);
			node.kind = (marker[2] ?? marker[3] ?? "").toLowerCase() as
				| "fork"
				| "join"
				| "choice";
			this.at += marker[0].length;
			return;
		}

		let node: StateNode;
		if (this.src[this.at] === '"') {
			const close = this.src.indexOf('"', this.at + 1);
			if (close === -1) {
				this.fail("The state description has no closing quote.", this.at);
				return;
			}
			const description = this.src.slice(this.at + 1, close).trim();
			this.at = close + 1;
			if (!this.match(/[ \t]*as[ \t]+/iy)) {
				this.fail("Expected as and an id after the description.", this.at);
				return;
			}
			const idAt = this.at;
			const id = this.match(ID);
			if (!id) {
				this.fail("Expected a state id after as.", idAt);
				return;
			}
			node = this.mention(id[0], within, idAt);
			if (description) this.describe(node, description, start);
			// `state "text" as id : more text`
			const before = this.failures;
			const more = this.readDescription();
			if (this.failures > before) return;
			if (more !== undefined) this.describe(node, more, start);
		} else {
			const idAt = this.at;
			const id = this.match(ID);
			if (!id) {
				this.fail("state needs a name.", idAt);
				return;
			}
			this.skipSpaces();
			const next = this.src[this.at];
			const ended =
				next === undefined ||
				next === "\n" ||
				next === "{" ||
				next === "}" ||
				next === "#" ||
				this.src.startsWith("%%", this.at);
			if (!ended) {
				this.fail("State name must be a single word.", idAt);
				return;
			}
			node = this.mention(id[0], within, idAt);
		}

		this.skipSpaces();
		if (this.src[this.at] !== "{") return;
		this.at += 1;
		if (!node.children) node.children = [];
		this.parseDocument(node, start);
	}

	/** The state called `id`, made if this is its first mention. A state
	 * belongs to the last composite whose body mentions it; a mention at the
	 * top level never takes it out of one. */
	private mention(id: string, within: StateNode | null, at: number): StateNode {
		let node = this.byId.get(id);
		if (!node) {
			node = { id, kind: "state" };
			this.byId.set(id, node);
			this.place(node, within);
			return node;
		}
		if (!within) return node;
		const regions = this.regionsOf(within);
		regions.used = true;
		const parent = this.parentOf.get(id) ?? null;
		if (parent === within && node.region === regions.index) return node;
		for (let up: StateNode | null = within; up;) {
			if (up === node) {
				this.fail(`${id} cannot be inside itself.`, at);
				return node;
			}
			up = this.parentOf.get(up.id) ?? null;
		}
		const siblings = parent ? (parent.children ?? []) : this.states;
		siblings.splice(siblings.indexOf(node), 1);
		this.place(node, within);
		return node;
	}

	private place(node: StateNode, within: StateNode | null): void {
		this.parentOf.set(node.id, within);
		if (!within) {
			delete node.region;
			this.states.push(node);
			return;
		}
		const regions = this.regionsOf(within);
		regions.used = true;
		node.region = regions.index;
		if (!within.children) within.children = [];
		within.children.push(node);
	}

	private regionsOf(composite: StateNode): Regions {
		let regions = this.regions.get(composite.id);
		if (!regions) {
			regions = { index: 0, used: false };
			this.regions.set(composite.id, regions);
		}
		return regions;
	}

	/** The first description replaces the id as the state's name; each one
	 * after it is a line under the name. */
	private describe(node: StateNode, text: string, at: number): void {
		if (node.label === undefined) {
			node.label = text;
			return;
		}
		if (!node.descriptions) node.descriptions = [];
		node.descriptions.push(text);
		if (!this.extraDescriptionAt.has(node.id)) {
			this.extraDescriptionAt.set(node.id, at);
		}
	}

	// ─── Notes ───────────────────────────────────────────────────────────────

	/** `note left of id : text`, or the block form closed by `end note`. */
	private parseNote(within: StateNode | null, start: number): void {
		if (this.src[this.at] === '"') {
			// `note "text" as N1`: Mermaid reads it and draws nothing.
			const text = this.readQuoted();
			if (text === undefined) {
				this.fail("The note text has no closing quote.", this.at);
				return;
			}
			if (!this.match(/[ \t]*as[ \t]*/iy) || !this.match(ID)) {
				this.fail("Expected as and an id after the note text.", this.at);
				return;
			}
			this.caution("A floating note is not drawn.", start);
			return;
		}
		const side = this.match(/(left|right)[ \t]+of[ \t]+/iy);
		if (!side) {
			this.fail("note needs left of or right of, then a state.", start);
			return;
		}
		const position =
			(side[1] ?? "").toLowerCase() === "left" ? "left of" : "right of";
		const idAt = this.at;
		const id = this.match(ID);
		if (!id) {
			this.fail("Expected a state id for the note.", idAt);
			return;
		}

		this.skipSpaces();
		if (this.src[this.at] === ":") {
			const text = this.match(NOTE_TEXT)?.[1]?.trim();
			if (!text) {
				this.fail("The note has no text.", start);
				return;
			}
			const next = this.src[this.at];
			if (next === ":" || next === ";") {
				this.fail(
					`A note on one line cannot hold "${next}"; write it between note and end note.`,
					this.at,
				);
				return;
			}
			this.mention(id[0], within, idAt);
			this.notes.push({ position, state: id[0], text });
			return;
		}

		// Text on the opening line is the note's first line.
		const lines = [this.restText()];
		while (true) {
			if (this.at >= this.src.length) {
				this.fail("The note has no end note.", start);
				return;
			}
			this.at += 1;
			const line = this.peekLine();
			const end = /^[ \t]*end[ \t]+note\b/i.exec(line);
			if (end) {
				this.at += end[0].length;
				break;
			}
			if (!/^[ \t]*%%/.test(line)) lines.push(line.trim());
			this.at = this.lineEnd();
		}
		while (lines.length > 0 && !lines[0]) lines.shift();
		while (lines.length > 0 && !lines[lines.length - 1]) lines.pop();
		if (lines.length === 0) {
			this.fail("The note has no text.", start);
			return;
		}
		this.mention(id[0], within, idAt);
		this.notes.push({ position, state: id[0], text: lines.join("\n") });
	}

	// ─── Styling and links ───────────────────────────────────────────────────

	/** `classDef name property:value,…` */
	private parseClassDef(start: number): void {
		const name = this.match(/(\w+)[ \t]+/y)?.[1];
		const styles = splitStyles(this.restText());
		if (!name || styles.length === 0) {
			this.fail(
				"classDef needs a name and at least one property:value.",
				start,
			);
			return;
		}
		this.classDefs[name] = [...(this.classDefs[name] ?? []), ...styles];
	}

	/** `class id[, id] name`. The ids are words: letters, digits, `_`. */
	private parseClass(start: number): void {
		const m = /^(\w+(?:,[ \t]*\w+)*)[ \t]+(\S.*)$/.exec(this.restText());
		if (!m) {
			this.fail("class needs state ids and a class name.", start);
			return;
		}
		for (const id of (m[1] ?? "").split(",")) {
			for (const name of (m[2] ?? "").split(/\s+/)) {
				this.pendingClasses.push({ id: id.trim(), name });
			}
		}
	}

	/** `style id[,id] property:value,…`. The ids are words, as for `class`. */
	private parseStyle(start: number): void {
		const m = /^(\w+(?:,\w+)*)[ \t]+(\S.*)$/.exec(this.restText());
		const styles = splitStyles(m?.[2] ?? "");
		if (!m || styles.length === 0) {
			this.fail(
				"style needs state ids and at least one property:value.",
				start,
			);
			return;
		}
		for (const id of (m[1] ?? "").split(",")) {
			this.pendingStyles.push({ id, styles });
		}
	}

	/** `click id "url" "tooltip"` or `click id href "url"`. */
	private parseClick(start: number): void {
		const id = this.match(ID);
		if (!id) {
			this.fail("click needs a state id.", start);
			return;
		}
		this.skipSpaces();
		const named = this.match(/href[ \t]+/iy);
		const href = this.readQuoted();
		this.skipSpaces();
		const tooltip = named ? undefined : this.readQuoted();
		if (href === undefined || (!named && tooltip === undefined)) {
			this.fail(
				'click takes href "link", or "link" "tooltip", each in quotes.',
				start,
			);
			return;
		}
		const link: StateLink = { href };
		if (tooltip) link.tooltip = tooltip;
		this.pendingClicks.push({ id: id[0], link, at: start });
	}

	/** A quoted string on this line, without its quotes. */
	private readQuoted(): string | undefined {
		if (this.src[this.at] !== '"') return undefined;
		const close = this.src.indexOf('"', this.at + 1);
		if (close === -1 || close > this.lineEnd()) return undefined;
		const text = this.src.slice(this.at + 1, close);
		this.at = close + 1;
		return text;
	}

	/** Settle what could not be known until the whole source was read. */
	private finish(): void {
		// Regions: `--` splits a composite when it leaves it more than one.
		for (const node of this.byId.values()) {
			const parent = this.parentOf.get(node.id) ?? null;
			if (!parent || this.regionCount(parent) < 2) delete node.region;
			const count = node.children ? this.regionCount(node) : 0;
			if (count > 1) node.regions = count;
			const extraAt = this.extraDescriptionAt.get(node.id);
			if (node.children && extraAt !== undefined) {
				this.fail(
					`A composite state has one description; ${node.id} has more.`,
					extraAt,
				);
			}
		}
		for (const transition of this.transitions) {
			const scope = transition.scope && this.byId.get(transition.scope);
			if (!scope || this.regionCount(scope) < 2) delete transition.region;
		}

		// Mermaid ignores a class or a style for an id it does not know.
		for (const { id, name } of this.pendingClasses) {
			const node = this.byId.get(id);
			if (node) addClass(node, name);
		}
		for (const { id, styles } of this.pendingStyles) {
			const node = this.byId.get(id);
			if (node) node.styles = [...styles];
		}
		for (const { id, link, at } of this.pendingClicks) {
			const node = this.byId.get(id);
			if (node) node.link = link;
			else this.caution(`click names ${id}, which is not a state.`, at);
		}
	}

	private regionCount(composite: StateNode): number {
		const regions = this.regions.get(composite.id);
		if (!regions) return 0;
		return regions.used ? regions.index + 1 : regions.index;
	}

	// ─── Scanning ────────────────────────────────────────────────────────────

	/** Match a sticky regex at the position, and move past it. */
	private match(re: RegExp): RegExpExecArray | null {
		re.lastIndex = this.at;
		const m = re.exec(this.src);
		if (!m || m.index !== this.at) return null;
		this.at += m[0].length;
		return m;
	}

	private skipSpaces(): void {
		while (this.src[this.at] === " " || this.src[this.at] === "\t")
			this.at += 1;
	}

	/** Skip whitespace, newlines, and comments: `%%` or `#` to the end of
	 * the line. */
	private skipBlank(): void {
		while (this.at < this.src.length) {
			const c = this.src[this.at] as string;
			if (/\s/.test(c)) {
				this.at += 1;
			} else if (c === "#" || this.src.startsWith("%%", this.at)) {
				this.at = this.lineEnd();
			} else {
				return;
			}
		}
	}

	private lineEnd(): number {
		const nl = this.src.indexOf("\n", this.at);
		return nl === -1 ? this.src.length : nl;
	}

	private peekLine(): string {
		return this.src.slice(this.at, this.lineEnd());
	}

	/** The text up to the end of the line, without a `%%` comment or the
	 * space around it. */
	private restText(): string {
		const end = this.lineEnd();
		const text = this.src.slice(this.at, end);
		this.at = end;
		return (text.split("%%")[0] ?? "").trim();
	}

	/** After an error: on to the next line, or to the `}` on this one that
	 * closes the composite the error is in. */
	private recover(within: StateNode | null): void {
		const end = this.lineEnd();
		const close = within ? this.src.indexOf("}", this.at) : -1;
		this.at = close !== -1 && close < end ? close : end;
	}

	private describeHere(): string {
		const word = /^\S{1,20}/.exec(this.peekLine());
		return word ? `"${word[0]}"` : "end of line";
	}

	private position(offset: number): { line: number; col: number } {
		const before = this.src.slice(0, Math.max(0, offset));
		return {
			line: before.split("\n").length,
			col: offset - before.lastIndexOf("\n"),
		};
	}

	private fail(message: string, offset: number): void {
		this.failures += 1;
		this.errors.push({ message, ...this.position(offset), severity: "error" });
	}

	/** Something valid that this library does not draw. */
	private caution(message: string, offset: number): void {
		this.errors.push({
			message,
			...this.position(offset),
			severity: "warning",
		});
	}
}

/** Blank out `%%{ … }%%` directives, keeping every newline so positions
 * still match the source. */
function blankDirectives(source: string): string {
	return source.replace(/%%\{[\s\S]*?\}%%/g, (text) =>
		text.replace(/[^\n]/g, " "),
	);
}

function isId(text: string): boolean {
	ID.lastIndex = 0;
	const m = ID.exec(text);
	return m !== null && m.index === 0 && m[0].length === text.length;
}

function addClass(node: StateNode, name: string): void {
	if (!node.classes) node.classes = [];
	if (!node.classes.includes(name)) node.classes.push(name);
}

/** `fill:#f00,color:white;` as its declarations. */
function splitStyles(text: string): string[] {
	return text
		.split(",")
		.map((part) => part.replace(/;/g, "").trim())
		.filter(Boolean);
}
