import { DiagramParser } from "../../DiagramParser.ts";
import type { ParseResult, Token } from "../../types.ts";
import { canonicalShape, LEGACY_SHAPE } from "./flowchartShapes.ts";
import type {
	FlowBracketShape,
	FlowchartAST,
	FlowClick,
	FlowDirection,
	FlowEdge,
	FlowEdgeKind,
	FlowLabelType,
	FlowMarker,
	FlowNode,
	FlowShape,
	FlowSubgraph,
} from "./flowchartTypes.ts";

/**
 * Parses Mermaid flowchart source (the 12.x grammar) straight from the text.
 *
 * The shared tokenizer cannot carry this grammar: link text, quoted and
 * markdown strings, `@{ … }` blocks, and style declarations all need their
 * own lexing. So the parser scans the source itself, statement by statement,
 * and anything it does not recognise is an error rather than a guess.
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
const BRACKETS: Array<{
	open: string;
	close: Array<[string, FlowBracketShape]>;
}> = [
	{ open: "(((", close: [[")))", "double-circle"]] },
	{ open: "((", close: [["))", "circle"]] },
	{ open: "([", close: [["])", "stadium"]] },
	{ open: "(-", close: [["-)", "ellipse"]] },
	{ open: "[[", close: [["]]", "subroutine"]] },
	{ open: "[(", close: [[")]", "cylinder"]] },
	{
		open: "[/",
		close: [
			["/]", "parallelogram"],
			["\\]", "trapezoid"],
		],
	},
	{
		open: "[\\",
		close: [
			["\\]", "parallelogram-alt"],
			["/]", "trapezoid-alt"],
		],
	},
	{ open: "{{", close: [["}}", "hexagon"]] },
	{ open: "[", close: [["]", "rect"]] },
	{ open: "(", close: [[")", "round"]] },
	{ open: "{", close: [["}", "diamond"]] },
	{ open: ">", close: [["]", "asymmetric"]] },
];

/** Characters that end a node id wherever they appear. */
const ID_STOP = new Set([
	" ",
	"\t",
	"\n",
	"\r",
	"[",
	"]",
	"(",
	")",
	"{",
	"}",
	"|",
	'"',
	"<",
	">",
	";",
	"@",
	"~",
	"^",
	"&",
]);

const NAMED_ENTITIES: Record<string, string> = {
	quot: '"',
	amp: "&",
	lt: "<",
	gt: ">",
	apos: "'",
	nbsp: " ",
	copy: "©",
	reg: "®",
	trade: "™",
	hearts: "♥",
	larr: "←",
	rarr: "→",
	uarr: "↑",
	darr: "↓",
	harr: "↔",
	hellip: "…",
	mdash: "—",
	ndash: "–",
	laquo: "«",
	raquo: "»",
	deg: "°",
	plusmn: "±",
	times: "×",
	divide: "÷",
	euro: "€",
	pound: "£",
	yen: "¥",
	cent: "¢",
	sect: "§",
	para: "¶",
	bull: "•",
	middot: "·",
	check: "✓",
	cross: "✗",
	infin: "∞",
	ne: "≠",
	le: "≤",
	ge: "≥",
};

type Text = { text: string; type?: FlowLabelType };

type Link = {
	kind: FlowEdgeKind;
	startMarker: FlowMarker;
	endMarker: FlowMarker;
	length: number;
	id?: string;
	label?: Text;
};

type Meta = Record<string, string | number | boolean>;

export class FlowchartParser extends DiagramParser<FlowchartAST> {
	private src = "";
	private at = 0;
	private direction: FlowDirection = "TB";
	private nodes: FlowNode[] = [];
	private nodeMap = new Map<string, FlowNode>();
	private edges: FlowEdge[] = [];
	private subgraphs: FlowSubgraph[] = [];
	private subgraphMap = new Map<string, FlowSubgraph>();
	/** The subgraph each node or nested subgraph belongs to. */
	private ownerOf = new Map<string, string>();
	private classDefs: Record<string, string[]> = {};
	/** `class` and `style` statements, applied once every id is known. */
	private pendingClasses: Array<{ id: string; name: string; at: number }> = [];
	private pendingStyles: Array<{ id: string; styles: string[] }> = [];
	private pendingLinkStyles: Array<{
		targets: number[] | "default";
		styles: string[];
		interpolate?: string;
		at: number;
	}> = [];
	private pendingClicks: Array<{ id: string; click: FlowClick; at: number }> =
		[];
	private defaultLinkStyle: string[] | undefined;
	private defaultInterpolate: string | undefined;
	private autoSubgraphs = 0;
	private forks = 0;
	private title: string | undefined;
	private accTitle: string | undefined;
	private accDescr: string | undefined;

