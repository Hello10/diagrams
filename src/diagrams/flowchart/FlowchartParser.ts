import { SourceParser } from "../../SourceParser.ts";
import { addClass, type Click, type Styled } from "../../styling.ts";
import { decodeText, type Text } from "../../text.ts";
import { canonicalShape } from "./flowchartShapes.ts";
import type {
	FlowchartAST,
	FlowDirection,
	FlowEdge,
	FlowMarker,
	FlowNode,
	FlowPlace,
	FlowShape,
	FlowStroke,
	FlowSubgraph,
} from "./flowchartTypes.ts";

/**
 * Reads Mermaid flowchart source (the 12.x grammar).
 */

const DIRECTIONS: Record<string, FlowDirection> = {
	TB: "TB",
	TD: "TB",
	BT: "BT",
	LR: "LR",
	RL: "RL",
	">": "LR",
	"<": "RL",
	"^": "BT",
	v: "TB",
};

const LINK_TARGETS = new Set(["_self", "_blank", "_parent", "_top"]);

/** Bracket openers, longest first, with what closes each and the shape. */
export const BRACKETS: ReadonlyArray<{
	open: string;
	close: ReadonlyArray<readonly [string, FlowShape]>;
}> = [
	{ open: "(((", close: [[")))", "dbl-circ"]] },
	{ open: "((", close: [["))", "circle"]] },
	{ open: "([", close: [["])", "stadium"]] },
	{ open: "(-", close: [["-)", "ellipse"]] },
	{ open: "[[", close: [["]]", "fr-rect"]] },
	{ open: "[(", close: [[")]", "cyl"]] },
	{
		open: "[/",
		close: [
			["/]", "lean-r"],
			["\\]", "trap-b"],
		],
	},
	{
		open: "[\\",
		close: [
			["\\]", "lean-l"],
			["/]", "trap-t"],
		],
	},
	{ open: "{{", close: [["}}", "hex"]] },
	{ open: "[", close: [["]", "rect"]] },
	{ open: "(", close: [[")", "rounded"]] },
	{ open: "{", close: [["}", "diam"]] },
	{ open: ">", close: [["]", "odd"]] },
];

/** Characters that end a node id wherever they appear. */
const ID_STOP = new Set(' \t\n\r[](){}|"<>;@~^&');

const PAIR: Record<string, string> = { "]": "[", ")": "(", "}": "{" };

type Link = {
	stroke: FlowStroke;
	start: FlowMarker;
	end: FlowMarker;
	length: number;
	id?: string;
	label?: Text;
};

type Meta = Record<string, string | number | boolean>;

export class FlowchartParser extends SourceParser<FlowchartAST> {
	/** Where each placed node and subgraph was given its `at`. */
	private readonly placedAt = new Map<string, number>();
	private direction: FlowDirection = "TB";
	private nodes: FlowNode[] = [];
	private nodeMap = new Map<string, FlowNode>();
	private edges: FlowEdge[] = [];
	private subgraphs: FlowSubgraph[] = [];
	private subgraphMap = new Map<string, FlowSubgraph>();
	/** The subgraph each node or nested subgraph belongs to. */
	private ownerOf = new Map<string, string>();
	private classDefs: Record<string, string[]> = {};
	/** `class`, `style`, `linkStyle`, and `click` statements, applied once
	 * every id is known. */
	private pendingClasses: Array<{ id: string; name: string }> = [];
	private pendingStyles: Array<{ id: string; styles: string[] }> = [];
	private pendingLinkStyles: Array<{
		targets: number[] | "default";
		styles: string[];
		interpolate?: string;
		at: number;
	}> = [];
	private pendingClicks: Array<{ id: string; click: Click; at: number }> = [];
	private defaultLinkStyle: string[] | undefined;
	private defaultInterpolate: string | undefined;
	private autoSubgraphs = 0;
	private forks = 0;

	protected read(): FlowchartAST {
		this.parseHeader();
		this.parseDocument(null, null);
		this.applyPending();
		this.checkPlaces();
		const ast: FlowchartAST = {
			type: "flowchart",
			accTitle: this.accTitle,
			accDescr: this.accDescr,
			direction: this.direction,
			nodes: this.nodes,
			edges: this.edges,
			subgraphs: this.subgraphs,
			classDefs: this.classDefs,
		};
		if (this.defaultLinkStyle) ast.defaultLinkStyle = this.defaultLinkStyle;
		if (this.defaultInterpolate) {
			ast.defaultInterpolate = this.defaultInterpolate;
		}
		return ast;
	}

