import { DiagramParser } from "../../DiagramParser.ts";
import type { ParseResult, Token } from "../../types.ts";
import { decodeText } from "../flowchart/FlowchartParser.ts";
import {
	AFTER_NAME,
	ARROW,
	FROM_MARKERS,
	PLAIN_NAME,
	parseMember,
	TO_MARKERS,
} from "./classText.ts";
import type {
	ClassCallback,
	ClassDiagramAST,
	ClassDirection,
	ClassInterface,
	ClassLink,
	ClassMarker,
	ClassNamespace,
	ClassNode,
	ClassNote,
	ClassRelationship,
} from "./classTypes.ts";

/**
 * Parses Mermaid class diagram source (the 12.x grammar) straight from the
 * text.
 *
 * The shared tokenizer cannot carry this grammar: member text, generics,
 * backtick names, annotations, and style declarations all need their own
 * lexing. So the parser scans the source itself, statement by statement, and
 * anything it does not recognise is an error rather than a guess.
 */

/** Mermaid's class grammar has the four; `TD` is the flowchart's name for
 * `TB` and is read as it. */
const DIRECTIONS: Record<string, ClassDirection> = {
	TB: "TB",
	TD: "TB",
	BT: "BT",
	LR: "LR",
	RL: "RL",
};

const NAME = new RegExp(PLAIN_NAME, "yu");
const ARROW_AT = new RegExp(ARROW, "yu");
const AFTER_NAME_AT = new RegExp(AFTER_NAME, "yu");

/** A style class name, as in `:::name` and `cssClass "A" name`, and the
 * name of an annotation written outside a class body. */
const WORD = /[\p{L}\p{N}_-]+/uy;

/** Statement keywords: one of these alone on a line is an unfinished
 * statement, not a class name. */
const KEYWORD_NEEDS: Record<string, string> = {
	class: "a name",
	namespace: "a name",
	note: 'its text in "quotes"',
	direction: "TB, BT, LR or RL",
	style: "a class and its properties",
	classDef: "a name and its properties",
	cssClass: "class names and a style class",
	link: "a class and a link",
	callback: "a class and a function name",
	click: "a class, then href or call",
};

/** A class as it is named in a statement: `Name`, `` `Any name` ``, and
 * either with a generic (`Name~T~`). */
type Operand = { id: string; typeParam?: string };

/** One side of an arrow as written. */
type End = { operand: Operand; marker: ClassMarker; cardinality?: string };

/** What a `link`, `callback`, or `click` statement gives a class. */
type Interaction = {
	link?: ClassLink;
	callback?: ClassCallback;
	tooltip?: string;
};

export class ClassParser extends DiagramParser<ClassDiagramAST> {
	private src = "";
	private at = 0;
	/** Set by `fail`: the statement being read is abandoned. */
	private failed = false;
	private direction: ClassDirection = "TB";
	private classes: ClassNode[] = [];
	private classMap = new Map<string, ClassNode>();
	private relationships: ClassRelationship[] = [];
	private interfaces: ClassInterface[] = [];
	private notes: ClassNote[] = [];
	private namespaces: ClassNamespace[] = [];
	private namespaceMap = new Map<string, ClassNamespace>();
	/** The namespace each class is in: the last one to declare it. */
	private ownerOf = new Map<string, ClassNamespace>();
	private classDefs: Record<string, string[]> = {};
	/** `style`, `cssClass`, `link`, `callback`, and `click` statements,
	 * applied once every class is known. */
	private pendingStyles: Array<{ id: string; styles: string[]; at: number }> =
		[];
	private pendingClasses: Array<{ id: string; name: string; at: number }> = [];
	private pendingInteractions: Array<{
		id: string;
		interaction: Interaction;
		at: number;
	}> = [];
	private title: string | undefined;
	private accTitle: string | undefined;
	private accDescr: string | undefined;

	constructor(tokens: Token[] = []) {
		super(tokens);
	}

	setSource(lines: string[]): this {
		this.src = blankComments(lines.join("\n").replace(/\r/g, " "));
		return this;
	}