	constructor(tokens: Token[] = []) {
		super(tokens);
	}

	setSource(lines: string[]): this {
		this.src = blankComments(lines.join("\n"));
		return this;
	}

	parse(): ParseResult<FlowchartAST> {
		this.readFrontMatter();
		this.parseHeader();
		this.parseDocument(null, null);
		this.applyPending();

		const ast: FlowchartAST = {
			type: "flowchart",
			title: this.title,
			accTitle: this.accTitle,
			accDescr: this.accDescr,
			direction: this.direction,
			nodes: this.nodes,
			edges: this.edges,
			subgraphs: this.subgraphs,
		};
		if (Object.keys(this.classDefs).length > 0) ast.classDefs = this.classDefs;
		if (this.defaultLinkStyle) ast.defaultLinkStyle = this.defaultLinkStyle;
		if (this.defaultInterpolate) {
			ast.defaultInterpolate = this.defaultInterpolate;
		}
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
		if (title?.[1]) this.title = unquote(title[1].trim());
		this.at = m[0].length;
	}

	private parseHeader(): void {
		this.skipBlank();
		const head = this.match(/(flowchart-elk|flowchart|graph)(?![\w-])/y);
		if (!head) return;
		const dir = this.match(/[ \t]+(TB|TD|BT|LR|RL|[<>^v])(?=[ \t]*(;|\n|$))/y);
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
			if (this.match(/end(?=[ \t]*(;|\n|$))/y)) {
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
		if (this.match(/subgraph(?=[ \t;]|\n|$)/y)) {
			this.parseSubgraph(children);
			return;
		}
		const dir = this.match(
			/direction[ \t]+(TB|TD|BT|LR|RL)(?=[ \t]*(;|\n|$))/y,
		);
		if (dir?.[1]) {
			const value = DIRECTIONS[dir[1]] ?? "TB";
			if (within) within.direction = value;
			else this.direction = value;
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
				return;
			}
			this.accDescr = this.src
				.slice(this.at, close)
				.split("\n")
				.map((line) => line.trim())
				.filter(Boolean)
				.join("\n");
			this.at = close + 1;
			return;
		}
		if (this.match(/title[ \t]+(?![xo<]?(--|==|-\.|~~~))/y)) {
			this.title = this.restOfLine().trim();
			return;
		}
		if (this.match(/style[ \t]+/y)) {
			this.parseStyle(start);
			return;
		}
		if (this.match(/classDef[ \t]+/y)) {
			this.parseClassDef(start);
			return;
		}
		if (this.match(/class[ \t]+/y)) {
			this.parseClass(start);
			return;
		}
		if (this.match(/linkStyle[ \t]+/y)) {
			this.parseLinkStyle(start);
			return;
		}
		if (this.match(/click[ \t]+/y)) {
			this.parseClick(start);
			return;
		}
		this.parseVertexStatement(children);
	}

	// ─── Subgraphs ───────────────────────────────────────────────────────────