	// ─── Document ────────────────────────────────────────────────────────────

	private parseHeader(): void {
		this.skipBlank();
		if (!this.keyword(/(flowchart-elk|flowchart|graph)(?![\w-])/y)) return;
		const dir = this.keyword(
			/[ \t]+(TB|TD|BT|LR|RL|[<>^v])(?=[ \t]*(?:;|\n|$))/y,
		);
		if (dir?.[1]) this.direction = DIRECTIONS[dir[1]] ?? "TB";
	}

	/** Statements up to the end of the source, or to the `end` that closes
	 * `within`. */
	private parseDocument(
		children: string[] | null,
		within: FlowSubgraph | null,
	): void {
		while (true) {
			this.skipBlank();
			if (this.at >= this.src.length) {
				if (within) {
					this.fail(`subgraph ${within.id} has no end.`, this.src.length);
				}
				return;
			}
			if (this.keyword(/end(?=[ \t]*(?:;|\n|$))/y)) {
				if (within) return;
				this.fail("end without a subgraph.", this.at - 3);
				continue;
			}
			const before = this.errors.length;
			this.parseStatement(children, within);
			if (this.errors.length > before) this.skipLine();
		}
	}

	private parseStatement(
		children: string[] | null,
		within: FlowSubgraph | null,
	): void {
		const start = this.at;
		if (this.keyword(/subgraph(?=[ \t;]|\n|$)/y)) {
			this.parseSubgraph(children);
			return;
		}
		const dir = this.match(
			/direction[ \t]+(TB|TD|BT|LR|RL)(?=[ \t]*(?:;|\n|$))/y,
		);
		if (dir?.[1]) {
			this.mark(start, this.at, "keyword");
			const value = DIRECTIONS[dir[1]] ?? "TB";
			if (within) within.direction = value;
			else this.direction = value;
			return;
		}
		if (this.readAccessibility()) return;
		if (this.keyword(/(style)[ \t]+/y)) return this.parseStyle(start);
		if (this.keyword(/(classDef)[ \t]+/y)) {
			return this.readClassDef(this.classDefs, start);
		}
		if (this.keyword(/(class)[ \t]+/y)) return this.parseClass(start);
		if (this.keyword(/(linkStyle)[ \t]+/y)) return this.parseLinkStyle(start);
		if (this.keyword(/(click)[ \t]+/y)) return this.parseClick(start);
		this.parseVertexStatement(children);
	}

	// ─── Subgraphs ───────────────────────────────────────────────────────────