	parse(): ParseResult<ClassDiagramAST> {
		this.readFrontMatter();
		this.parseHeader();
		this.parseStatements(null);
		this.applyPending();

		const ast: ClassDiagramAST = {
			type: "classDiagram",
			direction: this.direction,
			classes: this.classes,
			relationships: this.relationships,
			interfaces: this.interfaces,
			notes: this.notes,
			namespaces: this.namespaces,
			classDefs: this.classDefs,
		};
		if (this.title) ast.title = this.title;
		if (this.accTitle) ast.accTitle = this.accTitle;
		if (this.accDescr) ast.accDescr = this.accDescr;
		this.errors.sort((a, b) => a.line - b.line || a.col - b.col);
		return this.result(ast);
	}

	// ─── Document ────────────────────────────────────────────────────────────

	/** A `---` block before the header: its `title` names the diagram, and
	 * the rest (`config`) is settings this renderer has no use for. */
	private readFrontMatter(): void {
		const m = /^\s*---[ \t]*\n([\s\S]*?)\n[ \t]*---[ \t]*(?=\n|$)/.exec(
			this.src,
		);
		if (!m) return;
		const title = /^[ \t]*title[ \t]*:[ \t]*(.*)$/m.exec(m[1] ?? "");
		const text = title?.[1]?.trim();
		if (text) {
			this.title = /^(".*"|'.*')$/.test(text) ? text.slice(1, -1) : text;
		}
		this.at = m[0].length;
	}

	/** `classDiagram` or `classDiagram-v2`, alone on the first line. */
	private parseHeader(): void {
		this.skipBlank();
		const start = this.at;
		const head = this.match(/classDiagram(?:-v2)?(?![\w-])/y);
		if (!head) return;
		if (!this.endStatement(null)) {
			this.fail(
				`Unexpected ${this.describeHere()} after ${head[0]}: the diagram starts on the next line.`,
				this.at,
			);
			this.at = start;
			this.skipLine();
		}
	}

	/** Statements up to the end of the source, or to the `}` that closes
	 * `within`: how many there were, and whether that `}` came. */
	private parseStatements(within: ClassNamespace | null): {
		count: number;
		closed: boolean;
	} {
		let count = 0;
		while (true) {
			this.skipBlank();
			if (this.at >= this.src.length) {
				if (within) {
					this.fail(
						`namespace ${within.id} has no closing }.`,
						this.src.length,
					);
				}
				return { count, closed: false };
			}
			if (this.src[this.at] === "}") {
				if (within) {
					this.at += 1;
					return { count, closed: true };
				}
				this.fail("} with nothing to close.", this.at);
				this.at += 1;
				continue;
			}
			count += 1;
			this.failed = false;
			this.parseStatement(within);
			if (this.failed) this.skipLine();
		}
	}

	private parseStatement(within: ClassNamespace | null): void {
		const start = this.at;
		if (this.keyword("namespace")) {
			this.parseNamespace(within, start);
			return;
		}
		if (this.keyword("class")) {
			this.parseClass(within);
			return;
		}
		if (this.keyword("note")) {
			this.parseNote(within);
			return;
		}
		if (within) {
			this.fail(
				"Only class, note and namespace statements can go inside a namespace.",
				start,
			);
			return;
		}

		if (this.keyword("direction")) {
			const word = this.match(/[^\s;]+/y)?.[0] ?? "";
			const direction = DIRECTIONS[word];
			if (!direction) {
				this.fail(
					`Unknown direction "${word}": use TB, BT, LR or RL.`,
					this.at - word.length,
				);
				return;
			}
			this.direction = direction;
			this.expectEnd(null, `direction ${word}`);
			return;
		}
		if (this.match(/accTitle[ \t]*:[ \t]*/y)) {
			this.accTitle = this.restOfLine().trim();
			return;
		}
		if (this.match(/accDescr[ \t]*:[ \t]*/y)) {
			this.accDescr = this.restOfLine().trim();
			return;
		}
		if (this.match(/accDescr[ \t]*\{/y)) {
			const close = this.src.indexOf("}", this.at);
			if (close === -1) {
				this.fail("accDescr { has no closing }.", start);
				this.at = this.src.length;
				return;
			}
			this.accDescr = this.src
				.slice(this.at, close)
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean)
				.join("\n");
			this.at = close + 1;
			this.expectEnd(null, "}");
			return;
		}
		if (this.src.startsWith("<<", this.at)) {
			this.parseAnnotationStatement();
			return;
		}
		if (this.keyword("style")) {
			this.parseStyle(start);
			return;
		}
		if (this.keyword("classDef")) {
			this.parseClassDef(start);
			return;
		}
		if (this.keyword("cssClass")) {
			this.parseCssClass(start);
			return;
		}
		if (this.keyword("link")) {
			this.parseLink(start);
			return;
		}
		if (this.keyword("callback")) {
			this.parseCallback(start);
			return;
		}
		if (this.keyword("click")) {
			this.parseClick(start);
			return;
		}
		this.parseNameStatement(start);
	}

