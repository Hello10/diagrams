import type { HighlightKind } from "../../highlight.ts";
import { SourceParser } from "../../SourceParser.ts";
import { type ClassDefs, type Click, splitStyles } from "../../styling.ts";
import { decodeText, readQuoted } from "../../text.ts";
import type {
	StateDiagramAST,
	StateDirection,
	StateNode,
	StateNote,
	Transition,
} from "./stateTypes.ts";

/**
 * The one reader of Mermaid state diagram source (the 12.x grammar): it
 * scans the text statement by statement, builds the AST, and marks what
 * each stretch is as it goes. Anything it does not recognise is an error
 * rather than a guess.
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
const DESCRIPTION = /[ \t]*:((?:(?!%%)(?:#\w+;|[^:\n;]|:(?=[^:\n;])))+)/y;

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

export class StateParser extends SourceParser<StateDiagramAST> {
	private states: StateNode[] = [];
	private byId = new Map<string, StateNode>();
	/** The composite holding each state; null at the top level. */
	private parentOf = new Map<string, StateNode | null>();
	private regions = new Map<string, Regions>();
	private transitions: Transition[] = [];
	private notes: StateNote[] = [];
	private classDefs: ClassDefs = Object.create(null) as ClassDefs;
	/** `class`, `style` and `click` statements, applied once every state is
	 * known. */
	private pendingClasses: Array<{ id: string; name: string }> = [];
	private pendingStyles: Array<{ id: string; styles: string[] }> = [];
	private pendingClicks: Array<{ id: string; click: Click; at: number }> = [];
	/** Where each state got a description beyond its first. */
	private extraDescriptionAt = new Map<string, number>();
	private direction: StateDirection | undefined;
	private accTitle: string | undefined;
	private accDescr: string | undefined;
	/** Errors so far, warnings left out. */
	private failures = 0;

	protected read(): StateDiagramAST {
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
		return ast;
	}

	// ─── Document ────────────────────────────────────────────────────────────

	/** `stateDiagram-v2` or `stateDiagram`; a statement may follow it on the
	 * same line. */
	private parseHeader(): void {
		this.skipToStatement();
		if (this.keyword(/stateDiagram(?:-v2)?(?=\s|$)/iy)) return;
		this.fail(
			"A state diagram starts with stateDiagram-v2 or stateDiagram.",
			this.at,
		);
	}

	/** Statements up to the end of the source, or to the `}` that closes
	 * `within`. */
	private parseDocument(within: StateNode | null, openedAt: number): void {
		while (true) {
			this.skipToStatement();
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
		if (c === undefined || c === "\n" || c === "\r") return;
		if (c === "}" && within) return;
		if (this.comment()) return;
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
			this.mark(start, this.at, "keyword");
			if (within) within.direction = value;
			else this.direction = value;
			return;
		}
		// Likewise `accTitle` and `accDescr`, keywords only before `:` or `{`.
		if (this.keyword(/(accTitle)[ \t]*:[ \t]*/iy)) {
			this.accTitle = this.rest("label") || undefined;
			return;
		}
		if (this.keyword(/(accDescr)[ \t]*:[ \t]*/iy)) {
			this.accDescr = this.rest("label") || undefined;
			return;
		}
		if (this.keyword(/(accDescr)[ \t]*\{/iy)) {
			const close = this.src.indexOf("}", this.at);
			if (close === -1) {
				this.fail("accDescr { has no closing }.", start);
				return;
			}
			const lines: string[] = [];
			while (this.at < close) {
				const from = this.at;
				this.at = Math.min(this.lineEnd(), close);
				this.markTrimmed(from, "label");
				const line = this.src.slice(from, this.at).trim();
				if (line) lines.push(line);
				if (this.at < close) this.at += 1;
			}
			this.accDescr = lines.join("\n") || undefined;
			this.at = close + 1;
			return;
		}
		// Parsed for Mermaid's sake; neither changes the picture there or here.
		if (this.keyword(/hide[ \t]+empty[ \t]+description(?![^\s}%])/iy)) return;
		if (this.keyword(/(scale)[ \t]+/iy)) {
			const from = this.at;
			const size = this.keyword(/\d+[ \t]+(width)(?![^\s}%])/iy);
			if (!size) {
				this.fail("scale takes a number and width: scale 350 width.", start);
				return;
			}
			this.mark(from, from + size[0].search(/[ \t]/), "data");
			return;
		}
		if (this.keyword(/(classDef)[ \t]+/iy)) return this.parseClassDef(start);
		if (this.keyword(/(class)[ \t]+/iy)) return this.parseClass(start);
		if (this.keyword(/(style)[ \t]+/iy)) return this.parseStyle(start);
		if (this.keyword(/(click)[ \t]+/iy)) return this.parseClick(start);
		if (this.keyword(/(state)[ \t]+/iy)) return this.parseState(within, start);
		if (this.keyword(/(note)[ \t]+/iy)) return this.parseNote(within, start);
		if (this.match(/--(?!>)/y)) {
			this.mark(start, this.at, "operator");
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
		const arrowAt = this.at;
		if (this.match(/-->/y)) {
			this.mark(arrowAt, this.at, "operator");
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
			this.mark(at, this.at, "keyword");
			id = "[*]";
			star = true;
		} else {
			const found = this.id();
			if (found === undefined) return null;
			id = found;
		}
		const endpoint: Endpoint = { id, star, at };
		const separator = this.match(/([ \t]*):::[ \t]*/y);
		if (separator) {
			const from = this.at - separator[0].length + (separator[1] ?? "").length;
			this.mark(from, from + 3, "operator");
			const name = this.id();
			if (name === undefined) {
				this.fail("Expected a class name after :::.", this.at);
				return null;
			}
			endpoint.className = name;
		}
		return endpoint;
	}

	/** An id at the position, marked as a name. */
	private id(): string | undefined {
		const from = this.at;
		const m = this.match(ID);
		if (!m) return undefined;
		this.mark(from, this.at, "type");
		return m[0];
	}

	/** `: text`, if a colon is next: the text as it reads. */
	private readDescription(): string | undefined {
		const from = this.at;
		const m = this.match(DESCRIPTION);
		const text = m?.[1]?.trim();
		if (m && text) {
			this.markTrimmed(from + m[0].length - (m[1] ?? "").length, "label");
			return decodeText(text);
		}
		this.skipSpaces();
		if (this.src[this.at] === ":") {
			this.fail("Expected text after the colon.", this.at);
		}
		return undefined;
	}

	/** A quoted string at the position, marked as one: what it says. */
	private quoted(): string | undefined {
		const found = readQuoted(this.src, this.at);
		if (!found) return undefined;
		this.mark(this.at, found.end, "string");
		this.at = found.end;
		return found.text.text;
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
			const idAt = this.at + (marker[1] ?? "").indexOf(id);
			this.mark(idAt, idAt + id.length, "type");
			const node = this.mention(id, within, this.at);
			node.kind = (marker[2] ?? marker[3] ?? "").toLowerCase() as
				| "fork"
				| "join"
				| "choice";
			this.at += marker[0].length;
			this.markTrimmed(
				this.at - marker[0].length + (marker[1] ?? "").length,
				"keyword",
			);
			return;
		}

		let node: StateNode;
		if (this.src[this.at] === '"') {
			const description = this.quoted();
			if (description === undefined) {
				this.fail("The state description has no closing quote.", this.at);
				return;
			}
			if (!this.keyword(/[ \t]*(as)[ \t]+/iy)) {
				this.fail("Expected as and an id after the description.", this.at);
				return;
			}
			const idAt = this.at;
			const id = this.id();
			if (id === undefined) {
				this.fail("Expected a state id after as.", idAt);
				return;
			}
			node = this.mention(id, within, idAt);
			if (description) this.describe(node, description, start);
			// `state "text" as id : more text`
			const before = this.failures;
			const more = this.readDescription();
			if (this.failures > before) return;
			if (more !== undefined) this.describe(node, more, start);
		} else {
			const idAt = this.at;
			const id = this.id();
			if (id === undefined) {
				this.fail("state needs a name.", idAt);
				return;
			}
			this.skipSpaces();
			const next = this.src[this.at];
			const ended =
				next === undefined ||
				next === "\n" ||
				next === "\r" ||
				next === "{" ||
				next === "}" ||
				next === "#" ||
				this.src.startsWith("%%", this.at);
			if (!ended) {
				this.fail("State name must be a single word.", idAt);
				return;
			}
			node = this.mention(id, within, idAt);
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
			if (this.quoted() === undefined) {
				this.fail("The note text has no closing quote.", this.at);
				return;
			}
			if (!this.keyword(/[ \t]*(as)[ \t]*/iy) || this.id() === undefined) {
				this.fail("Expected as and an id after the note text.", this.at);
				return;
			}
			this.caution("A floating note is not drawn.", start);
			return;
		}
		const side = this.keyword(/((left|right)[ \t]+of)[ \t]+/iy);
		if (!side) {
			this.fail("note needs left of or right of, then a state.", start);
			return;
		}
		const position =
			(side[2] ?? "").toLowerCase() === "left" ? "left of" : "right of";
		const idAt = this.at;
		const id = this.id();
		if (id === undefined) {
			this.fail("Expected a state id for the note.", idAt);
			return;
		}

		this.skipSpaces();
		if (this.src[this.at] === ":") {
			const from = this.at + 1;
			const text = this.match(NOTE_TEXT)?.[1]?.trim();
			if (!text) {
				this.fail("The note has no text.", start);
				return;
			}
			this.markTrimmed(from, "label");
			const next = this.src[this.at];
			if (next === ":" || next === ";") {
				this.fail(
					`A note on one line cannot hold "${next}"; write it between note and end note.`,
					this.at,
				);
				return;
			}
			this.mention(id, within, idAt);
			this.notes.push({ position, state: id, text: decodeText(text) });
			return;
		}

		// Text on the opening line is the note's first line.
		const lines = [this.rest("label")];
		this.skipLine();
		while (true) {
			if (this.at >= this.src.length) {
				this.fail("The note has no end note.", start);
				return;
			}
			this.at += 1;
			const from = this.at;
			if (this.keyword(/[ \t]*(end[ \t]+note)\b/iy)) break;
			lines.push(this.restOfLine().trim());
			this.markTrimmed(from, "label");
		}
		while (lines.length > 0 && !lines[0]) lines.shift();
		while (lines.length > 0 && !lines[lines.length - 1]) lines.pop();
		if (lines.length === 0) {
			this.fail("The note has no text.", start);
			return;
		}
		this.mention(id, within, idAt);
		this.notes.push({
			position,
			state: id,
			text: decodeText(lines.join("\n")),
		});
	}

	// ─── Styling and links ───────────────────────────────────────────────────

	/** `classDef name property:value,…` */
	private parseClassDef(start: number): void {
		const from = this.at;
		const name = this.match(/(\w+)[ \t]+/y)?.[1];
		if (name) this.mark(from, from + name.length, "type");
		const styles = this.declarations();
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
		const from = this.at;
		const ids = this.match(/(\w+(?:,[ \t]*\w+)*)[ \t]+(?=\S)/y)?.[1];
		const names = ids ? this.rest("type") : "";
		if (!ids || !names) {
			this.fail("class needs state ids and a class name.", start);
			return;
		}
		this.mark(from, from + ids.length, "type");
		for (const id of ids.split(",")) {
			for (const name of names.split(/\s+/)) {
				this.pendingClasses.push({ id: id.trim(), name });
			}
		}
	}

	/** `style id[,id] property:value,…`. The ids are words, as for `class`. */
	private parseStyle(start: number): void {
		const from = this.at;
		const ids = this.match(/(\w+(?:,\w+)*)[ \t]+(?=\S)/y)?.[1];
		const styles = ids ? this.declarations() : [];
		if (!ids || styles.length === 0) {
			this.fail(
				"style needs state ids and at least one property:value.",
				start,
			);
			return;
		}
		this.mark(from, from + ids.length, "type");
		for (const id of ids.split(",")) {
			this.pendingStyles.push({ id, styles });
		}
	}

	/** The style declarations that end a statement. Mermaid drops every
	 * `;` from them. */
	private declarations(): string[] {
		return splitStyles(this.rest("data").replace(/;/g, ""));
	}

	/** `click id "url" "tooltip"` or `click id href "url"`. */
	private parseClick(start: number): void {
		const id = this.id();
		if (id === undefined) {
			this.fail("click needs a state id.", start);
			return;
		}
		this.skipSpaces();
		const named = this.keyword(/(href)[ \t]+/iy);
		const href = this.quoted();
		this.skipSpaces();
		const tooltip = named ? undefined : this.quoted();
		if (href === undefined || (!named && tooltip === undefined)) {
			this.fail(
				'click takes href "link", or "link" "tooltip", each in quotes.',
				start,
			);
			return;
		}
		const click: Click = { href };
		if (tooltip) click.tooltip = tooltip;
		this.pendingClicks.push({ id, click, at: start });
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
		for (const { id, click, at } of this.pendingClicks) {
			const node = this.byId.get(id);
			if (node) node.click = click;
			else this.caution(`click names ${id}, which is not a state.`, at);
		}
	}

	private regionCount(composite: StateNode): number {
		const regions = this.regions.get(composite.id);
		if (!regions) return 0;
		return regions.used ? regions.index + 1 : regions.index;
	}

	// ─── Scanning ────────────────────────────────────────────────────────────

	/** On to the next statement: past whitespace, newlines, and comments. */
	private skipToStatement(): void {
		while (this.at < this.src.length) {
			if (/\s/.test(this.src[this.at] as string)) this.at += 1;
			else if (!this.comment()) return;
		}
	}

	/** A comment at the position, `%%` or `#` to the end of the line:
	 * marked and passed. */
	private comment(): boolean {
		if (this.src[this.at] !== "#" && !this.src.startsWith("%%", this.at)) {
			return false;
		}
		const from = this.at;
		this.skipLine();
		this.markTrimmed(from, "comment");
		return true;
	}

	/** The text up to the end of the line or a `%%` comment, without the
	 * space around it, marked as `kind`. */
	private rest(kind: HighlightKind): string {
		const from = this.at;
		const line = this.peekLine();
		const comment = line.indexOf("%%");
		this.at += comment === -1 ? line.length : comment;
		this.markTrimmed(from, kind);
		return this.src.slice(from, this.at).trim();
	}

	/** After an error: on to the next line, or to the `}` on this one that
	 * closes the composite the error is in. */
	private recover(within: StateNode | null): void {
		const end = this.lineEnd();
		const close = within ? this.src.indexOf("}", this.at) : -1;
		this.at = close !== -1 && close < end ? close : end;
	}

	protected override fail(message: string, offset: number): void {
		this.failures += 1;
		super.fail(message, offset);
	}

	/** Report something valid that this library does not draw. */
	private caution(message: string, offset: number): void {
		super.fail(message, offset);
		const warning = this.errors[this.errors.length - 1];
		if (warning) warning.severity = "warning";
	}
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