	private parseSubgraph(parentChildren: string[] | null): void {
		const start = this.at;
		this.skipSpaces();
		let id: string | undefined;
		let title: Text | undefined;

		const titleStart = this.at;
		const quoted = this.quoted();
		if (quoted) {
			title = quoted;
			id = quoted.text;
		} else {
			// `id [title]`, `id[title]`, or bare words that are the title.
			const bracket = /^([^\s[\];]+)[ \t]*\[/.exec(this.peekLine());
			if (bracket?.[1]) {
				id = bracket[1];
				this.mark(this.at, this.at + id.length, "type");
				this.at += bracket[0].length;
				const open = this.at - 1;
				title = this.parseText(["]"]);
				if (!title) {
					this.fail("subgraph title has no closing ].", start);
					return;
				}
				this.at += 1;
				this.mark(open, this.at, "label");
			} else {
				const words = this.restOfStatement().trim();
				if (words) {
					id = words;
					title = { text: decodeText(words) };
					this.markTrimmed(titleStart, /\s/.test(words) ? "label" : "type");
				}
			}
		}
		// A title with spaces cannot be an id; Mermaid numbers those.
		if (id === undefined || (title && id === title.text && /\s/.test(id))) {
			id = `subGraph${this.autoSubgraphs++}`;
		}
		if (!this.atStatementEnd()) {
			this.fail(`Unexpected ${this.describeHere()} after subgraph.`, this.at);
			return;
		}

		// A node an earlier edge created under this id gives way to the
		// subgraph, which is what that edge points at.
		const shadowed = this.nodeMap.get(id);
		if (shadowed) {
			this.nodeMap.delete(id);
			this.nodes.splice(this.nodes.indexOf(shadowed), 1);
		}

		let subgraph = this.subgraphMap.get(id);
		if (!subgraph) {
			subgraph = { id, children: [] };
			this.subgraphs.push(subgraph);
			this.subgraphMap.set(id, subgraph);
		}
		if (title && (title.text !== id || title.type)) {
			subgraph.label = title.text;
			if (title.type) subgraph.labelType = title.type;
		}
		this.claim(id, parentChildren);
		this.parseDocument(subgraph.children, subgraph);
	}

	/** Put `id` in `children` unless another subgraph already holds it: a
	 * node belongs to the first subgraph that mentions it. */
	private claim(id: string, children: string[] | null): void {
		if (!children || this.ownerOf.has(id)) return;
		const owner = this.subgraphs.find((s) => s.children === children);
		if (!owner || owner.id === id) return;
		this.ownerOf.set(id, owner.id);
		children.push(id);
	}

	// ─── Nodes and links ─────────────────────────────────────────────────────

	private parseVertexStatement(children: string[] | null): void {
		const start = this.at;
		let prev = this.parseNodeGroup(children);
		if (prev === null) {
			this.fail(`Unexpected ${this.describeHere()}.`, start);
			return;
		}
		while (true) {
			const mark = this.at;
			this.skipSpaces();
			const link = this.parseLink();
			if (!link) {
				this.at = mark;
				break;
			}
			this.skipSpaces();
			const linkEnd = this.at;
			const next = this.parseNodeGroup(children);
			if (next === null || next.length === 0) {
				this.fail("A link needs a node after it.", linkEnd);
				return;
			}
			if (prev.length === 0) {
				this.fail("A link needs a node before it.", mark);
				return;
			}
			// `A & B --> C & D` links every node on the left to every node
			// on the right. An edge id names the last of them.
			for (const from of prev) {
				const fork = next.length > 1 ? this.forks++ : undefined;
				for (const to of next) {
					const last = from === prev[prev.length - 1] && to === next.at(-1);
					this.addEdge(from, to, link, last, fork);
				}
			}
			prev = next;
		}
		if (!this.atStatementEnd()) {
			this.fail(`Unexpected ${this.describeHere()}.`, this.at);
		}
	}

	/** One node, or several joined by `&`: their ids. Empty for a statement
	 * that only sets an edge's or subgraph's properties (`e1@{ … }`). Null
	 * when there is no node here. */
	private parseNodeGroup(children: string[] | null): string[] | null {
		const ids: string[] = [];
		let any = false;
		while (true) {
			const id = this.parseVertex(children);
			if (id === null) break;
			any = true;
			if (id !== "") ids.push(id);
			const mark = this.at;
			this.skipSpaces();
			if (this.src[this.at] !== "&") {
				this.at = mark;
				break;
			}
			this.mark(this.at, this.at + 1, "operator");
			this.at += 1;
			this.skipSpaces();
		}
		return any ? ids : null;
	}

	/** `id`, `id[text]`, `id:::class`, `id@{ … }`, in Mermaid's orders.
	 * Returns the id, "" for an `@{ … }` that set an edge's properties, or
	 * null when no id starts here. */
	private parseVertex(children: string[] | null): string | null {
		const start = this.at;
		const id = this.scanId();
		if (!id) return null;
		this.mark(start, this.at, "type");

		const bracket = this.parseBracket();
		if (bracket === null) return null;

		const classes: string[] = [];
		let meta: Meta | undefined;
		while (true) {
			const sep = this.at;
			if (this.match(/:::/y)) {
				this.mark(sep, this.at, "operator");
				const nameStart = this.at;
				const name = this.scanId();
				if (!name) {
					this.fail("::: needs a class name.", this.at);
					return null;
				}
				this.mark(nameStart, this.at, "type");
				classes.push(name);
				continue;
			}
			if (this.match(/[ \t]*@\{/y)) {
				meta = this.parseMeta(this.at - 2);
				if (!meta) return null;
				continue;
			}
			break;
		}

		// `e1@{ … }` on a known edge id sets that edge's properties.
		if (meta && !bracket) {
			const edge = this.edges.find((e) => e.id === id);
			if (edge) {
				this.applyEdgeMeta(edge, meta, start);
				for (const name of classes) addClass(edge, name);
				return "";
			}
		}

		const subgraph = this.subgraphMap.get(id);
		if (subgraph) {
			// The subgraph as a whole: an edge endpoint, or its properties.
			if (meta?.view === "collapsed") subgraph.collapsed = true;
			if (meta?.view === "expanded") delete subgraph.collapsed;
			if (meta && !this.applyPlace(subgraph, meta, start)) return null;
			for (const name of classes) addClass(subgraph, name);
			return id;
		}

		// The last text and shape given for a node are the ones used.
		const node = this.addNode(id, children);
		if (bracket) {
			node.label = bracket.text.text;
			if (bracket.text.type) node.labelType = bracket.text.type;
			else delete node.labelType;
			node.shape = bracket.shape;
		}
		for (const name of classes) addClass(node, name);
		if (meta) this.applyNodeMeta(node, meta, start);
		return id;
	}

	private addNode(id: string, children: string[] | null): FlowNode {
		let node = this.nodeMap.get(id);
		if (!node) {
			node = { id, shape: "rect" };
			this.nodes.push(node);
			this.nodeMap.set(id, node);
		}
		this.claim(id, children);
		return node;
	}

	private addEdge(
		from: string,
		to: string,
		link: Link,
		named: boolean,
		fork?: number,
	): void {
		const edge: FlowEdge = {
			from,
			to,
			stroke: link.stroke,
			start: link.start,
			end: link.end,
			length: link.length,
		};
		if (link.label?.text) {
			edge.label = link.label.text;
			if (link.label.type) edge.labelType = link.label.type;
		}
		if (named && link.id) edge.id = link.id;
		if (fork !== undefined) edge.fork = fork;
		this.edges.push(edge);
	}

	/** A node id: everything up to whitespace, a bracket, or the start of a
	 * link. */
	private scanId(): string {
		const src = this.src;
		let i = this.at;
		while (i < src.length) {
			const c = src[i] as string;
			if (ID_STOP.has(c)) break;
			if (c === ":" && src.startsWith(":::", i)) break;
			if (c === "-") {
				const next = src[i + 1];
				if (next === "-" || next === "." || next === ">") break;
			}
			if (c === "=" && src[i + 1] === "=") break;
			i += 1;
		}
		const id = src.slice(this.at, i);
		this.at = i;
		return id;
	}

	/** A shape literal after an id. Undefined when there is none; null (with
	 * an error recorded) when one opens and never closes. */
	private parseBracket(): { text: Text; shape: FlowShape } | undefined | null {
		const start = this.at;
		// `[|field:value|text]`: a rectangle with a property Mermaid ignores.
		if (this.match(/\[\|[^|\n]*\|/y)) {
			const text = this.parseText(["]"]);
			if (!text) {
				this.fail("Node text has no closing ].", start);
				return null;
			}
			this.at += 1;
			this.mark(start, this.at, "label");
			return { text, shape: "rect" };
		}
		// `(-` and `[/` also begin plain text (`A(-5)`, `A[/usr/bin]`), so
		// an opener whose closer never comes gives way to the next that fits.
		const candidates = BRACKETS.filter((b) =>
			this.src.startsWith(b.open, this.at),
		);
		if (candidates.length === 0) return undefined;
		for (const bracket of candidates) {
			this.at = start + bracket.open.length;
			const text = this.parseText(bracket.close.map(([close]) => close));
			const closer = text
				? bracket.close.find(([close]) => this.src.startsWith(close, this.at))
				: undefined;
			if (text && closer) {
				this.at += closer[0].length;
				this.mark(start, this.at, "label");
				return { text, shape: closer[1] };
			}
		}
		this.at = start;
		const closers = (candidates[0]?.close ?? []).map(([close]) => close);
		this.fail(`Node text has no closing ${closers.join(" or ")}.`, start);
		return null;
	}

	/** Text up to one of `closers`: a quoted string, a markdown string, or
	 * raw text on one line. Leaves the position at the closer. Undefined
	 * when no closer follows. */
	private parseText(closers: string[]): Text | undefined {
		const mark = this.at;
		this.skipSpaces();
		const quoted = this.quoted();
		if (quoted) {
			this.skipSpaces();
			if (closers.some((c) => this.src.startsWith(c, this.at))) return quoted;
		}
		// Not one quoted string: read it raw.
		this.at = mark;
		const eol = this.lineEnd();
		const single = closers.length === 1 && closers[0]?.length === 1;
		const opener = single ? PAIR[closers[0] as string] : undefined;
		let depth = 0;
		for (let i = this.at; i < eol; i++) {
			const c = this.src[i] as string;
			if (opener && c === opener) depth += 1;
			if (closers.some((close) => this.src.startsWith(close, i))) {
				if (depth > 0 && opener) {
					depth -= 1;
					continue;
				}
				const raw = this.src.slice(this.at, i);
				this.at = i;
				return { text: decodeText(raw.trim()) };
			}
		}
		return undefined;
	}

	/** A link at the position: `-->`, `-- text -->`, `e1@==>`, `<-.->`,
	 * `~~~`, and the rest, with any `|text|` after it. Undefined when no
	 * link starts here. */
	private parseLink(): Link | undefined {
		const start = this.at;
		const idMatch = this.match(/([^\s"[\](){}|@]+)@(?![{"\s])/y);
		const bodyStart = this.at;
		const link = this.parseLinkBody();
		if (!link) {
			this.at = start;
			return undefined;
		}
		if (idMatch) {
			link.id = idMatch[1];
			this.mark(start, bodyStart - 1, "type");
		}
		if (!link.label && this.src[this.at] === "|") {
			const bar = this.at;
			this.at += 1;
			const text = this.parseText(["|"]);
			if (!text) {
				this.fail("Link text has no closing |.", bar);
				return link;
			}
			this.at += 1;
			this.mark(bar, this.at, "label");
			link.label = text;
		}
		return link;
	}

	private parseLinkBody(): Link | undefined {
		const start = this.at;
		const whole = (stroke: FlowStroke, m: RegExpExecArray): Link => {
			this.mark(start, this.at, "operator");
			return linkOf(stroke, m[1], m[0]);
		};
		// Whole links, in Mermaid's order of preference.
		const normal = this.match(/([xo<]?)--+[-xo>]/y);
		if (normal) return whole("normal", normal);
		const normalStart = this.match(/([xo<]?)--/y);
		if (normalStart) {
			return this.parseLinkText(
				"normal",
				start,
				normalStart[1],
				/[ \t]*(--+[-xo>])/y,
			);
		}
		const thick = this.match(/([xo<]?)==+[=xo>]/y);
		if (thick) return whole("thick", thick);
		const thickStart = this.match(/([xo<]?)==/y);
		if (thickStart) {
			return this.parseLinkText(
				"thick",
				start,
				thickStart[1],
				/[ \t]*(==+[=xo>])/y,
			);
		}
		const dotted = this.match(/([xo<]?)-?\.+-[xo>]?/y);
		if (dotted) return whole("dotted", dotted);
		const dottedStart = this.match(/([xo<]?)-\./y);
		if (dottedStart) {
			return this.parseLinkText(
				"dotted",
				start,
				dottedStart[1],
				/[ \t]*(-?\.+-[xo>]?)/y,
			);
		}
		const invisible = this.match(/~~~+/y);
		if (invisible) {
			this.mark(start, this.at, "operator");
			return {
				stroke: "invisible",
				start: "none",
				end: "none",
				length: Math.max(1, invisible[0].length - 2),
			};
		}
		return undefined;
	}

	/** The rest of a link written with its text in the middle:
	 * `-- text -->`, `== text ==>`, `-. text .->`. `opened` is where the
	 * link began; the position is just past its opening half. */
	private parseLinkText(
		stroke: FlowStroke,
		opened: number,
		startChar: string | undefined,
		close: RegExp,
	): Link | undefined {
		const textStart = this.at;
		this.mark(opened, textStart, "operator");
		this.skipSpaces();
		let label = this.quoted();
		let textEnd = this.at;
		let closed: RegExpExecArray | null = null;
		if (label) {
			closed = this.match(close);
		} else {
			this.at = textStart;
			const eol = this.lineEnd();
			for (let i = this.at; i <= eol; i++) {
				close.lastIndex = i;
				const m = close.exec(this.src);
				if (m && m.index === i) {
					label = { text: decodeText(this.src.slice(textStart, i).trim()) };
					textEnd = i;
					this.at = i + m[0].length;
					closed = m;
					break;
				}
			}
		}
		if (!label || !closed) {
			this.fail("Link text has no closing link.", textStart);
			return undefined;
		}
		this.markTrimmed(textStart, "label", textEnd);
		const closing = closed[1] ?? closed[0];
		this.mark(this.at - closing.length, this.at, "operator");
		const link = linkOf(stroke, startChar, closing);
		link.label = label;
		return link;
	}

	// ─── `@{ … }` ────────────────────────────────────────────────────────────

	/** The properties in an `@{ … }` block whose `@` is at `start`. The
	 * position is just past the `{`. */
	private parseMeta(start: number): Meta | undefined {
		let i = this.at;
		let inString = false;
		while (i < this.src.length) {
			const c = this.src[i];
			if (c === '"') inString = !inString;
			if (c === "}" && !inString) break;
			i += 1;
		}
		if (i >= this.src.length) {
			this.fail("@{ has no closing }.", start);
			return undefined;
		}
		const body = this.src.slice(this.at, i);
		this.at = i + 1;
		this.mark(start, this.at, "data");

		const meta: Meta = {};
		for (const entry of splitOutsideQuotes(body, /[,\n]/)) {
			const colon = entry.indexOf(":");
			// `at: column,row` is one entry with a comma in it.
			if (
				colon === -1 &&
				typeof meta.at === "number" &&
				/^\s*\d+(?:\.\d+)?\s*$/.test(entry)
			) {
				meta.at = `${meta.at},${entry.trim()}`;
				continue;
			}
			if (colon === -1) {
				this.fail(`@{ … } entry "${entry.trim()}" has no value.`, start);
				return undefined;
			}
			const key = entry.slice(0, colon).trim();
			const raw = entry.slice(colon + 1).trim();
			if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
				meta[key] = raw
					.slice(1, -1)
					.split("\n")
					.map((line) => line.trim())
					.join("\n");
			} else if (raw === "true" || raw === "false") {
				meta[key] = raw === "true";
			} else if (raw !== "" && !Number.isNaN(Number(raw))) {
				meta[key] = Number(raw);
			} else {
				meta[key] = raw;
			}
		}
		return meta;
	}

	/** `at: column,row`, with `width` and `height` in cells: where a node
	 * or a subgraph is put. `w` and `h` are Mermaid's names for the two.
	 * False, with the error recorded, when they are not that. */
	private applyPlace(
		target: FlowNode | FlowSubgraph,
		meta: Meta,
		at: number,
	): boolean {
		if (meta.at === undefined) return true;
		const found = /^(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)$/.exec(
			String(meta.at).trim(),
		);
		if (!found) {
			this.fail(
				`at is a column and a row, each a number from 0 up: at: 1,2. Found "${meta.at}".`,
				at,
			);
			return false;
		}
		const place: FlowPlace = { col: Number(found[1]), row: Number(found[2]) };
		for (const [name, short] of [
			["width", "w"],
			["height", "h"],
		] as const) {
			const size = meta[name] ?? meta[short];
			if (size === undefined) continue;
			if (typeof size !== "number" || size <= 0) {
				this.fail(
					`${name} is how many cells "${target.id}" covers, a number above 0. Found "${size}".`,
					at,
				);
				return false;
			}
			if (size !== 1) place[name] = size;
		}
		target.place = place;
		this.placedAt.set(target.id, at);
		return true;
	}

	/** In a flowchart or a subgraph where one thing is placed, every thing
	 * is: nothing lays out the rest around it. */
	private checkPlaces(): void {
		const scopes: Array<{ name: string; ids: string[] }> = [
			{
				name: "the flowchart",
				ids: [...this.nodes, ...this.subgraphs]
					.map((each) => each.id)
					.filter(
						(id) => !this.subgraphs.some((sg) => sg.children.includes(id)),
					),
			},
			...this.subgraphs.map((sg) => ({
				name: `subgraph ${sg.id}`,
				ids: sg.children,
			})),
		];
		for (const scope of scopes) {
			const placed = scope.ids.filter((id) => this.placedAt.has(id));
			const loose = scope.ids.filter((id) => !this.placedAt.has(id));
			if (placed.length === 0 || loose.length === 0) continue;
			this.fail(
				`"${placed[0]}" is placed with at, so everything in ${scope.name} is: ${loose.map((id) => `"${id}"`).join(", ")} ${loose.length === 1 ? "has" : "have"} no at.`,
				this.placedAt.get(placed[0] as string) ?? 0,
			);
		}
	}

	private applyNodeMeta(node: FlowNode, meta: Meta, at: number): void {
		if (!this.applyPlace(node, meta, at)) return;
		const width = meta.width ?? meta.w;
		const height = meta.height ?? meta.h;
		if (typeof meta.shape === "string") {
			const name = meta.shape;
			// Mermaid takes shape names in lower case only.
			const shape =
				name === name.toLowerCase() ? canonicalShape(name) : undefined;
			if (!shape) {
				this.fail(`No such shape: ${name}.`, at);
				return;
			}
			node.shape = shape;
		}
		if (meta.label !== undefined) {
			const label = String(meta.label);
			if (label.startsWith("`") && label.endsWith("`") && label.length >= 2) {
				node.label = label.slice(1, -1).trim();
				node.labelType = "markdown";
			} else {
				node.label = decodeText(label);
				delete node.labelType;
			}
		}
		if (typeof meta.icon === "string") {
			node.icon = { name: meta.icon };
			if (
				meta.form === "square" ||
				meta.form === "circle" ||
				meta.form === "rounded"
			) {
				node.icon.form = meta.form;
			}
			if (meta.pos === "t" || meta.pos === "b") node.icon.pos = meta.pos;
			if (!node.place && typeof height === "number") node.icon.h = height;
		}
		if (typeof meta.img === "string") {
			node.image = { src: meta.img };
			if (meta.pos === "t" || meta.pos === "b") node.image.pos = meta.pos;
			if (!node.place && typeof width === "number") node.image.w = width;
			if (!node.place && typeof height === "number") node.image.h = height;
			if (meta.constraint === "on" || meta.constraint === "off") {
				node.image.constraint = meta.constraint;
			}
		}
	}

	private applyEdgeMeta(edge: FlowEdge, meta: Meta, at: number): void {
		if (meta.animation === "fast" || meta.animation === "slow") {
			edge.animation = meta.animation;
		} else if (meta.animation !== undefined) {
			this.fail(`No such animation: ${meta.animation}.`, at);
		} else if (meta.animate === true) {
			edge.animation = edge.animation ?? "slow";
		} else if (meta.animate === false) {
			delete edge.animation;
		}
		if (typeof meta.curve === "string") edge.curve = meta.curve;
		if (
			typeof meta.step === "number" &&
			Number.isInteger(meta.step) &&
			meta.step > 0
		) {
			edge.step = meta.step;
		}
	}

	// ─── Styling and interaction ─────────────────────────────────────────────

	/** `style id[,id] property:value,…` */
	private parseStyle(start: number): void {
		const ids = this.scanList("type");
		const styles = this.readDeclarations();
		if (!styles) return;
		if (ids.length === 0 || styles.length === 0) {
			this.fail("style needs an id and at least one property:value.", start);
			return;
		}
		for (const id of ids) this.pendingStyles.push({ id, styles });
	}

	/** `class id[,id] name` */
	private parseClass(start: number): void {
		const ids = this.scanList("type");
		const from = this.at;
		const name = this.restOfStatement().trim();
		this.markTrimmed(from, "type");
		if (ids.length === 0 || !name || /\s/.test(name)) {
			this.fail("class needs ids and one class name.", start);
			return;
		}
		for (const id of ids) this.pendingClasses.push({ id, name });
	}

	/** `linkStyle default|n[,n] [interpolate curve] [property:value,…]` */
	private parseLinkStyle(start: number): void {
		const which = this.scanList("data");
		let interpolate: string | undefined;
		const curve = this.keyword(/(interpolate)[ \t]+(\S+)[ \t]*/y);
		if (curve?.[2]) interpolate = curve[2];
		const styles = this.readDeclarations();
		if (!styles) return;
		const isDefault = which.length === 1 && which[0] === "default";
		const targets = which.map(Number);
		if (
			which.length === 0 ||
			(!isDefault && targets.some((n) => !Number.isInteger(n) || n < 0)) ||
			(styles.length === 0 && !interpolate)
		) {
			this.fail(
				"linkStyle needs default or link numbers, then properties.",
				start,
			);
			return;
		}
		this.pendingLinkStyles.push({
			targets: isDefault ? "default" : targets,
			styles,
			interpolate,
			at: start,
		});
	}

	/** `click id …`: a link, a callback, a tooltip, a target. */
	private parseClick(start: number): void {
		const idStart = this.at;
		const id = this.match(/[^\s;]+/y)?.[0];
		if (!id) {
			this.fail("click needs a node id.", start);
			return;
		}
		this.mark(idStart, this.at, "type");
		const click: Click = {};
		this.skipSpaces();

		const string = (): string | undefined => {
			const from = this.at;
			const text = this.quoted();
			if (text) this.mark(from, this.at, "string");
			return text?.text;
		};
		/** A tooltip, then a target, either optional. */
		const trailing = () => {
			this.skipSpaces();
			const tooltip = string();
			if (tooltip !== undefined) click.tooltip = tooltip;
			this.skipSpaces();
			const target = this.keyword(
				/_(?:self|blank|parent|top)(?=[ \t]*(?:;|\n|$))/y,
			);
			if (target) click.target = target[0] as Click["target"];
		};

		const call = this.keyword(/(call)[ \t]+([^(\s;]+)[ \t]*\(([^)\n]*)\)/y);
		if (call) {
			click.callback = call[2];
			if (call[3]?.trim()) click.callbackArgs = call[3].trim();
		} else if (this.keyword(/(href)[ \t]+/y) || this.src[this.at] === '"') {
			const href = string();
			if (href === undefined) {
				this.fail('click needs a "link" in quotes.', start);
				return;
			}
			click.href = href;
		} else {
			const callback = this.match(/[^\s";]+/y)?.[0];
			if (!callback || LINK_TARGETS.has(callback)) {
				this.fail("click needs a link or a callback.", start);
				return;
			}
			click.callback = callback;
		}
		trailing();
		if (!this.atStatementEnd()) {
			this.fail(`Unexpected ${this.describeHere()} after click.`, this.at);
			return;
		}
		this.pendingClicks.push({ id, click, at: start });
	}

	/** Apply what names things by id or number, now that all of them exist. */
	private applyPending(): void {
		for (const { id, styles } of this.pendingStyles) {
			const target: Styled =
				this.subgraphMap.get(id) ??
				this.edges.find((e) => e.id === id) ??
				this.addNode(id, null);
			target.styles = [...(target.styles ?? []), ...styles];
		}
		for (const { id, name } of this.pendingClasses) {
			const target: Styled | undefined =
				this.nodeMap.get(id) ??
				this.subgraphMap.get(id) ??
				this.edges.find((e) => e.id === id);
			// Mermaid ignores a class for an id it does not know.
			if (target) addClass(target, name);
		}
		for (const { id, click, at } of this.pendingClicks) {
			const node = this.nodeMap.get(id);
			if (!node) {
				this.fail(`click names ${id}, which is not a node.`, at);
				continue;
			}
			node.click = { ...node.click, ...click };
		}
		for (const { targets, styles, interpolate, at } of this.pendingLinkStyles) {
			if (targets === "default") {
				if (styles.length > 0) {
					this.defaultLinkStyle = [...(this.defaultLinkStyle ?? []), ...styles];
				}
				if (interpolate) this.defaultInterpolate = interpolate;
				continue;
			}
			for (const index of targets) {
				const edge = this.edges[index];
				if (!edge) {
					this.fail(
						`linkStyle names link ${index}, but the last link is ${this.edges.length - 1}.`,
						at,
					);
					continue;
				}
				if (styles.length > 0) {
					edge.styles = [...(edge.styles ?? []), ...styles];
				}
				if (interpolate) edge.curve = interpolate;
			}
		}
	}

	/** Comma-separated names up to the next space. */
	private scanList(kind: "type" | "data"): string[] {
		const from = this.at;
		const m = this.match(/[^\s;]+/y);
		if (m) this.mark(from, this.at, kind);
		this.skipSpaces();
		return m ? m[0].split(",").filter(Boolean) : [];
	}
}

/** What a link literal says: its markers and how many ranks it asks for.
 * `body` is the link, or the closing half of one with text in the middle. */
function linkOf(
	stroke: FlowStroke,
	startChar: string | undefined,
	body: string,
): Link {
	const marker = (c: string | undefined): FlowMarker =>
		c === ">" || c === "<"
			? "arrow"
			: c === "x"
				? "cross"
				: c === "o"
					? "circle"
					: "none";
	const last = body[body.length - 1];
	let length: number;
	if (stroke === "dotted") {
		length = (body.match(/\./g) ?? []).length;
	} else {
		const unit = stroke === "thick" ? "=" : "-";
		let count = body.split(unit).length - 1;
		if (last === unit) count -= 1;
		length = count - 1;
	}
	return {
		stroke,
		start: marker(startChar),
		end: marker(last),
		length: Math.max(1, length),
	};
}

/** Split on a separator, leaving quoted stretches whole. */
function splitOutsideQuotes(text: string, separator: RegExp): string[] {
	const parts: string[] = [];
	let current = "";
	let inString = false;
	for (const c of text) {
		if (c === '"') inString = !inString;
		if (!inString && separator.test(c)) {
			parts.push(current);
			current = "";
		} else {
			current += c;
		}
	}
	parts.push(current);
	return parts.filter((p) => p.trim() !== "");
}