	/** Move past a statement keyword and the space after it. Keywords are
	 * lower case and whole words, as in Mermaid; one followed by an arrow or
	 * a `:` is a class of that name (`note --> Pad`), and is left alone. */
	private keyword(word: string): boolean {
		const start = this.at;
		if (!this.src.startsWith(word, start)) return false;
		const after = start + word.length;
		const next = this.src[after];
		if (next !== " " && next !== "\t") return false;
		this.at = after;
		this.skipSpaces();
		AFTER_NAME_AT.lastIndex = this.at;
		const m = AFTER_NAME_AT.exec(this.src);
		const c = this.src[this.at];
		if ((m && m.index === this.at) || c === undefined || c === "\n") {
			this.at = start;
			return false;
		}
		return true;
	}

	// ─── Namespaces ──────────────────────────────────────────────────────────

	/** `namespace Name {`, `namespace A.B.C {`, `namespace Name["Label"] {`,
	 * each with its statements up to the closing `}`. */
	private parseNamespace(parent: ClassNamespace | null, start: number): void {
		const name =
			this.match(/`([^`\n]+)`/y)?.[1] ?? this.match(NAME)?.[0] ?? undefined;
		if (!name) {
			this.fail("namespace needs a name.", this.at);
			return;
		}
		this.skipSpaces();
		const label = this.parseLabel("namespace");
		if (label === null) return;
		this.skipSpaces();
		if (this.src[this.at] !== "{") {
			this.fail(`namespace ${name} needs a { on the same line.`, this.at);
			return;
		}
		this.at += 1;
		const namespace = this.openNamespace(
			parent ? `${parent.id}.${name}` : name,
			label,
		);
		const body = this.parseStatements(namespace);
		if (!body.closed) return;
		this.failed = false;
		if (body.count === 0) {
			this.fail(
				`namespace ${namespace.id} is empty: it needs a class, a note, or a namespace inside it.`,
				start,
			);
			return;
		}
		this.expectEnd(parent, "}");
	}

	/** The namespace with this qualified name, and every one above it:
	 * `A.B.C` is `C` inside `B` inside `A`. */
	private openNamespace(id: string, label: string | undefined): ClassNamespace {
		let namespace: ClassNamespace | undefined;
		let path = "";
		for (const part of id.split(".")) {
			const parentId = path;
			path = path === "" ? part : `${path}.${part}`;
			namespace = this.namespaceMap.get(path);
			if (!namespace) {
				namespace = { id: path, label: part, classes: [] };
				if (parentId) namespace.parent = parentId;
				this.namespaces.push(namespace);
				this.namespaceMap.set(path, namespace);
			}
		}
		const leaf = namespace as ClassNamespace;
		if (label) leaf.label = label;
		return leaf;
	}

	/** Put a class in a namespace; a class declared in two belongs to the
	 * second, as in Mermaid. */
	private claim(classId: string, namespace: ClassNamespace): void {
		const owner = this.ownerOf.get(classId);
		if (owner === namespace) return;
		if (owner) owner.classes.splice(owner.classes.indexOf(classId), 1);
		namespace.classes.push(classId);
		this.ownerOf.set(classId, namespace);
	}

	// ─── Classes ─────────────────────────────────────────────────────────────

	/** `class Name`, with any of a generic and a `["label"]`, then one of
	 * `:::styleClass` and `<<annotation>>`, then a `{ … }` body. */
	private parseClass(within: ClassNamespace | null): void {
		const name = this.parseOperand();
		if (!name) {
			this.fail("class needs a name.", this.at);
			return;
		}
		const node = this.classFor(name);
		// A declaration says what the class's type parameter is, even for a
		// class an earlier relationship created without one.
		if (name.typeParam !== undefined) node.typeParam = name.typeParam;
		if (within) this.claim(node.id, within);

		this.skipSpaces();
		const label = this.parseLabel("class");
		if (label === null) return;
		if (label !== undefined) node.label = label;

		this.skipSpaces();
		if (this.match(/:::/y)) {
			const styleClass = this.match(WORD)?.[0];
			if (!styleClass) {
				this.fail("::: needs a style class name.", this.at);
				return;
			}
			pushUnique(node.cssClasses, styleClass);
		} else if (this.match(/<<[ \t]*/y)) {
			const annotation = this.match(WORD)?.[0];
			if (!annotation || !this.match(/[ \t]*>>/y)) {
				this.fail(
					"An annotation beside a class name is one word: <<interface>>.",
					this.at,
				);
				return;
			}
			node.annotations.push(annotation);
		}

		this.skipSpaces();
		if (this.src[this.at] === "{" && !this.parseBody(node)) return;
		this.expectEnd(within, `class ${node.id}`);
	}

	/** The members between `{` and `}`, one to a line. */
	private parseBody(node: ClassNode): boolean {
		const open = this.at;
		const close = this.src.indexOf("}", open + 1);
		if (close === -1) {
			this.fail(`class ${node.id} { has no closing }.`, open);
			this.at = this.src.length;
			return false;
		}
		const nested = this.src.indexOf("{", open + 1);
		if (nested !== -1 && nested < close) {
			this.fail("{ cannot be used inside a class body.", nested);
			this.at = close + 1;
			return false;
		}
		for (const line of this.src.slice(open + 1, close).split("\n")) {
			addMember(node, line);
		}
		this.at = close + 1;
		return true;
	}

	/** `<<interface>> Shape` on a line of its own. */
	private parseAnnotationStatement(): void {
		this.at += 2;
		this.skipSpaces();
		const annotation = this.match(WORD)?.[0];
		if (!annotation || !this.match(/[ \t]*>>/y)) {
			this.fail(
				"An annotation on its own line is one word, then the class: <<interface>> Shape.",
				this.at,
			);
			return;
		}
		this.skipSpaces();
		const name = this.parseOperand();
		if (!name) {
			this.fail(`<<${annotation}>> needs the class it is for.`, this.at);
			return;
		}
		this.classFor(name).annotations.push(annotation);
		this.expectEnd(null, name.id);
	}

	/** `["text"]` at the position. Undefined when there is none; null, with
	 * an error, when it is malformed. */
	private parseLabel(of: string): string | undefined | null {
		if (this.src[this.at] !== "[") return undefined;
		const open = this.at;
		this.at += 1;
		this.skipSpaces();
		const label = this.parseString();
		this.skipSpaces();
		if (label === undefined || this.src[this.at] !== "]") {
			if (!this.failed) {
				this.fail(`A ${of} label is written ["like this"].`, open);
			}
			return null;
		}
		this.at += 1;
		return label;
	}

	private classFor(name: Operand): ClassNode {
		let node = this.classMap.get(name.id);
		if (!node) {
			node = {
				id: name.id,
				annotations: [],
				members: [],
				cssClasses: [],
				styles: [],
			};
			if (name.typeParam !== undefined) node.typeParam = name.typeParam;
			this.classes.push(node);
			this.classMap.set(name.id, node);
		}
		return node;
	}

	// ─── Notes ───────────────────────────────────────────────────────────────

	/** `note "text"` and `note for Class "text"`. */
	private parseNote(within: ClassNamespace | null): void {
		const note: ClassNote = { text: "" };
		if (this.match(/for[ \t]+/y)) {
			const target = this.parseOperand();
			if (!target) {
				this.fail("note for needs a class name.", this.at);
				return;
			}
			note.target = target.id;
			this.skipSpaces();
		}
		const text = this.parseString();
		if (text === undefined) {
			if (!this.failed) this.fail('A note\'s text goes in "quotes".', this.at);
			return;
		}
		note.text = text;
		if (within) note.namespace = within.id;
		this.notes.push(note);
		this.expectEnd(within, "the note");
	}

	// ─── Relationships and `Name : member` ───────────────────────────────────

	/** A statement that starts with a class name: a relationship, or a
	 * member for that class. */
	private parseNameStatement(start: number): void {
		const first = this.parseOperand();
		if (!first) {
			this.fail(`Unexpected ${this.describeHere()}.`, start);
			return;
		}
		this.skipSpaces();
		if (this.src[this.at] === ":" && !this.src.startsWith(":::", this.at)) {
			const text = this.parseAfterColon("A member written after a colon");
			if (text !== undefined) addMember(this.classFor(first), text);
			return;
		}

		const mark = this.at;
		const firstCardinality = this.parseString();
		if (this.failed) return;
		this.skipSpaces();
		const arrow = this.match(ARROW_AT);
		if (!arrow) {
			this.at = mark;
			if (!this.endStatement(null)) {
				this.fail(
					`Unexpected ${this.describeHere()} after ${first.id}.`,
					this.at,
				);
				return;
			}
			const needs = KEYWORD_NEEDS[first.id];
			if (needs) {
				this.fail(`${first.id} needs ${needs}.`, start);
			} else {
				// Mermaid reads a name on its own and does nothing with it.
				this.warnAt(
					`${first.id} on its own does nothing: write class ${first.id}.`,
					start,
				);
			}
			return;
		}
		this.skipSpaces();
		const secondCardinality = this.parseString();
		if (this.failed) return;
		this.skipSpaces();
		const second = this.parseOperand();
		if (!second) {
			this.fail(
				`A relationship needs a class after ${arrow[0].trim()}.`,
				this.at,
			);
			return;
		}
		this.skipSpaces();
		let label: string | undefined;
		if (this.src[this.at] === ":" && !this.src.startsWith(":::", this.at)) {
			const text = this.parseAfterColon("A relationship's label");
			if (text === undefined) return;
			label = decodeText(text) || undefined;
		} else if (!this.expectEnd(null, second.id)) {
			return;
		}

		this.addRelationship(
			{
				operand: first,
				marker: FROM_MARKERS[arrow[1] ?? ""] ?? "none",
				cardinality: firstCardinality,
			},
			{
				operand: second,
				marker: TO_MARKERS[arrow[3] ?? ""] ?? "none",
				cardinality: secondCardinality,
			},
			arrow[2] === ".." ? "dashed" : "solid",
			label,
		);
	}

	/** The text after a `:`, to the end of the statement. Mermaid ends it at
	 * a second `:` or a `;` and then has nothing to read the rest as, so
	 * neither can be inside it. */
	private parseAfterColon(what: string): string | undefined {
		this.at += 1;
		const text = this.match(/[^:;\n]*/y)?.[0] ?? "";
		const c = this.src[this.at];
		if (c === ":") {
			this.fail(`${what} cannot have a ":" in it.`, this.at);
			return undefined;
		}
		if (!this.endStatement(null)) {
			this.fail(`${what} cannot have a ";" in it.`, this.at);
			return undefined;
		}
		return text.trim();
	}

	/** Record a relationship the way it was written. A lollipop with
	 * nothing on its other end is an interface the class there provides,
	 * not a class of its own; classes are created in the order named. */
	private addRelationship(
		from: End,
		to: End,
		line: ClassRelationship["line"],
		label: string | undefined,
	): void {
		const provides = (lollipop: End, other: End) =>
			lollipop.marker === "lollipop" && other.marker === "none";
		const endId = (end: End, other: End): string => {
			if (!provides(end, other)) return this.classFor(end.operand).id;
			const face: ClassInterface = {
				id: `interface${this.interfaces.length}`,
				label:
					end.operand.typeParam === undefined
						? end.operand.id
						: `${end.operand.id}~${end.operand.typeParam}~`,
				class: other.operand.id,
			};
			this.interfaces.push(face);
			return face.id;
		};
		const relationship: ClassRelationship = {
			from: endId(from, to),
			to: endId(to, from),
			fromMarker: from.marker,
			toMarker: to.marker,
			line,
		};
		if (label) relationship.label = label;
		if (from.cardinality) relationship.fromCardinality = from.cardinality;
		if (to.cardinality) relationship.toCardinality = to.cardinality;
		this.relationships.push(relationship);
	}

	// ─── Styling and interaction ─────────────────────────────────────────────

	/** `style Class property:value,…` */
	private parseStyle(start: number): void {
		const name = this.parseOperand();
		this.skipSpaces();
		const styles = name ? this.parseStyles() : undefined;
		if (name && styles) {
			this.pendingStyles.push({ id: name.id, styles, at: start });
		} else if (!this.failed) {
			this.fail("style needs a class and at least one property:value.", start);
		}
	}

	/** `classDef name[,name] property:value,…` */
	private parseClassDef(start: number): void {
		const names = (this.match(/[^\s;]+/y)?.[0] ?? "")
			.split(",")
			.filter(Boolean);
		this.skipSpaces();
		const styles = names.length > 0 ? this.parseStyles() : undefined;
		if (!styles) {
			if (!this.failed) {
				this.fail(
					"classDef needs a name and at least one property:value.",
					start,
				);
			}
			return;
		}
		// A second classDef for a name adds to the first, as in Mermaid.
		for (const name of names) {
			this.classDefs[name] = [...(this.classDefs[name] ?? []), ...styles];
		}
	}

	/** `cssClass "Class[,Class]" styleClass` */
	private parseCssClass(start: number): void {
		const ids = this.parseString();
		this.skipSpaces();
		const name = this.match(WORD)?.[0];
		if (ids === undefined || !name) {
			if (!this.failed) {
				this.fail(
					'cssClass needs class names in "quotes" and a style class.',
					start,
				);
			}
			return;
		}
		for (const id of ids.split(",")) {
			const trimmed = id.trim();
			if (trimmed) this.pendingClasses.push({ id: trimmed, name, at: start });
		}
		this.expectEnd(null, name);
	}

	/** The declarations to the end of the statement. Undefined when there
	 * are none; undefined with an error when one is not `property:value`. */
	private parseStyles(): string[] | undefined {
		const at = this.at;
		const styles = this.restOfLine()
			.replace(/;[ \t]*$/, "")
			.split(/(?<!\\),/)
			.map((part) => part.replace(/\\,/g, ",").trim())
			.filter(Boolean);
		const bad = styles.find((style) => !/^[\w-]+\s*:\s*\S/.test(style));
		if (bad !== undefined) {
			this.fail(`"${bad}" is not a property:value.`, at);
			return undefined;
		}
		return styles.length > 0 ? styles : undefined;
	}

	/** `link Class "url" ["tooltip"] [_target]` */
	private parseLink(start: number): void {
		const name = this.parseOperand();
		this.skipSpaces();
		if (!name) {
			this.fail("link needs a class name.", start);
			return;
		}
		this.parseHref(name.id, start);
	}

	/** `callback Class "function" ["tooltip"]` */
	private parseCallback(start: number): void {
		const name = this.parseOperand();
		this.skipSpaces();
		const callback = name ? this.parseString() : undefined;
		if (!name || !callback) {
			if (!this.failed) {
				this.fail('callback needs a class and a "function" in quotes.', start);
			}
			return;
		}
		this.finishInteraction(name.id, { callback: { name: callback } }, start);
	}

	/** `click Class href "url" …` and `click Class call function(args) …` */
	private parseClick(start: number): void {
		const name = this.parseOperand();
		this.skipSpaces();
		if (!name) {
			this.fail("click needs a class name.", start);
			return;
		}
		if (this.match(/href(?![\w-])[ \t]*/y)) {
			this.parseHref(name.id, start);
			return;
		}
		const call = this.match(/call[ \t]+([^(\n;]+)\(([^)\n]*)\)/y);
		if (!call) {
			this.fail(
				`click ${name.id} needs href "url" or call function().`,
				this.at,
			);
			return;
		}
		const callback: ClassCallback = { name: (call[1] ?? "").trim() };
		const args = (call[2] ?? "").trim();
		if (args) callback.args = args;
		this.finishInteraction(name.id, { callback }, start);
	}

	/** `"url" ["tooltip"] [_target]`, the rest of `link` and `click href`. */
	private parseHref(id: string, start: number): void {
		const href = this.parseString();
		if (!href) {
			if (!this.failed) this.fail('A link is written "in quotes".', this.at);
			return;
		}
		this.finishInteraction(id, { link: { href } }, start);
	}

	/** The optional tooltip, and for a link its target, that end a `link`,
	 * `callback`, or `click` statement. */
	private finishInteraction(
		id: string,
		interaction: Interaction,
		start: number,
	): void {
		this.skipSpaces();
		const tooltip = this.parseString();
		if (this.failed) return;
		if (tooltip) interaction.tooltip = tooltip;
		if (interaction.link) {
			this.skipSpaces();
			const target = this.match(/_(?:self|blank|parent|top)(?![\w-])/y);
			if (target) interaction.link.target = target[0] as ClassLink["target"];
		}
		if (this.expectEnd(null, "the statement")) {
			this.pendingInteractions.push({ id, interaction, at: start });
		}
	}

	/** Apply what names classes that may be declared further down. Mermaid
	 * ignores a statement for a class it does not know; here it is said. */
	private applyPending(): void {
		const find = (id: string, what: string, at: number) => {
			const node = this.classMap.get(id.split("~")[0] ?? id);
			if (!node) this.warnAt(`${what} names ${id}, which is not a class.`, at);
			return node;
		};
		for (const { id, styles, at } of this.pendingStyles) {
			find(id, "style", at)?.styles.push(...styles);
		}
		for (const { id, name, at } of this.pendingClasses) {
			const node = find(id, "cssClass", at);
			if (node) pushUnique(node.cssClasses, name);
		}
		for (const { id, interaction, at } of this.pendingInteractions) {
			const what = interaction.link ? "The link" : "The callback";
			const node = find(id, what, at);
			if (node) Object.assign(node, interaction);
		}
	}

	// ─── Scanning ────────────────────────────────────────────────────────────

	/** A class name at the position, with its generic if it has one. */
	private parseOperand(): Operand | undefined {
		const id = this.match(/`([^`\n]+)`/y)?.[1] ?? this.match(NAME)?.[0];
		if (!id) return undefined;
		const generic = this.match(/~([^~\n]*)~/y);
		return generic ? { id, typeParam: (generic[1] ?? "").trim() } : { id };
	}

	/** `"text"` at the position, which may span lines. Undefined when no
	 * string starts here. */
	private parseString(): string | undefined {
		if (this.src[this.at] !== '"') return undefined;
		const close = this.src.indexOf('"', this.at + 1);
		if (close === -1) {
			this.fail('" has no closing ".', this.at);
			return undefined;
		}
		const raw = this.src.slice(this.at + 1, close);
		this.at = close + 1;
		return decodeText(
			raw
				.split("\n")
				.map((line) => line.trim())
				.join("\n"),
		);
	}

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

	/** Skip whitespace, newlines, and statement-ending semicolons. */
	private skipBlank(): void {
		while (
			this.at < this.src.length &&
			/[\s;]/.test(this.src[this.at] as string)
		) {
			this.at += 1;
		}
	}

	private lineEnd(): number {
		const nl = this.src.indexOf("\n", this.at);
		return nl === -1 ? this.src.length : nl;
	}

	private restOfLine(): string {
		const end = this.lineEnd();
		const text = this.src.slice(this.at, end);
		this.at = end;
		return text;
	}

	private skipLine(): void {
		this.at = Math.max(this.at, this.lineEnd());
	}

	/** True, and past it, when only a `;` or a `%%` comment is left on the
	 * line. Inside a namespace the `}` that closes it ends a statement
	 * too. */
	private endStatement(within: ClassNamespace | null): boolean {
		const mark = this.at;
		this.skipSpaces();
		if (this.src[this.at] === ";") {
			this.at += 1;
			this.skipSpaces();
		}
		if (this.src.startsWith("%%", this.at)) this.at = this.lineEnd();
		const c = this.src[this.at];
		if (c === undefined || c === "\n" || (within && c === "}")) return true;
		this.at = mark;
		return false;
	}

	/** `endStatement`, with an error for whatever is there instead. */
	private expectEnd(within: ClassNamespace | null, after: string): boolean {
		if (this.endStatement(within)) return true;
		this.skipSpaces();
		this.fail(`Unexpected ${this.describeHere()} after ${after}.`, this.at);
		return false;
	}

	private describeHere(): string {
		const word = /^\S{1,20}/.exec(this.src.slice(this.at, this.lineEnd()));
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
		this.failed = true;
		this.errors.push({ message, ...this.position(offset), severity: "error" });
	}

	private warnAt(message: string, offset: number): void {
		this.errors.push({
			message,
			...this.position(offset),
			severity: "warning",
		});
	}
}

/** One member line: an `<<annotation>>` for the class, or an attribute or
 * method. */
function addMember(node: ClassNode, line: string): void {
	const text = line.trim();
	if (!text) return;
	if (text.startsWith("<<") && text.endsWith(">>") && text.length >= 4) {
		const annotation = text.slice(2, -2).trim();
		if (annotation) node.annotations.push(annotation);
		return;
	}
	node.members.push(parseMember(text));
}

function pushUnique(list: string[], name: string): void {
	if (!list.includes(name)) list.push(name);
}

/** Blank out `%%` comment lines and `%%{ … }%%` directives, keeping every
 * newline so positions still match the source. */
function blankComments(source: string): string {
	const blank = (text: string) => text.replace(/[^\n]/g, " ");
	return source
		.replace(/%%\{[\s\S]*?\}%%/g, blank)
		.replace(/^[ \t]*%%.*$/gm, blank);
}
