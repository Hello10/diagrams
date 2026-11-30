import type { HighlightKind } from "../../highlight.ts";
import { SourceParser } from "../../SourceParser.ts";
import { type ClassDefs, type Click, splitStyles } from "../../styling.ts";
import { decodeText, readQuoted } from "../../text.ts";
import {
	AFTER_NAME,
	ARROW,
	FROM_MARKERS,
	PLAIN_NAME,
	parseMember,
	TO_MARKERS,
} from "./classText.ts";
import type {
	ClassDiagramAST,
	ClassDirection,
	ClassInterface,
	ClassMarker,
	ClassNamespace,
	ClassNode,
	ClassNote,
	ClassRelationship,
} from "./classTypes.ts";

/**
 * Reads Mermaid class diagram source (the 12.x grammar).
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

export class ClassParser extends SourceParser<ClassDiagramAST> {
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
	private classDefs: ClassDefs = {};
	/** `style`, `cssClass`, `link`, `callback`, and `click` statements,
	 * applied once every class is known. */
	private pendingStyles: Array<{ id: string; styles: string[]; at: number }> =
		[];
	private pendingClasses: Array<{ id: string; name: string; at: number }> = [];
	private pendingClicks: Array<{ id: string; click: Click; at: number }> = [];
	private accTitle: string | undefined;
	private accDescr: string | undefined;

	protected read(): ClassDiagramAST {
		this.parseHeader();
		this.parseStatements(null);
		this.applyPending();
		this.errors.sort((a, b) => a.line - b.line || a.col - b.col);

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
		if (this.accTitle) ast.accTitle = this.accTitle;
		if (this.accDescr) ast.accDescr = this.accDescr;
		return ast;
	}

	// ─── Document ────────────────────────────────────────────────────────────

	/** `classDiagram` or `classDiagram-v2`, alone on the first line. */
	private parseHeader(): void {
		this.skipBlank();
		const head = this.keyword(/classDiagram(?:-v2)?(?![\w-])/y);
		if (!head) return;
		if (!this.endStatement(null)) {
			this.fail(
				`Unexpected ${this.describeHere()} after ${head[0]}: the diagram starts on the next line.`,
				this.at,
			);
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
		if (this.statement("namespace")) return this.parseNamespace(within, start);
		if (this.statement("class")) return this.parseClass(within);
		if (this.statement("note")) return this.parseNote(within);
		if (within) {
			this.fail(
				"Only class, note and namespace statements can go inside a namespace.",
				start,
			);
			return;
		}

		if (this.statement("direction")) {
			const from = this.at;
			const word = this.match(/[^\s;]+/y)?.[0] ?? "";
			const direction = DIRECTIONS[word];
			if (!direction) {
				this.fail(`Unknown direction "${word}": use TB, BT, LR or RL.`, from);
				return;
			}
			this.mark(from, this.at, "keyword");
			this.direction = direction;
			this.expectEnd(null, `direction ${word}`);
			return;
		}
		if (this.keyword(/(accTitle)[ \t]*:[ \t]*/y)) {
			this.accTitle = this.labelToEndOfLine();
			return;
		}
		if (this.keyword(/(accDescr)[ \t]*:[ \t]*/y)) {
			this.accDescr = this.labelToEndOfLine();
			return;
		}
		if (this.keyword(/(accDescr)[ \t]*\{/y)) {
			const close = this.src.indexOf("}", this.at);
			const end = close === -1 ? this.src.length : close;
			const lines: string[] = [];
			let from = this.at;
			for (const line of this.src.slice(this.at, end).split("\n")) {
				this.markTrimmed(from, "label", from + line.length);
				if (line.trim()) lines.push(line.trim());
				from += line.length + 1;
			}
			if (close === -1) {
				this.fail("accDescr { has no closing }.", start);
				this.at = this.src.length;
				return;
			}
			this.accDescr = lines.join("\n");
			this.at = close + 1;
			this.expectEnd(null, "}");
			return;
		}
		if (this.src.startsWith("<<", this.at)) {
			return this.parseAnnotationStatement();
		}
		if (this.statement("style")) return this.parseStyle(start);
		if (this.statement("classDef")) return this.parseClassDef(start);
		if (this.statement("cssClass")) return this.parseCssClass(start);
		if (this.statement("link")) return this.parseLink(start);
		if (this.statement("callback")) return this.parseCallback(start);
		if (this.statement("click")) return this.parseClick(start);
		this.parseNameStatement(start);
	}

	/** Move past a statement keyword and the space after it. Keywords are
	 * lower case and whole words, as in Mermaid; one followed by an arrow or
	 * a `:` is a class of that name (`note --> Pad`), and is left alone. */
	private statement(word: string): boolean {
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
		if ((m && m.index === this.at) || c === undefined || /[\r\n]/.test(c)) {
			this.at = start;
			return false;
		}
		this.mark(start, after, "keyword");
		return true;
	}

	/** The rest of the line as label text. */
	private labelToEndOfLine(): string {
		const from = this.at;
		const text = this.restOfLine().trim();
		this.markTrimmed(from, "label");
		return text;
	}

	// ─── Namespaces ──────────────────────────────────────────────────────────

	/** `namespace Name {`, `namespace A.B.C {`, `namespace Name["Label"] {`,
	 * each with its statements up to the closing `}`. */
	private parseNamespace(parent: ClassNamespace | null, start: number): void {
		const from = this.at;
		const name =
			this.match(/`([^`\n]+)`/y)?.[1] ?? this.match(NAME)?.[0] ?? undefined;
		if (!name) {
			this.fail("namespace needs a name.", this.at);
			return;
		}
		this.mark(from, this.at, "type");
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
		const from = this.at;
		if (this.match(/:::/y)) {
			const styleClass = this.word("type");
			if (!styleClass) {
				this.fail("::: needs a style class name.", this.at);
				return;
			}
			addStyleClass(node, styleClass);
		} else if (this.match(/<<[ \t]*/y)) {
			const annotation = this.match(WORD)?.[0];
			if (!annotation || !this.match(/[ \t]*>>/y)) {
				this.fail(
					"An annotation beside a class name is one word: <<interface>>.",
					this.at,
				);
				return;
			}
			this.mark(from, this.at, "keyword");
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
		const end = close === -1 ? this.src.length : close;
		const nested = this.src.indexOf("{", open + 1);
		let from = open + 1;
		for (const line of this.src.slice(open + 1, end).split("\n")) {
			if (nested === -1 || nested >= from + line.length) {
				this.addMember(node, from, from + line.length);
			}
			from += line.length + 1;
		}
		if (close === -1) {
			this.fail(`class ${node.id} { has no closing }.`, open);
			this.at = this.src.length;
			return false;
		}
		if (nested !== -1 && nested < close) {
			this.fail("{ cannot be used inside a class body.", nested);
			this.at = close + 1;
			return false;
		}
		this.at = close + 1;
		return true;
	}

	/** One member, between two offsets: an `<<annotation>>` for the class,
	 * or an attribute or method. */
	private addMember(node: ClassNode, from: number, to: number): void {
		const text = this.src.slice(from, to).trim();
		if (!text) return;
		if (text.startsWith("<<") && text.endsWith(">>") && text.length >= 4) {
			this.markTrimmed(from, "keyword", to);
			const annotation = text.slice(2, -2).trim();
			if (annotation) node.annotations.push(annotation);
			return;
		}
		this.markTrimmed(from, "property", to);
		node.members.push(parseMember(text));
	}

	/** `<<interface>> Shape` on a line of its own. */
	private parseAnnotationStatement(): void {
		const from = this.at;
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
		this.mark(from, this.at, "keyword");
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
		const label = this.string();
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
			node = { id: name.id, annotations: [], members: [] };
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
		if (this.keyword(/(for)[ \t]+/y)) {
			const target = this.parseOperand();
			if (!target) {
				this.fail("note for needs a class name.", this.at);
				return;
			}
			note.target = target.id;
			this.skipSpaces();
		}
		const text = this.string();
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
			const text = this.afterColon("A member written after a colon");
			if (text) this.addMember(this.classFor(first), text.from, text.to);
			else if (!this.failed) this.classFor(first);
			return;
		}

		const mark = this.at;
		const firstCardinality = this.string();
		if (this.failed) return;
		this.skipSpaces();
		const arrowAt = this.at;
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
				this.warn(
					`${first.id} on its own does nothing: write class ${first.id}.`,
					start,
				);
			}
			return;
		}
		this.markTrimmed(arrowAt, "operator");
		this.skipSpaces();
		const secondCardinality = this.string();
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
			const text = this.afterColon("A relationship's label");
			if (this.failed) return;
			if (text) {
				this.mark(text.from, text.to, "label");
				label = decodeText(this.src.slice(text.from, text.to)) || undefined;
			}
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

	/** Where the text after a `:` is, to the end of the statement, when
	 * there is any. Mermaid ends it at a second `:` or a `;` and then has
	 * nothing to read the rest as, so neither can be inside it. */
	private afterColon(what: string): { from: number; to: number } | undefined {
		this.at += 1;
		const start = this.at;
		const text = this.match(/[^:;\n]*/y)?.[0] ?? "";
		const end = this.at;
		if (this.src[this.at] === ":") {
			this.fail(`${what} cannot have a ":" in it.`, this.at);
			return undefined;
		}
		if (!this.endStatement(null)) {
			this.fail(`${what} cannot have a ";" in it.`, this.at);
			return undefined;
		}
		const from = start + (text.length - text.trimStart().length);
		const to = end - (text.length - text.trimEnd().length);
		return to > from ? { from, to } : undefined;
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
		const from = this.at;
		const names = (this.match(/[^\s;]+/y)?.[0] ?? "")
			.split(",")
			.filter(Boolean);
		this.mark(from, this.at, "type");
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
		const ids = this.string();
		this.skipSpaces();
		const name = this.word("type");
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

	/** The declarations to the end of the line. Undefined when there are
	 * none; undefined with an error when one is not `property:value`. */
	private parseStyles(): string[] | undefined {
		const from = this.at;
		const styles = splitStyles(this.restOfLine());
		this.markTrimmed(from, "data");
		const bad = styles.find((style) => !/^[\w-]+\s*:\s*\S/.test(style));
		if (bad !== undefined) {
			this.fail(`"${bad}" is not a property:value.`, from);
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
		const callback = name ? this.string() : undefined;
		if (!name || !callback) {
			if (!this.failed) {
				this.fail('callback needs a class and a "function" in quotes.', start);
			}
			return;
		}
		this.finishClick(name.id, { callback }, start);
	}

	/** `click Class href "url" …` and `click Class call function(args) …` */
	private parseClick(start: number): void {
		const name = this.parseOperand();
		this.skipSpaces();
		if (!name) {
			this.fail("click needs a class name.", start);
			return;
		}
		if (this.keyword(/(href)(?![\w-])[ \t]*/y)) {
			this.parseHref(name.id, start);
			return;
		}
		const call = this.keyword(/(call)[ \t]+/y);
		const from = this.at;
		const called = call && this.match(/([^(\n;]+)\(([^)\n]*)\)/y);
		if (!called) {
			this.fail(
				`click ${name.id} needs href "url" or call function().`,
				call ? from : this.at,
			);
			return;
		}
		this.mark(from, this.at, "data");
		const click: Click = { callback: (called[1] ?? "").trim() };
		const args = (called[2] ?? "").trim();
		if (args) click.callbackArgs = args;
		this.finishClick(name.id, click, start);
	}

	/** `"url" ["tooltip"] [_target]`, the rest of `link` and `click href`. */
	private parseHref(id: string, start: number): void {
		const href = this.string();
		if (!href) {
			if (!this.failed) this.fail('A link is written "in quotes".', this.at);
			return;
		}
		this.finishClick(id, { href }, start);
	}

	/** The optional tooltip, and for a link its target, that end a `link`,
	 * `callback`, or `click` statement. */
	private finishClick(id: string, click: Click, start: number): void {
		this.skipSpaces();
		const tooltip = this.string();
		if (this.failed) return;
		if (tooltip) click.tooltip = tooltip;
		if (click.href !== undefined) {
			this.skipSpaces();
			const target = this.keyword(/_(?:self|blank|parent|top)(?![\w-])/y);
			if (target) click.target = target[0] as Click["target"];
		}
		if (this.expectEnd(null, "the statement")) {
			this.pendingClicks.push({ id, click, at: start });
		}
	}

	/** Apply what names classes that may be declared further down. Mermaid
	 * ignores a statement for a class it does not know; here it is said. */
	private applyPending(): void {
		const find = (id: string, what: string, at: number) => {
			const node = this.classMap.get(id.split("~")[0] ?? id);
			if (!node) this.warn(`${what} names ${id}, which is not a class.`, at);
			return node;
		};
		for (const { id, styles, at } of this.pendingStyles) {
			const node = find(id, "style", at);
			if (node) node.styles = [...(node.styles ?? []), ...styles];
		}
		for (const { id, name, at } of this.pendingClasses) {
			const node = find(id, "cssClass", at);
			if (node) addStyleClass(node, name);
		}
		for (const { id, click, at } of this.pendingClicks) {
			const what = click.href === undefined ? "The callback" : "The link";
			const node = find(id, what, at);
			if (node) node.click = { ...node.click, ...click };
		}
	}

	// ─── Scanning ────────────────────────────────────────────────────────────

	/** A class name at the position, with its generic if it has one. */
	private parseOperand(): Operand | undefined {
		const from = this.at;
		const id = this.match(/`([^`\n]+)`/y)?.[1] ?? this.match(NAME)?.[0];
		if (!id) return undefined;
		const generic = this.match(/~([^~\n]*)~/y);
		this.mark(from, this.at, "type");
		return generic ? { id, typeParam: (generic[1] ?? "").trim() } : { id };
	}

	/** `"text"` at the position, which may span lines. Undefined when no
	 * string starts here, and, with an error, when one never closes. */
	private string(): string | undefined {
		if (this.src[this.at] !== '"') return undefined;
		const found = readQuoted(this.src, this.at);
		if (!found) {
			this.mark(this.at, this.lineEnd(), "string");
			this.fail('" has no closing ".', this.at);
			return undefined;
		}
		this.mark(this.at, found.end, "string");
		this.at = found.end;
		return found.text.text;
	}

	/** One word at the position, marked as `kind`. */
	private word(kind: HighlightKind): string | undefined {
		const from = this.at;
		const word = this.match(WORD)?.[0];
		if (word) this.mark(from, this.at, kind);
		return word;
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
		if (this.src.startsWith("%%", this.at)) {
			const from = this.at;
			this.skipLine();
			this.markTrimmed(from, "comment");
		}
		const c = this.src[this.at];
		if (c === undefined || /[\r\n]/.test(c) || (within && c === "}")) {
			return true;
		}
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

	protected override fail(message: string, offset: number): void {
		this.failed = true;
		super.fail(message, offset);
	}

	/** Record something Mermaid reads and makes nothing of: the diagram is
	 * still drawn. */
	private warn(message: string, offset: number): void {
		const failed = this.failed;
		this.fail(message, offset);
		this.failed = failed;
		const last = this.errors[this.errors.length - 1];
		if (last) last.severity = "warning";
	}
}

function addStyleClass(node: ClassNode, name: string): void {
	if (!node.classes) node.classes = [];
	if (!node.classes.includes(name)) node.classes.push(name);
}