	private parseSubgraph(parentChildren: string[] | null): void {
		const start = this.at;
		this.skipSpaces();
		let id: string | undefined;
		let title: Text | undefined;

		const quoted = this.parseQuoted();
		if (quoted) {
			title = quoted;
			id = quoted.text;
		} else {
			// `id [title]`, `id[title]`, or bare words that are the title.
			const line = this.peekLine();
			const bracket = /^([^\s[\];]+)[ \t]*\[/.exec(line);
			if (bracket?.[1]) {
				id = bracket[1];
				this.at += bracket[0].length;
				title = this.parseText(["]"]);
				if (!title) {
					this.fail("subgraph title has no closing ].", start);
					return;
				}
				this.at += 1;
			} else {
				const words = this.restOfStatement().trim();
				if (words) {
					id = words;
					title = { text: decodeText(words) };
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
		if (title && title.text !== id) {
			subgraph.label = title.text;
			if (title.type) subgraph.labelType = title.type;
		} else if (title?.type) {
			subgraph.label = title.text;
			subgraph.labelType = title.type;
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

		let text: Text | undefined;
		let shape: FlowShape | undefined;
		const bracket = this.parseBracket();
		if (bracket === null) return null;
		if (bracket) {
			text = bracket.text;
			shape = bracket.shape;
		}

		const classes: string[] = [];
		let meta: Meta | undefined;
		while (true) {
			if (this.match(/:::/y)) {
				const name = this.scanId();
				if (!name) {
					this.fail("::: needs a class name.", this.at);
					return null;
				}
				classes.push(name);
				continue;
			}
			const metaStart = this.match(/[ \t]*@\{/y);
			if (metaStart) {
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
				for (const name of classes) pushUnique(edge, "classes", name);
				return "";
			}
		}

		const subgraph = this.subgraphMap.get(id);
		if (subgraph) {
			// The subgraph as a whole: an edge endpoint, or its properties.
			if (meta?.view === "collapsed") subgraph.collapsed = true;
			if (meta?.view === "expanded") delete subgraph.collapsed;
			for (const name of classes) pushUnique(subgraph, "classes", name);
			return id;
		}

		const node = this.addNode(id, children);
		if (text) {
			node.label = text.text;
			if (text.type) node.labelType = text.type;
			else delete node.labelType;
		}
		if (shape) node.shape = shape;
		for (const name of classes) pushUnique(node, "classes", name);
		if (meta) this.applyNodeMeta(node, meta, start);
		return id;
	}

	private addNode(id: string, children: string[] | null): FlowNode {
		let node = this.nodeMap.get(id);
		if (!node) {
			node = { id, label: undefined, shape: "rect" };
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
			kind: link.kind,
			label: link.label?.text || undefined,
		};
		if (link.label?.type && edge.label) edge.labelType = link.label.type;
		const defaultEnd =
			link.kind === "line" || link.kind === "invisible" ? "none" : "arrow";
		if (link.endMarker !== defaultEnd) edge.endMarker = link.endMarker;
		if (link.startMarker !== "none") edge.startMarker = link.startMarker;
		if (link.length > 1) edge.length = link.length;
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
	private parseBracket():
		| { text: Text; shape: FlowBracketShape }
		| undefined
		| null {
		const start = this.at;
		// `[|field:value|text]`: a rectangle with a property Mermaid ignores.
		const props = this.match(/\[\|[^|\n]*\|/y);
		if (props) {
			const text = this.parseText(["]"]);
			if (!text) {
				this.fail("Node text has no closing ].", start);
				return null;
			}
			this.at += 1;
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
		const quoted = this.parseQuoted();
		if (quoted) {
			this.skipSpaces();
			if (closers.some((c) => this.src.startsWith(c, this.at))) return quoted;
			// Quotes inside raw text: fall back to reading it raw.
			this.at = mark;
		} else {
			this.at = mark;
		}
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

	/** `"string"` or `` "`markdown`" `` at the position, which may span
	 * lines. Undefined when neither starts here. */
	private parseQuoted(): Text | undefined {
		if (this.src.startsWith('"`', this.at)) {
			const close = this.src.indexOf('`"', this.at + 2);
			if (close === -1) return undefined;
			const raw = this.src.slice(this.at + 2, close);
			this.at = close + 2;
			return {
				text: raw
					.split("\n")
					.map((line) => line.trim())
					.join("\n")
					.trim(),
				type: "markdown",
			};
		}
		if (this.src[this.at] === '"') {
			const close = this.src.indexOf('"', this.at + 1);
			if (close === -1) return undefined;
			const raw = this.src.slice(this.at + 1, close);
			this.at = close + 1;
			return {
				text: decodeText(
					raw
						.split("\n")
						.map((line) => line.trim())
						.join("\n"),
				),
			};
		}
		return undefined;
	}

	/** A link at the position: `-->`, `-- text -->`, `e1@==>`, `<-.->`,
	 * `~~~`, and the rest, with any `|text|` after it. Undefined when no
	 * link starts here. */
	private parseLink(): Link | undefined {
		const mark = this.at;
		let id: string | undefined;
		const idMatch = this.match(/([^\s"[\](){}|@]+)@(?![{"\s])/y);
		if (idMatch) id = idMatch[1];

		const link = this.parseLinkBody();
		if (!link) {
			this.at = mark;
			return undefined;
		}
		if (id) link.id = id;
		if (!link.label && this.src[this.at] === "|") {
			const start = this.at;
			this.at += 1;
			const text = this.parseText(["|"]);
			if (!text) {
				this.fail("Link text has no closing |.", start);
				return link;
			}
			this.at += 1;
			link.label = text;
		}
		return link;
	}

	private parseLinkBody(): Link | undefined {
		// Whole links, in Mermaid's order of preference.
		const normal = this.match(/([xo<]?)--+([-xo>])/y);
		if (normal) return linkOf("normal", normal[1], normal[0]);
		const normalStart = this.match(/([xo<]?)--/y);
		if (normalStart) {
			return this.parseLinkText("normal", normalStart[1], /[ \t]*(--+[-xo>])/y);
		}
		const thick = this.match(/([xo<]?)==+([=xo>])/y);
		if (thick) return linkOf("thick", thick[1], thick[0]);
		const thickStart = this.match(/([xo<]?)==/y);
		if (thickStart) {
			return this.parseLinkText("thick", thickStart[1], /[ \t]*(==+[=xo>])/y);
		}
		const dotted = this.match(/([xo<]?)-?\.+-([xo>]?)/y);
		if (dotted) return linkOf("dotted", dotted[1], dotted[0]);
		const dottedStart = this.match(/([xo<]?)-\./y);
		if (dottedStart) {
			return this.parseLinkText(
				"dotted",
				dottedStart[1],
				/[ \t]*(-?\.+-[xo>]?)/y,
			);
		}
		const invisible = this.match(/~~~+/y);
		if (invisible) {
			return {
				kind: "invisible",
				startMarker: "none",
				endMarker: "none",
				length: Math.max(1, invisible[0].length - 2),
			};
		}
		return undefined;
	}

	/** The rest of a link written with its text in the middle:
	 * `-- text -->`, `== text ==>`, `-. text .->`. */
	private parseLinkText(
		stroke: "normal" | "thick" | "dotted",
		startChar: string | undefined,
		close: RegExp,
	): Link | undefined {
		const start = this.at;
		this.skipSpaces();
		let label = this.parseQuoted();
		let closed: RegExpExecArray | null = null;
		if (label) {
			closed = this.match(close);
		} else {
			this.at = start;
			const eol = this.lineEnd();
			for (let i = this.at; i <= eol; i++) {
				close.lastIndex = i;
				const m = close.exec(this.src);
				if (m && m.index === i) {
					label = { text: decodeText(this.src.slice(start, i).trim()) };
					this.at = i + m[0].length;
					closed = m;
					break;
				}
			}
		}
		if (!label || !closed) {
			this.fail("Link text has no closing link.", start);
			return {
				kind: "arrow",
				startMarker: "none",
				endMarker: "arrow",
				length: 1,
			};
		}
		const link = linkOf(stroke, startChar, closed[1] ?? closed[0]);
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

		const meta: Meta = {};
		for (const entry of splitOutsideQuotes(body, /[,\n]/)) {
			const colon = entry.indexOf(":");
			if (colon === -1) {
				if (entry.trim()) {
					this.fail(`@{ … } entry "${entry.trim()}" has no value.`, start);
					return undefined;
				}
				continue;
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

	private applyNodeMeta(node: FlowNode, meta: Meta, at: number): void {
		if (typeof meta.shape === "string") {
			const name = meta.shape;
			const shape =
				name === name.toLowerCase() ? canonicalShape(name) : undefined;
			if (!shape) {
				this.fail(`No such shape: ${name}.`, at);
				return;
			}
			node.shape =
				(LEGACY_SHAPE[shape] as FlowShape | undefined) ?? (shape as FlowShape);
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
			if (typeof meta.h === "number") node.icon.h = meta.h;
		}
		if (typeof meta.img === "string") {
			node.image = { src: meta.img };
			if (meta.pos === "t" || meta.pos === "b") node.image.pos = meta.pos;
			if (typeof meta.w === "number") node.image.w = meta.w;
			if (typeof meta.h === "number") node.image.h = meta.h;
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
		const ids = this.scanList();
		const styles = splitStyles(this.restOfStatement());
		if (ids.length === 0 || styles.length === 0) {
			this.fail("style needs an id and at least one property:value.", start);
			return;
		}
		for (const id of ids) this.pendingStyles.push({ id, styles });
	}

	/** `classDef name[,name] property:value,…` */
	private parseClassDef(start: number): void {
		const names = this.scanList();
		const styles = splitStyles(this.restOfStatement());
		if (names.length === 0 || styles.length === 0) {
			this.fail(
				"classDef needs a name and at least one property:value.",
				start,
			);
			return;
		}
		for (const name of names) this.classDefs[name] = styles;
	}

	/** `class id[,id] name` */
	private parseClass(start: number): void {
		const ids = this.scanList();
		const name = this.restOfStatement().trim();
		if (ids.length === 0 || !name || /\s/.test(name)) {
			this.fail("class needs ids and one class name.", start);
			return;
		}
		for (const id of ids) this.pendingClasses.push({ id, name, at: start });
	}

	/** `linkStyle default|n[,n] [interpolate curve] [property:value,…]` */
	private parseLinkStyle(start: number): void {
		const which = this.scanList();
		let rest = this.restOfStatement().trim();
		let interpolate: string | undefined;
		const curve = /^interpolate[ \t]+(\S+)[ \t]*/.exec(rest);
		if (curve?.[1]) {
			interpolate = curve[1];
			rest = rest.slice(curve[0].length);
		}
		const styles = splitStyles(rest);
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
		const id = this.match(/[^\s;]+/y)?.[0];
		if (!id) {
			this.fail("click needs a node id.", start);
			return;
		}
		const click: FlowClick = {};
		this.skipSpaces();

		const strings = (): boolean => {
			// A tooltip, then a target, either optional.
			this.skipSpaces();
			const tooltip = this.parseQuoted();
			if (tooltip) click.tooltip = tooltip.text;
			this.skipSpaces();
			const target = this.match(/_(self|blank|parent|top)(?=[ \t]*(;|\n|$))/y);
			if (target) click.target = target[0] as FlowClick["target"];
			return true;
		};

		const call = this.match(/call[ \t]+([^(\s;]+)[ \t]*\(([^)\n]*)\)/y);
		if (call) {
			click.callback = call[1];
			if (call[2]?.trim()) click.callbackArgs = call[2].trim();
			strings();
		} else if (this.match(/href[ \t]+/y) || this.src[this.at] === '"') {
			const href = this.parseQuoted();
			if (!href) {
				this.fail('click needs a "link" in quotes.', start);
				return;
			}
			click.href = href.text;
			strings();
		} else {
			const callback = this.match(/[^\s";]+/y)?.[0];
			if (!callback || LINK_TARGETS.has(callback)) {
				this.fail("click needs a link or a callback.", start);
				return;
			}
			click.callback = callback;
			strings();
		}
		if (!this.atStatementEnd()) {
			this.fail(`Unexpected ${this.describeHere()} after click.`, this.at);
			return;
		}
		this.pendingClicks.push({ id, click, at: start });
	}

	/** Apply what names things by id or number, now that all of them exist. */
	private applyPending(): void {
		for (const { id, styles } of this.pendingStyles) {
			const target =
				this.subgraphMap.get(id) ??
				this.edges.find((e) => e.id === id) ??
				this.addNode(id, null);
			target.styles = [...(target.styles ?? []), ...styles];
		}
		for (const { id, name } of this.pendingClasses) {
			const target =
				this.nodeMap.get(id) ??
				this.subgraphMap.get(id) ??
				this.edges.find((e) => e.id === id);
			// Mermaid ignores a class for an id it does not know.
			if (target) pushUnique(target, "classes", name);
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
				if (styles.length > 0)
					edge.styles = [...(edge.styles ?? []), ...styles];
				if (interpolate) edge.curve = interpolate;
			}
		}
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

	private peekLine(): string {
		return this.src.slice(this.at, this.lineEnd());
	}

	private restOfLine(): string {
		const end = this.lineEnd();
		const text = this.src.slice(this.at, end);
		this.at = end;
		return text;
	}

	/** Up to the end of the line or the next `;`. */
	private restOfStatement(): string {
		const end = this.lineEnd();
		let stop = end;
		for (let i = this.at; i < end; i++) {
			if (this.src[i] === ";") {
				stop = i;
				break;
			}
		}
		const text = this.src.slice(this.at, stop);
		this.at = stop;
		return text;
	}

	/** Comma-separated names up to the next space. */
	private scanList(): string[] {
		const m = this.match(/[^\s;]+/y);
		this.skipSpaces();
		return m ? m[0].split(",").filter(Boolean) : [];
	}

	private skipLine(): void {
		this.at = this.lineEnd();
	}

	private atStatementEnd(): boolean {
		this.skipSpaces();
		const c = this.src[this.at];
		return c === undefined || c === "\n" || c === "\r" || c === ";";
	}

	private describeHere(): string {
		const word = /^\S{1,20}/.exec(this.peekLine());
		return word ? `"${word[0]}"` : "end of line";
	}

	private fail(message: string, offset: number): void {
		const before = this.src.slice(0, Math.max(0, offset));
		const line = before.split("\n").length;
		const col = offset - before.lastIndexOf("\n");
		this.errors.push({ message, line, col, severity: "error" });
	}
}

const PAIR: Record<string, string> = { "]": "[", ")": "(", "}": "{" };

/** Blank out `%%` comment lines and `%%{ … }%%` directives, keeping every
 * newline so positions still match the source. */
function blankComments(source: string): string {
	const blank = (text: string) => text.replace(/[^\n]/g, " ");
	return source
		.replace(/%%\{[\s\S]*?\}%%/g, blank)
		.replace(/^[ \t]*%%.*$/gm, blank);
}

function linkOf(
	stroke: "normal" | "thick" | "dotted",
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
	const endMarker = marker(last);
	const startMarker = marker(startChar);
	let length: number;
	if (stroke === "dotted") {
		length = (body.match(/\./g) ?? []).length;
	} else {
		const unit = stroke === "thick" ? "=" : "-";
		let count = body.split(unit).length - 1;
		if (last === unit) count -= 1;
		length = count - 1;
	}
	const kind: FlowEdgeKind =
		stroke === "thick"
			? "thick"
			: stroke === "dotted"
				? "dotted"
				: endMarker === "none" && startMarker === "none"
					? "line"
					: "arrow";
	return { kind, startMarker, endMarker, length: Math.max(1, length) };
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

/** `fill:#f9f,stroke-dasharray: 5 5` as its declarations. A comma inside a
 * value is written `\,`. */
function splitStyles(text: string): string[] {
	return text
		.trim()
		.replace(/;$/, "")
		.split(/(?<!\\),/)
		.map((part) => part.replace(/\\,/g, ",").trim())
		.filter(Boolean);
}

function pushUnique(
	target: { classes?: string[] },
	_key: "classes",
	name: string,
): void {
	if (!target.classes) target.classes = [];
	if (!target.classes.includes(name)) target.classes.push(name);
}

function unquote(text: string): string {
	return /^(".*"|'.*')$/.test(text) ? text.slice(1, -1) : text;
}

/** Label text as it displays: `<br>` and `\n` become line breaks, and
 * entity codes (`#quot;`, `#9829;`) become their characters. */
export function decodeText(raw: string): string {
	return raw
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/\\n/g, "\n")
		.replace(/#(\w+);/g, (whole, code: string) => {
			if (/^\d+$/.test(code)) return String.fromCodePoint(Number(code));
			return NAMED_ENTITIES[code] ?? whole;
		});
}

// ─── Shape and arrow literals ───────────────────────────────────────────────

/** The shape and text of a bracket literal such as `([Start])`. */
export function decodeShape(literal: string): {
	shape: FlowBracketShape;
	label: string;
} {
	for (const { open, close } of BRACKETS) {
		if (!literal.startsWith(open)) continue;
		for (const [closer, shape] of close) {
			if (
				literal.endsWith(closer) &&
				literal.length >= open.length + closer.length
			) {
				return {
					shape,
					label: literal.slice(open.length, literal.length - closer.length),
				};
			}
		}
	}
	return { shape: "rect", label: literal };
}

/** The kind and `|label|` of an arrow literal such as `-->|yes|`. */
export function decodeArrow(value: string): {
	kind: FlowEdgeKind;
	label?: string;
} {
	const bar = value.indexOf("|");
	const arrow = bar === -1 ? value : value.slice(0, bar);
	const label =
		bar === -1 ? undefined : value.slice(bar + 1, value.lastIndexOf("|"));
	const kind: FlowEdgeKind = arrow.includes("~")
		? "invisible"
		: arrow.includes(".")
			? "dotted"
			: arrow.includes("=")
				? "thick"
				: /^[xo<]?-+$/.test(arrow)
					? "line"
					: "arrow";
	return label === undefined ? { kind } : { kind, label };
}
