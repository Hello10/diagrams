import { DiagramRenderer } from "../../DiagramRenderer.ts";
import {
	type RoutedEdge,
	type RouteEdge,
	type RoutePlacement,
	routeEdges,
	translatePath,
} from "../../edgeRouter.ts";
import {
	assignColumnPositions,
	assignRanks,
	barycenterLoneRanks,
	buildSegmentEdges,
	classifyBackEdges,
	insertVirtualNodes,
	reorderRanksByMedian,
} from "../../layout.ts";
import {
	type Frame,
	frameOf,
	isHorizontal,
	mapPath,
	pathVertices,
} from "../../orientation.ts";
import {
	buildContainmentMap,
	partitionEdgesByScope,
	ROOT_SCOPE,
	type ScopePhantom,
} from "../../scope.ts";
import {
	COLOR_COMPOUND_HEADER_FILL,
	COLOR_EDGE,
	COLOR_EDGE_THICK,
	COLOR_LABEL,
	FONT_SIZE_LABEL,
	PADDING_OUTER,
	STROKE_EMPHASIZED,
} from "../../style.ts";
import {
	arrowMarker,
	edgeLabel,
	estimateTextWidth,
	renderCompoundFrame,
	renderTitle,
	svgEsc,
} from "../../svg.ts";
import {
	type MermaidShape,
	renderShape,
	shapeHidesLabel,
	shapeLabelCenter,
	shapeSize,
} from "./flowchartShapes.ts";
import { edgeLook, isStyled, shapeLook } from "./flowchartStyle.ts";
import {
	LABEL_LINE_HEIGHT,
	labelLines,
	linesHeight,
	linesWidth,
	plainLabel,
	renderLines,
	type TextLine,
} from "./flowchartText.ts";
import type {
	FlowBracketShape,
	FlowchartAST,
	FlowDirection,
	FlowEdge,
	FlowEdgeKind,
	FlowMarker,
	FlowNode,
	FlowShape,
	FlowSubgraph,
} from "./flowchartTypes.ts";

// ─── Layout constants (diagram-specific) ────────────────────────────────────

const NODE_HORIZONTAL_PAD = 18;
const NODE_HEIGHT = 40;
/** Diamonds (decision nodes) render closer to square so the rotated-rect
 * shape reads as a diamond rather than a flat rhombus. Height tracks width
 * but never drops below the floor or exceeds the cap. */
const DIAMOND_HEIGHT_MIN = 64;
const DIAMOND_HEIGHT_MAX = 120;
const DIAMOND_HEIGHT_RATIO = 0.55;
/** Cylinders (databases) get extra height so the top/bottom ellipses read
 * clearly. */
const CYLINDER_HEIGHT = 64;
/** Half-height of the top/bottom ellipses on cylinder shapes. Larger values
 * make the cylinder read more as a "database" shape rather than a rounded
 * rectangle. */
const CYLINDER_ELLIPSE_RY = 10;

/** Side of an image node with no size of its own, and of an icon node. */
const IMAGE_SIZE = 60;
const ICON_SIZE = 48;
/** Gap between an icon or image and its label. */
const MEDIA_LABEL_GAP = 4;
/** Dash pattern of an animated edge, and the seconds one pattern takes to
 * pass at each speed. */
const ANIMATION_DASH = "9,5";
const ANIMATION_SECONDS = { fast: 0.5, slow: 1.5 };
/** Seconds each step of a step-by-step flow lasts. */
const STEP_SECONDS = 1;

const RANK_GAP_Y = 56;
/** Room a sideways rank gap leaves around the longest label lying in it. */
const RANK_LABEL_PAD = 28;
const NODE_GAP_X = 32;

/** Header strip height inside a compound subgraph (the title bar). */
const COMPOUND_HEADER = 26;
/** Padding between the header and the inner layout. */
const COMPOUND_TOP_INNER_PAD = 12;
/** The same padding in a compound that a cross-scope edge enters from
 * above, so the edge's last stretch and arrowhead show below the header. */
const COMPOUND_TOP_CROSSED_PAD = 36;
/** Padding between the inner layout's bottom and the compound's bottom edge. */
const COMPOUND_BOTTOM_PAD = 14;
/** Left/right padding between the inner layout and the compound's side edges. */
const COMPOUND_SIDE_PAD = 28;

const EDGE_LABEL_OFFSET = 6;
/** A cross-scope edge whose target sits above its source climbs a channel
 * to the right of the whole diagram: this far from the diagram's edge… */
const CROSS_BACK_OFFSET = 24;
/** …and this far from the next such channel. */
const CROSS_BACK_STEP = 14;
/** How far inside a box's corners a straight cross-scope drop stays. */
const CROSS_STRAIGHT_INSET = 10;
/** A cross-scope pair, one edge each way between the same two nodes, runs
 * as two parallel lines this far either side of their shared x. */
const CROSS_TWIN_OFFSET = 10;
/** A climbing cross-scope edge that ends on a compound rises this far above
 * the compound, then drops into the middle of its top. */
const CROSS_TOP_RISE = 20;
/** A climbing cross-scope edge that leaves by its source's bottom drops
 * this far below the outermost box holding the source before it turns. */
const CROSS_BOTTOM_DROP = 20;
/** How close a climbing edge's run beneath its source may pass to a box. */
const CROSS_UNDER_CLEARANCE = 8;
/** A cross-scope label's baseline sits this far above the box it enters. */
const CROSS_LABEL_GAP = 12;

// ─── Layout types ────────────────────────────────────────────────────────────

interface LayoutNode {
	id: string;
	kind: "node" | "virtual" | "compound";
	width: number;
	height: number;
	/** Set when `kind === "node"`. */
	node?: FlowNode;
	/** Set when `kind === "compound"`. Inner layout of the subgraph's children;
	 * its `width`/`height` determine this compound's overall size. */
	innerLayout?: LayoutResult;
	/** Compound label (the subgraph's display name). */
	label?: string;
}

interface Placement {
	node: LayoutNode;
	x: number;
	y: number;
	cx: number;
	cy: number;
}

interface InternalEdge {
	from: string;
	to: string;
	label?: string;
	kind: FlowEdgeKind;
	isBack: boolean;
	chain?: string[];
	/** Ranks the edge asks to span. */
	minLength?: number;
	/** Reference back to the originating AST edge. */
	original: FlowEdge;
	/** Phantom edges represent cross-scope connections at their LCA scope so
	 * the parent's rank/ordering pass treats compound containers as proper
	 * upstream/downstream of their cross-scope partners. Phantoms are never
	 * rendered — the real cross-scope path is drawn by `renderCrossScopeEdge`. */
	phantom?: boolean;
}

interface LayoutResult {
	placements: Map<string, Placement>;
	edges: InternalEdge[];
	/** In-scope edges routed, paired with the AST edge they draw. */
	routed: { edge: FlowEdge; route: RoutedEdge }[];
	width: number;
	height: number;
}

/** A compound's header strip in flow space: [top, bottom, left, right]. */
type HeaderBand = [number, number, number, number];

/** How one edge is drawn. */
interface EdgePen {
	/** An invisible link: it shapes the layout and draws nothing. */
	hidden: boolean;
	stroke: string;
	strokeWidth: number;
	/** Dash and other line attributes, each with a leading space. */
	dashAttr: string;
	markerStart: string;
	markerEnd: string;
	/** Recolour a rendered label when a style gives the edge a colour. */
	label: (text: string) => string;
}

const BRACKET_LITERALS: Record<FlowBracketShape, [string, string]> = {
	rect: ["[", "]"],
	round: ["(", ")"],
	stadium: ["([", "])"],
	subroutine: ["[[", "]]"],
	cylinder: ["[(", ")]"],
	circle: ["((", "))"],
	"double-circle": ["(((", ")))"],
	diamond: ["{", "}"],
	hexagon: ["{{", "}}"],
	parallelogram: ["[/", "/]"],
	"parallelogram-alt": ["[\\", "\\]"],
	trapezoid: ["[/", "\\]"],
	"trapezoid-alt": ["[\\", "/]"],
	asymmetric: [">", "]"],
	ellipse: ["(-", "-)"],
};

function isBracketShape(shape: FlowShape): shape is FlowBracketShape {
	return shape in BRACKET_LITERALS;
}

/** Where an edge's label goes when the diagram flows sideways: above the
 * longest level stretch of the edge if it fits there, otherwise beside its
 * longest upright stretch. */
function labelAlong(
	d: string,
	text: string,
): { x: number; y: number; text: string; anchor: "start" | "middle" } {
	const points = pathVertices(d);
	const width = estimateTextWidth(text, FONT_SIZE_LABEL);
	let level: { x: number; y: number; length: number } | undefined;
	let upright: { x: number; y: number; length: number } | undefined;
	for (let i = 1; i < points.length; i++) {
		const a = points[i - 1] as { x: number; y: number };
		const b = points[i] as { x: number; y: number };
		const dx = Math.abs(b.x - a.x);
		const dy = Math.abs(b.y - a.y);
		if (dy < 0.5 && dx > (level?.length ?? 0)) {
			level = { x: (a.x + b.x) / 2, y: a.y, length: dx };
		}
		if (dx < 0.5 && dy > (upright?.length ?? 0)) {
			upright = { x: a.x, y: (a.y + b.y) / 2, length: dy };
		}
	}
	if (level && (level.length >= width + 8 || !upright)) {
		return { x: level.x, y: level.y - 5, text, anchor: "middle" };
	}
	if (upright) {
		return {
			x: upright.x + EDGE_LABEL_OFFSET,
			y: upright.y + 4,
			text,
			anchor: "start",
		};
	}
	const first = points[0] ?? { x: 0, y: 0 };
	const last = points[points.length - 1] ?? first;
	return {
		x: (first.x + last.x) / 2,
		y: (first.y + last.y) / 2 - 5,
		text,
		anchor: "middle",
	};
}

/** One element of a cross-scope edge, drawn in a frame's flow space, as it
 * goes on the screen: its line turned with the frame, and its label put
 * beside the line where the line now runs. */
function flowToScreen(el: string, frame: Frame): string {
	if (el.startsWith("<path")) {
		return el.replace(
			/ d="([^"]*)"/,
			(_, d: string) => ` d="${mapPath(d, (x, y) => frame.toScreen(x, y))}"`,
		);
	}
	if (el.startsWith("<line")) {
		return el.replace(
			/x1="([^"]*)" y1="([^"]*)" x2="([^"]*)" y2="([^"]*)"/,
			(_, x1: string, y1: string, x2: string, y2: string) => {
				const [ax, ay] = frame.toScreen(Number(x1), Number(y1));
				const [bx, by] = frame.toScreen(Number(x2), Number(y2));
				return `x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}"`;
			},
		);
	}
	if (!el.startsWith("<text")) return el;
	return el.replace(
		/^<text x="([^"]*)" y="([^"]*)"( text-anchor="(\w+)")?/,
		(
			_,
			fx: string,
			fy: string,
			_attr: string | undefined,
			anchor = "start",
		) => {
			const [x, y] = frame.toScreen(Number(fx), Number(fy));
			if (frame.dir === "BT") {
				// Still beside the line; the text hangs below its point now.
				const kept = anchor === "start" ? "" : ` text-anchor="${anchor}"`;
				return `<text x="${x}" y="${y + 9}"${kept}`;
			}
			// The line is level: a label that was to its right goes below
			// it, and it ends where the line reaches what it enters.
			const below = anchor === "start" ? 9 : 0;
			const side = frame.dir === "LR" ? ' text-anchor="end"' : "";
			return `<text x="${x}" y="${y + below}"${side}`;
		},
	);
}

/** A link or image address, unless it would run script. */
function safeUrl(url: string): string {
	return /^\s*(javascript|vbscript|data:text\/html)/i.test(url) ? "#" : url;
}

/** A node's elements inside the link, tooltip, and callback its `click`
 * statement gives it. */
function wrapClick(
	click: NonNullable<FlowNode["click"]>,
	parts: string[],
): string {
	const tooltip = click.tooltip
		? `<title>${svgEsc(click.tooltip)}</title>`
		: "";
	const callback = click.callback
		? ` data-callback="${svgEsc(click.callback)}"${click.callbackArgs ? ` data-callback-args="${svgEsc(click.callbackArgs)}"` : ""}`
		: "";
	if (click.href) {
		const target = click.target ? ` target="${click.target}"` : "";
		return `<a href="${svgEsc(safeUrl(click.href))}"${target}${callback}>${tooltip}${parts.join("")}</a>`;
	}
	return `<g${callback}>${tooltip}${parts.join("")}</g>`;
}

/** The diagram with each collapsed subgraph (`id@{ view: collapsed }`)
 * drawn as one node: what it holds is hidden, an edge crossing its border
 * ends on it, and an edge wholly inside it goes. A collapsed subgraph inside
 * another folds into the outermost. */
function collapseSubgraphs(ast: FlowchartAST): FlowchartAST {
	if (!ast.subgraphs.some((sg) => sg.collapsed)) return ast;
	const parent = new Map<string, string>();
	for (const sg of ast.subgraphs) {
		for (const child of sg.children) parent.set(child, sg.id);
	}
	const byId = new Map(ast.subgraphs.map((sg) => [sg.id, sg]));
	/** The outermost collapsed subgraph at or above `id`. */
	const fold = (id: string): string | undefined => {
		let found: string | undefined;
		for (let at: string | undefined = id; at; at = parent.get(at)) {
			if (byId.get(at)?.collapsed) found = at;
		}
		return found;
	};
	const nodes: FlowNode[] = ast.nodes.filter((n) => !fold(n.id));
	const subgraphs: FlowSubgraph[] = [];
	for (const sg of ast.subgraphs) {
		const into = fold(sg.id);
		if (!into) {
			subgraphs.push(sg);
		} else if (into === sg.id) {
			const node: FlowNode = { id: sg.id, label: sg.label, shape: "rect" };
			if (sg.labelType) node.labelType = sg.labelType;
			if (sg.classes) node.classes = sg.classes;
			if (sg.styles) node.styles = sg.styles;
			nodes.push(node);
		}
	}
	const edges: FlowEdge[] = [];
	for (const edge of ast.edges) {
		const from = fold(edge.from) ?? edge.from;
		const to = fold(edge.to) ?? edge.to;
		if (from === to && (fold(edge.from) || fold(edge.to))) continue;
		edges.push(
			from === edge.from && to === edge.to ? edge : { ...edge, from, to },
		);
	}
	return {
		...ast,
		nodes,
		edges,
		subgraphs: subgraphs.map((sg) => ({
			...sg,
			children: sg.children.filter(
				(child) => !fold(child) || fold(child) === child,
			),
		})),
	};
}

/** Label text as source: bare when it is plain words, otherwise quoted,
 * with markdown in backticks. */
function labelSource(label: string, markdown: boolean): string {
	if (markdown) return `"\`${label}\`"`;
	if (/^[\w .,!?'-]+$/.test(label) && label.trim() === label) return label;
	const escaped = label
		.replace(/#/g, "#35;")
		.replace(/"/g, "#quot;")
		.replace(/\n/g, "<br/>");
	return `"${escaped}"`;
}

// ─── Edge rendering ──────────────────────────────────────────────────────────

// ─── Class entry point ──────────────────────────────────────────────────────

export class FlowchartRenderer extends DiagramRenderer<FlowchartAST> {
	/** Map from any node-or-subgraph id to its enclosing scope id (parent
	 * subgraph id, or `ROOT_SCOPE`). Used both for scope-partitioning edges
	 * and for `findPlacement` recursion. */
	private readonly containing: Map<string, string>;
	/** Edges with both endpoints in the same scope (where the endpoint is the
	 * subgraph itself for any edge that targets a subgraph by id). */
	private readonly edgesByScope: Map<string, FlowEdge[]>;
	/** Edges whose endpoints live in different scopes — rendered separately
	 * after the per-scope layouts are placed. */
	private readonly crossScopeEdges: FlowEdge[];
	/** Channel x, in root coordinates, for each cross-scope edge that climbs. */
	private readonly crossBackChannels = new Map<FlowEdge, number>();
	/** Cross-scope edges drawn as half of a two-way pair, with the x the
	 * pair shares. */
	private readonly crossTwins = new Map<FlowEdge, number>();
	/** Compounds that a cross-scope edge enters from above. */
	private readonly crossedTops = new Set<string>();
	/** Room around the layout for the cross-scope edges that leave it: the
	 * channels climbing edges run in, and the turns they make past its
	 * first and last ranks. */
	private readonly margin = { top: 0, right: 0, bottom: 0, left: 0 };
	/** The frame of the cross-scope edge being placed or drawn: the flow
	 * direction of the scope that holds both its ends. Cross-scope geometry
	 * is worked out in that frame's flow space. */
	private crossFrame: Frame = frameOf("TB", 0, 0);
	/** Climbing cross-scope edges that leave by their source's bottom, with
	 * the y they run along beneath it. */
	private readonly crossUnders = new Map<FlowEdge, number>();
	/** Per-LCA-scope projection of each cross-scope edge as a phantom between
	 * the immediate-child ancestors. Phantoms feed ranking/ordering only. */
	private readonly phantomsByScope: Map<string, ScopePhantom<FlowEdge>[]>;
	private readonly layout: LayoutResult;
	protected readonly width: number;
	protected readonly height: number;

	/** The diagram as written. `this.ast` is what is drawn: the same, with
	 * each collapsed subgraph folded into one node. */
	private readonly source: FlowchartAST;
	/** Marker definitions used so far, by id. Filled while the body is
	 * rendered and written out by `renderDefs`, which runs after it. */
	private readonly markers = new Map<string, string>();

	constructor(source: FlowchartAST) {
		super(collapseSubgraphs(source));
		this.source = source;
		const ast = this.ast;
		this.containing = buildContainmentMap(ast.subgraphs);
		const partitioned = partitionEdgesByScope(
			ast.edges,
			this.containing,
			(e) => ({ from: e.from, to: e.to }),
		);
		this.edgesByScope = partitioned.byScope;
		this.crossScopeEdges = partitioned.crossScope;
		this.phantomsByScope = partitioned.phantomsByScope;
		this.crossScopeEdges.forEach((e, i) => {
			// Only a top-to-bottom edge enters a compound under its header.
			if (this.edgeDir(e) !== "TB") return;
			// The later edge of a two-way pair is the one climbing back.
			const climbsBack = this.crossScopeEdges.some(
				(o, j) => j < i && o.from === e.to && o.to === e.from,
			);
			if (climbsBack) return;
			const outside = new Set(this.scopesOf(e.from));
			for (const scope of this.scopesOf(e.to)) {
				if (!outside.has(scope)) this.crossedTops.add(scope);
			}
		});
		this.layout = this.layoutScope(ROOT_SCOPE, ast.nodes, ast.subgraphs);
		// Cross-scope edges that climb get a channel each, beside the
		// diagram, and the canvas grows to hold them and their labels.
		for (const e of this.crossScopeEdges) {
			const frame = this.frameFor(e);
			this.crossFrame = frame;
			const from = this.flowPlaced(e.from);
			const to = this.flowPlaced(e.to);
			if (!from || !to) continue;
			const twinX = this.crossTwinX(e, from, to);
			if (twinX !== undefined) {
				this.crossTwins.set(e, twinX);
				continue;
			}
			if (to.y >= from.y + from.node.height) continue;
			if (to.node.kind === "compound") {
				this.grow(frame, "before", CROSS_TOP_RISE - to.y);
			}
			const offset =
				CROSS_BACK_OFFSET + this.crossBackChannels.size * CROSS_BACK_STEP;
			const channelX = frame.across + offset;
			this.crossBackChannels.set(e, channelX);
			const underY = this.crossUnderY(e, from, channelX);
			if (underY !== undefined) {
				this.crossUnders.set(e, underY);
				this.grow(frame, "after", underY - frame.along);
			}
			const text = this.edgeText(e);
			// Beside a vertical channel a label needs its width; along a
			// horizontal one, only its height.
			const labelRoom = !text
				? 0
				: isHorizontal(frame.dir)
					? LABEL_LINE_HEIGHT
					: EDGE_LABEL_OFFSET + estimateTextWidth(text, FONT_SIZE_LABEL);
			this.grow(frame, "across", offset + labelRoom + 4);
		}
		this.width =
			this.layout.width +
			this.margin.left +
			this.margin.right +
			PADDING_OUTER * 2;
		this.height =
			this.layout.height +
			this.topOffset() +
			this.margin.bottom +
			PADDING_OUTER;
	}

	protected override topOffset(): number {
		return super.topOffset() + this.margin.top;
	}

	/** Make room outside the layout on the side a frame's flow puts
	 * `side`: before its first rank, after its last, or across from it. */
	private grow(
		frame: Frame,
		side: "before" | "after" | "across",
		amount: number,
	): void {
		const sides = {
			TB: { before: "top", after: "bottom", across: "right" },
			BT: { before: "bottom", after: "top", across: "right" },
			LR: { before: "left", after: "right", across: "bottom" },
			RL: { before: "right", after: "left", across: "bottom" },
		} as const;
		const key = sides[frame.dir][side];
		this.margin[key] = Math.max(this.margin[key], amount);
	}

	/** The direction a scope's contents flow. A subgraph with a direction
	 * of its own keeps it only while none of its nodes link outside it;
	 * otherwise, as in Mermaid, it flows the way its parent does. */
	private scopeDir(scopeId: string): FlowDirection {
		if (scopeId === ROOT_SCOPE) return this.ast.direction;
		const parent = this.scopeDir(this.containing.get(scopeId) ?? ROOT_SCOPE);
		const own = this.ast.subgraphs.find((sg) => sg.id === scopeId)?.direction;
		if (!own) return parent;
		const inside = (id: string) => this.scopesOf(id).includes(scopeId);
		const linkedOutside = this.ast.edges.some(
			(e) => inside(e.from) !== inside(e.to),
		);
		return linkedOutside ? parent : own;
	}

	/** The direction of the innermost scope that holds both ends of an
	 * edge. */
	private edgeDir(e: FlowEdge): FlowDirection {
		const toScopes = new Set(this.scopesOf(e.to));
		const shared = this.scopesOf(e.from).find((scope) => toScopes.has(scope));
		return this.scopeDir(shared ?? ROOT_SCOPE);
	}

	private frameFor(e: FlowEdge): Frame {
		return frameOf(this.edgeDir(e), this.layout.width, this.layout.height);
	}

	/** A placement in the flow space of the cross-scope edge in hand. */
	private flowPlaced(
		id: string,
	):
		| { node: LayoutNode; x: number; y: number; cx: number; cy: number }
		| undefined {
		const placed = this.findPlacement(this.layout, id, 0, 0);
		if (!placed || this.crossFrame.dir === "TB") return placed;
		const box = this.crossFrame.toFlow({
			x: placed.x,
			y: placed.y,
			width: placed.node.width,
			height: placed.node.height,
		});
		return {
			node: { ...placed.node, width: box.width, height: box.height },
			x: box.x,
			y: box.y,
			cx: box.x + box.width / 2,
			cy: box.y + box.height / 2,
		};
	}

	protected override renderDefs(): string {
		return `${arrowMarker("flow-arr")}${arrowMarker("flow-arr-thick", COLOR_EDGE_THICK)}${[...this.markers.values()].join("")}`;
	}

	protected renderBody(): string {
		const topOffset = this.topOffset();
		const inner: string[] = [];

		inner.push(
			renderTitle(
				this.titleText(),
				this.layout.width / 2,
				-topOffset + PADDING_OUTER - 12,
			),
		);

		// Compound backgrounds (rendered before nodes/edges so they sit beneath).
		this.renderCompoundBackgrounds(this.layout, 0, 0, inner);
		// Edges in every scope, walked recursively.
		this.renderEdgesRecursive(this.layout, 0, 0, inner);
		// Cross-scope edges (one scope's inside connecting to another scope).
		this.renderCrossScopeEdges(inner);
		// Foreground nodes (real shape rendering).
		this.renderLayoutNodes(this.layout, 0, 0, inner);

		return [
			`<g transform="translate(${PADDING_OUTER + this.margin.left}, ${topOffset})">`,
			...inner,
			`</g>`,
		].join("\n");
	}

	toPlaintext(): string {
		const ast = this.source;
		const lines: string[] = [`flowchart ${ast.direction}`];
		if (ast.title) lines.push(`  title ${ast.title}`);
		if (ast.accTitle) lines.push(`  accTitle: ${ast.accTitle}`);
		if (ast.accDescr?.includes("\n")) {
			lines.push(
				"  accDescr {",
				...ast.accDescr.split("\n").map((l) => `    ${l}`),
				"  }",
			);
		} else if (ast.accDescr) {
			lines.push(`  accDescr: ${ast.accDescr}`);
		}

		const memberOf = new Map<string, string>();
		for (const sg of ast.subgraphs) {
			for (const c of sg.children) memberOf.set(c, sg.id);
		}
		const subgraphs = new Map(ast.subgraphs.map((sg) => [sg.id, sg]));
		const nodes = new Map(ast.nodes.map((n) => [n.id, n]));
		const emittedNodes = new Set<string>();
		/** Edges in the order written, which is what `linkStyle` counts. */
		const emittedEdges: FlowEdge[] = [];

		const nodeDecl = (node: FlowNode): string => {
			const text = labelSource(
				node.label ?? node.id,
				node.labelType === "markdown",
			);
			if (node.icon || node.image) {
				const props: string[] = [];
				if (node.icon) {
					props.push(`icon: "${node.icon.name}"`);
					if (node.icon.form) props.push(`form: "${node.icon.form}"`);
					if (node.icon.h !== undefined) props.push(`h: ${node.icon.h}`);
				}
				if (node.image) {
					props.push(`img: "${node.image.src}"`);
					if (node.image.w !== undefined) props.push(`w: ${node.image.w}`);
					if (node.image.h !== undefined) props.push(`h: ${node.image.h}`);
					if (node.image.constraint) {
						props.push(`constraint: "${node.image.constraint}"`);
					}
				}
				const pos = node.icon?.pos ?? node.image?.pos;
				if (pos) props.push(`pos: "${pos}"`);
				if (node.label) props.push(`label: ${quoted(node)}`);
				return `${node.id}@{ ${props.join(", ")} }`;
			}
			if (isBracketShape(node.shape)) {
				// A plain box with no text of its own is just its id.
				if (node.shape === "rect" && node.label === undefined) return node.id;
				const [open, close] = BRACKET_LITERALS[node.shape];
				return `${node.id}${open}${text}${close}`;
			}
			return `${node.id}@{ shape: ${node.shape}, label: ${quoted(node)} }`;
		};
		const quoted = (node: FlowNode): string => {
			const text = labelSource(
				node.label ?? node.id,
				node.labelType === "markdown",
			);
			return text.startsWith('"') ? text : `"${text}"`;
		};
		const emitEdge = (e: FlowEdge, indent: string): void => {
			if (emittedEdges.includes(e)) return;
			const text = e.label
				? `|${labelSource(e.label, e.labelType === "markdown")}|`
				: "";
			// A fork goes out as the one statement it came in as, so it is
			// still a fork when read back. An edge id names its last edge.
			const group =
				e.fork === undefined
					? [e]
					: ast.edges.filter((o) => o.from === e.from && o.fork === e.fork);
			const here = group.filter(
				(o) => memberOf.get(o.to) === memberOf.get(e.to) || o === e,
			);
			const together = here.length === group.length ? group : [e];
			const id = together.find((o) => o.id)?.id;
			lines.push(
				`${indent}${e.from} ${id ? `${id}@` : ""}${arrowLiteral(e)}${text} ${together.map((o) => o.to).join(" & ")}`,
			);
			emittedEdges.push(...together);
		};
		const emitScope = (scope: string | undefined, indent: string): void => {
			for (const sg of ast.subgraphs) {
				if (memberOf.get(sg.id) !== scope) continue;
				const title = sg.label
					? `[${labelSource(sg.label, sg.labelType === "markdown")}]`
					: "";
				lines.push(`${indent}subgraph ${sg.id}${title}`);
				if (sg.direction) lines.push(`${indent}  direction ${sg.direction}`);
				for (const childId of sg.children) {
					const node = nodes.get(childId);
					if (!node || emittedNodes.has(childId)) continue;
					emittedNodes.add(childId);
					lines.push(`${indent}  ${nodeDecl(node)}`);
				}
				emitScope(sg.id, `${indent}  `);
				for (const e of ast.edges) {
					if (memberOf.get(e.from) === sg.id && memberOf.get(e.to) === sg.id) {
						emitEdge(e, `${indent}  `);
					}
				}
				lines.push(`${indent}end`);
			}
		};
		emitScope(undefined, "  ");

		for (const node of ast.nodes) {
			if (memberOf.has(node.id)) continue;
			emittedNodes.add(node.id);
			lines.push(`  ${nodeDecl(node)}`);
		}
		for (const e of ast.edges) {
			const fromSg = memberOf.get(e.from);
			const toSg = memberOf.get(e.to);
			if (fromSg && fromSg === toSg) continue;
			emitEdge(e, "  ");
		}

		for (const e of ast.edges) {
			if (!e.id) continue;
			const props: string[] = [];
			if (e.animation) props.push(`animation: ${e.animation}`);
			if (e.curve) props.push(`curve: ${e.curve}`);
			if (e.step !== undefined) props.push(`step: ${e.step}`);
			if (props.length > 0) lines.push(`  ${e.id}@{ ${props.join(", ")} }`);
		}
		for (const sg of ast.subgraphs) {
			if (sg.collapsed) lines.push(`  ${sg.id}@{ view: collapsed }`);
		}
		const styleList = (styles: string[]) =>
			styles.map((style) => style.replace(/,/g, "\\,")).join(",");
		for (const [name, styles] of Object.entries(ast.classDefs ?? {})) {
			lines.push(`  classDef ${name} ${styleList(styles)}`);
		}
		const styled = [
			...ast.nodes,
			...ast.subgraphs,
			...ast.edges.filter((e) => e.id),
		] as Array<{ id: string; classes?: string[]; styles?: string[] }>;
		for (const target of styled) {
			for (const name of target.classes ?? []) {
				lines.push(`  class ${target.id} ${name}`);
			}
			if (target.styles?.length && subgraphs.has(target.id) === false) {
				if (nodes.has(target.id)) {
					lines.push(`  style ${target.id} ${styleList(target.styles)}`);
				}
			} else if (target.styles?.length) {
				lines.push(`  style ${target.id} ${styleList(target.styles)}`);
			}
		}
		if (ast.defaultLinkStyle || ast.defaultInterpolate) {
			const curve = ast.defaultInterpolate
				? ` interpolate ${ast.defaultInterpolate}`
				: "";
			const styles = ast.defaultLinkStyle
				? ` ${styleList(ast.defaultLinkStyle)}`
				: "";
			lines.push(`  linkStyle default${curve}${styles}`);
		}
		emittedEdges.forEach((e, index) => {
			if (e.styles?.length) {
				lines.push(`  linkStyle ${index} ${styleList(e.styles)}`);
			}
		});
		for (const node of ast.nodes) {
			const click = node.click;
			if (!click) continue;
			const tooltip = click.tooltip ? ` "${click.tooltip}"` : "";
			const target = click.target ? ` ${click.target}` : "";
			if (click.href) {
				lines.push(
					`  click ${node.id} href "${click.href}"${tooltip}${target}`,
				);
			} else if (click.callback && click.callbackArgs !== undefined) {
				lines.push(
					`  click ${node.id} call ${click.callback}(${click.callbackArgs})${tooltip}`,
				);
			} else if (click.callback) {
				lines.push(`  click ${node.id} ${click.callback}${tooltip}`);
			}
		}

		return lines.join("\n");
	}

	// Containment + scope-partitioning lifted to `src/scope.ts` and shared
	// with the class diagram. See `buildContainmentMap` /
	// `partitionEdgesByScope` calls in the constructor above.

	// ─── Recursive scope layout ──────────────────────────────────────────────

	/** Lay out a single scope. Real nodes in this scope become leaf layout
	 * nodes; child subgraphs are laid out recursively and inserted as sized
	 * compound nodes. The shared layout pipeline then ranks/orders/places
	 * the whole thing in one pass — compounds participate as atomic boxes,
	 * which is what makes the resulting subgraph rendering tight. */
	private layoutScope(
		scopeId: string,
		allNodes: FlowNode[],
		allSubgraphs: FlowSubgraph[],
	): LayoutResult {
		const layoutNodes: LayoutNode[] = [];
		const dir = this.scopeDir(scopeId);
		const horizontal = isHorizontal(dir);

		for (const n of allNodes) {
			if ((this.containing.get(n.id) ?? ROOT_SCOPE) !== scopeId) continue;
			const size = this.nodeSize(n, horizontal);
			layoutNodes.push({
				id: n.id,
				kind: "node",
				width: size.width,
				height: size.height,
				node: n,
			});
		}

		for (const sg of allSubgraphs) {
			if ((this.containing.get(sg.id) ?? ROOT_SCOPE) !== scopeId) continue;
			const innerLayout = this.layoutScope(sg.id, allNodes, allSubgraphs);
			const labelText = plainLabel(sg.label ?? sg.id, sg.labelType);
			const labelW =
				Math.ceil(estimateTextWidth(labelText)) + COMPOUND_SIDE_PAD * 2;
			const innerW = Math.max(innerLayout.width, labelW);
			const compoundW = innerW + COMPOUND_SIDE_PAD * 2;
			const compoundH =
				innerLayout.height +
				COMPOUND_HEADER +
				this.topInnerPad(sg.id) +
				COMPOUND_BOTTOM_PAD;
			layoutNodes.push({
				id: sg.id,
				kind: "compound",
				width: compoundW,
				height: compoundH,
				innerLayout,
				label: labelText,
			});
		}

		// The pipeline lays ranks out down the page. A scope that flows
		// sideways is laid out with its boxes on their sides, and turned
		// onto the screen at the end.
		if (horizontal) {
			for (const n of layoutNodes) {
				[n.width, n.height] = [n.height, n.width];
			}
		}

		const scopeEdges = this.edgesByScope.get(scopeId) ?? [];
		const internalEdges: InternalEdge[] = scopeEdges.map((e) => ({
			from: e.from,
			to: e.to,
			label: this.edgeText(e),
			kind: e.kind,
			isBack: false,
			minLength: e.length,
			original: e,
		}));
		// Phantoms for cross-scope edges whose LCA is this scope. They feed
		// the rank/ordering pass so compounds rank above their downstream
		// out-of-scope targets and below their upstream out-of-scope sources.
		for (const ph of this.phantomsByScope.get(scopeId) ?? []) {
			internalEdges.push({
				from: ph.from,
				to: ph.to,
				kind: "arrow",
				isBack: false,
				original: ph.original,
				phantom: true,
			});
		}

		const back = classifyBackEdges(layoutNodes, internalEdges);
		for (const e of internalEdges) {
			if (back.has(e) || e.from === e.to) e.isBack = true;
		}

		const forward = internalEdges.filter((e) => !e.isBack);
		const ranks = assignRanks(layoutNodes, forward);

		const virtualNodes = insertVirtualNodes<LayoutNode, InternalEdge>(
			internalEdges,
			ranks,
			(id) => ({ id, kind: "virtual", width: 1, height: 1 }),
		);

		const allLayoutNodes = [...layoutNodes, ...virtualNodes];
		const segmentEdges = buildSegmentEdges(internalEdges);

		const groups = new Map<number, LayoutNode[]>();
		for (const n of allLayoutNodes) {
			const r = ranks.get(n.id) ?? 0;
			const list = groups.get(r) ?? [];
			list.push(n);
			groups.set(r, list);
		}
		const sortedRanks = [...groups.keys()].sort((a, b) => a - b);

		const lanes = this.computeLanes(allLayoutNodes, internalEdges, scopeEdges);
		// Lane is the primary tiebreaker; for tied lanes, return 0 so the
		// stable sort preserves the rank's current order across sweeps.
		reorderRanksByMedian(groups, sortedRanks, segmentEdges, (a, b) => {
			const la = lanes.get(a.id) ?? 0;
			const lb = lanes.get(b.id) ?? 0;
			return la - lb;
		});

		// Sideways, an edge's label lies along the gap between two ranks,
		// so the gap is at least as long as the longest label.
		const longestLabel = Math.max(
			0,
			...internalEdges.map((e) =>
				e.label ? estimateTextWidth(e.label, FONT_SIZE_LABEL) : 0,
			),
		);
		const rankGap = horizontal
			? Math.max(RANK_GAP_Y, Math.ceil(longestLabel) + RANK_LABEL_PAD)
			: RANK_GAP_Y;
		const { placements, width, height } = assignColumnPositions(
			groups,
			sortedRanks,
			rankGap,
			NODE_GAP_X,
		);
		barycenterLoneRanks(placements, segmentEdges, sortedRanks, groups);

		const routes = this.routeScope(
			placements,
			internalEdges,
			width,
			height,
			horizontal,
		);
		if (routes.shiftX > 0) {
			for (const p of placements.values()) {
				p.x += routes.shiftX;
				p.cx += routes.shiftX;
			}
		}
		const result: LayoutResult = {
			placements,
			edges: internalEdges,
			routed: routes.routed,
			width: routes.width,
			height: routes.height,
		};
		if (dir !== "TB") this.orient(result, dir, routes.labels);
		return result;
	}

	/** Turn a scope laid out down the page onto the direction it flows:
	 * its boxes, its edges, and its labels. */
	private orient(
		result: LayoutResult,
		dir: FlowDirection,
		labels: Map<FlowEdge, string>,
	): void {
		const horizontal = isHorizontal(dir);
		const frame = frameOf(
			dir,
			horizontal ? result.height : result.width,
			horizontal ? result.width : result.height,
		);
		for (const p of result.placements.values()) {
			const box = frame.boxToScreen({
				x: p.x,
				y: p.y,
				width: p.node.width,
				height: p.node.height,
			});
			p.x = box.x;
			p.y = box.y;
			p.cx = box.x + box.width / 2;
			p.cy = box.y + box.height / 2;
			p.node.width = box.width;
			p.node.height = box.height;
		}
		let right = horizontal ? result.height : result.width;
		result.routed = result.routed.map(({ edge, route }) => {
			const d = mapPath(route.d, (x, y) => frame.toScreen(x, y));
			if (!horizontal) {
				// Bottom to top: the label stays beside its line.
				const label = route.label
					? { ...route.label, y: frame.along - route.label.y + 9 }
					: undefined;
				return { edge, route: { ...route, d, label } };
			}
			const text = labels.get(edge);
			const label = text ? labelAlong(d, text) : undefined;
			if (label) {
				const width = estimateTextWidth(text ?? "", FONT_SIZE_LABEL);
				const end =
					label.anchor === "start" ? label.x + width : label.x + width / 2;
				right = Math.max(right, end);
			}
			return { edge, route: { ...route, d, label } };
		});
		result.height = horizontal ? result.width : result.height;
		result.width = right;
	}

	/** Route this scope's own edges (one per AST edge; phantoms only rank)
	 * through the shared router, with sources and targets projected onto
	 * diamond and cylinder outlines. Channels may spill past the nodes; the
	 * scope grows to hold them, shifting right for a spill on the left. */
	private routeScope(
		placements: Map<string, Placement>,
		internalEdges: InternalEdge[],
		width: number,
		height: number,
		horizontal: boolean,
	): {
		routed: { edge: FlowEdge; route: RoutedEdge }[];
		/** Each edge's label text, for a caller that places labels itself. */
		labels: Map<FlowEdge, string>;
		shiftX: number;
		width: number;
		height: number;
	} {
		const nodes = new Map<string, RoutePlacement>();
		for (const p of placements.values()) {
			nodes.set(p.node.id, {
				id: p.node.id,
				x: p.x,
				y: p.y,
				width: p.node.width,
				height: p.node.height,
				cx: p.cx,
				cy: p.cy,
				virtual: p.node.kind === "virtual",
			});
		}
		const originals: FlowEdge[] = [];
		const seen = new Set<FlowEdge>();
		const edges: RouteEdge[] = [];
		// A fork carries its label once, on its first edge.
		const labelled = new Set<string>();
		const labels = new Map<FlowEdge, string>();
		for (const e of internalEdges) {
			if (e.phantom || seen.has(e.original)) continue;
			seen.add(e.original);
			originals.push(e.original);
			const fork =
				e.original.fork === undefined || e.isBack
					? undefined
					: String(e.original.fork);
			const repeat = fork !== undefined && labelled.has(`${e.from}\n${fork}`);
			if (fork !== undefined) labelled.add(`${e.from}\n${fork}`);
			const label = repeat ? undefined : e.label;
			if (label) labels.set(e.original, label);
			edges.push({
				key: String(originals.length - 1),
				from: e.from,
				to: e.to,
				// Sideways, labels are placed after the turn (see `orient`).
				label: horizontal ? undefined : label,
				isBack: e.isBack,
				chain: e.chain,
				fork,
			});
		}
		const result = routeEdges(nodes, edges, {
			anchor: (node, role, aimX) => {
				const shape = placements.get(node.id)?.node.node?.shape;
				if (shape === "diamond") {
					return this.diamondEdgePoint(
						node.cx,
						node.y,
						node.width,
						node.height,
						aimX,
						role === "source" ? "bottom" : "top",
					);
				}
				// A cylinder's caps are at its top and bottom, which a
				// sideways flow does not meet.
				if (shape === "cylinder" && !horizontal) {
					return this.cylinderEdgePoint(
						node.cx,
						node.y,
						node.width,
						node.height,
						aimX,
						role === "source" ? "bottom" : "top",
					);
				}
				return role === "source"
					? { x: aimX, y: node.y + node.height }
					: { x: aimX, y: node.y };
			},
		});
		const shiftX = Math.max(0, -result.bounds.x1);
		const routed = result.edges.map((route) => ({
			edge: originals[Number(route.key)] as FlowEdge,
			route: shiftX
				? {
						...route,
						d: translatePath(route.d, shiftX, 0),
						label: route.label
							? { ...route.label, x: route.label.x + shiftX }
							: undefined,
					}
				: route,
		}));
		return {
			routed,
			labels,
			shiftX,
			width: Math.max(width, result.bounds.x2) + shiftX,
			height: Math.max(height, result.bounds.y2),
		};
	}

	// ─── Recursive placement lookup ──────────────────────────────────────────

	/** Look up a placement by id anywhere in the nested layout, returning its
	 * geometry in root coordinates. */
	private findPlacement(
		layout: LayoutResult,
		id: string,
		offsetX: number,
		offsetY: number,
	):
		| { node: LayoutNode; x: number; y: number; cx: number; cy: number }
		| undefined {
		const direct = layout.placements.get(id);
		if (direct) {
			return {
				node: direct.node,
				x: direct.x + offsetX,
				y: direct.y + offsetY,
				cx: direct.cx + offsetX,
				cy: direct.cy + offsetY,
			};
		}
		for (const p of layout.placements.values()) {
			if (p.node.kind === "compound" && p.node.innerLayout) {
				const childOX = p.x + offsetX + COMPOUND_SIDE_PAD;
				const childOY =
					p.y + offsetY + COMPOUND_HEADER + this.topInnerPad(p.node.id);
				const hit = this.findPlacement(
					p.node.innerLayout,
					id,
					childOX,
					childOY,
				);
				if (hit) return hit;
			}
		}
		return undefined;
	}

	// ─── Rendering: walk layouts recursively ─────────────────────────────────

	/** Background pass: draw each compound's rectangle + header. Recurses so
	 * nested compounds get their own boxes. Runs before edges and leaf nodes
	 * so cluster fills sit beneath everything. */
	private renderCompoundBackgrounds(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
		out: string[],
	): void {
		for (const p of layout.placements.values()) {
			if (p.node.kind !== "compound") continue;
			const x = p.x + offsetX;
			const y = p.y + offsetY;
			const subgraph = this.ast.subgraphs.find((sg) => sg.id === p.node.id);
			const look =
				subgraph && isStyled(this.ast, subgraph)
					? shapeLook(this.ast, subgraph, {
							fill: "white",
							stroke: COLOR_COMPOUND_HEADER_FILL,
							strokeWidth: STROKE_EMPHASIZED,
						})
					: undefined;
			out.push(
				renderCompoundFrame({
					x,
					y,
					width: p.node.width,
					height: p.node.height,
					headerHeight: COMPOUND_HEADER,
					label: p.node.label ?? p.node.id,
					fill: look?.fill,
					stroke: look?.stroke,
					strokeWidth: look?.strokeWidth,
					extra: look?.extra,
					labelAttrs: look?.text,
				}),
			);
			if (p.node.innerLayout) {
				this.renderCompoundBackgrounds(
					p.node.innerLayout,
					x + COMPOUND_SIDE_PAD,
					y + COMPOUND_HEADER + this.topInnerPad(p.node.id),
					out,
				);
			}
		}
	}

	/** Render leaf nodes (the actual shape SVG) by walking the nested
	 * layouts. Compound nodes themselves are drawn by
	 * `renderCompoundBackgrounds`; here we only emit shapes for `kind: "node"`. */
	private renderLayoutNodes(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
		out: string[],
	): void {
		for (const p of layout.placements.values()) {
			if (p.node.kind === "node" && p.node.node) {
				this.renderNode(
					{
						node: p.node,
						x: p.x + offsetX,
						y: p.y + offsetY,
						cx: p.cx + offsetX,
						cy: p.cy + offsetY,
					},
					out,
				);
			} else if (p.node.kind === "compound" && p.node.innerLayout) {
				this.renderLayoutNodes(
					p.node.innerLayout,
					p.x + offsetX + COMPOUND_SIDE_PAD,
					p.y + offsetY + COMPOUND_HEADER + this.topInnerPad(p.node.id),
					out,
				);
			}
		}
	}

	/** Render edges in every scope, recursively. Each scope's edges use that
	 * scope's placements (compounds appear as ordinary placements there). */
	private renderEdgesRecursive(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
		out: string[],
	): void {
		// Recurse into compound children first.
		for (const p of layout.placements.values()) {
			if (p.node.kind === "compound" && p.node.innerLayout) {
				this.renderEdgesRecursive(
					p.node.innerLayout,
					p.x + offsetX + COMPOUND_SIDE_PAD,
					p.y + offsetY + COMPOUND_HEADER + this.topInnerPad(p.node.id),
					out,
				);
			}
		}
		for (const { edge, route } of layout.routed) {
			const pen = this.edgePen(edge);
			if (pen.hidden) continue;
			const first = out.length;
			out.push(
				`<path d="${translatePath(route.d, offsetX, offsetY)}" fill="none" stroke="${pen.stroke}" stroke-width="${pen.strokeWidth}"${pen.dashAttr}${pen.markerStart}${pen.markerEnd}/>`,
			);
			this.animateEdge(edge, pen, out, first);
			if (route.label) {
				out.push(
					pen.label(
						edgeLabel(
							route.label.x + offsetX,
							route.label.y + offsetY,
							route.label.text,
							route.label.anchor,
						),
					),
				);
			}
		}
	}

	/** Cross-scope edges — those whose endpoints live in different scopes.
	 * Looked up via `findPlacement` so we can anchor on the actual nested
	 * positions and draw a single path that crosses any compound boundaries. */
	private renderCrossScopeEdges(out: string[]): void {
		for (const e of this.crossScopeEdges) {
			const pen = this.edgePen(e);
			if (pen.hidden) continue;
			const first = out.length;
			this.crossFrame = this.frameFor(e);
			this.renderCrossScopeEdge(e, out);
			if (this.crossFrame.dir !== "TB") {
				for (let i = first; i < out.length; i++) {
					out[i] = flowToScreen(out[i] as string, this.crossFrame);
				}
			}
			for (let i = first; i < out.length; i++) {
				if (out[i]?.startsWith("<text")) out[i] = pen.label(out[i] as string);
			}
			this.animateEdge(e, pen, out, first);
		}
	}

	/** Route a single edge whose endpoints live in different scopes. Going
	 * down, the path exits the source's bottom, descends past any compound
	 * boundary it's crossing, jogs horizontally, then descends into the
	 * target's top; where the two overlap horizontally it drops in one line.
	 * The jog Y is clamped below the source-compound bottom and above the
	 * target-compound top so the horizontal traverse always sits in the gap
	 * between clusters rather than grazing a border. Going up, the path
	 * leaves the source's bottom and runs beneath it, or leaves its right
	 * side where that way is blocked, climbs a channel to the right of the
	 * diagram, and enters the target's right side or a compound's top. */
	private renderCrossScopeEdge(orig: FlowEdge, out: string[]): void {
		const fromP = this.flowPlaced(orig.from);
		const toP = this.flowPlaced(orig.to);
		if (!fromP || !toP) return;

		const pen = this.edgePen(orig);
		const stroke = pen.stroke;
		const strokeWidth = pen.strokeWidth;
		const dashAttr = pen.dashAttr;
		const marker = pen.markerEnd;
		const label = this.edgeText(orig);

		const twinX = this.crossTwins.get(orig);
		if (twinX !== undefined) {
			// Down on the right, up on the left, so the pair reads clockwise.
			const goingDown = toP.y >= fromP.y + fromP.node.height;
			const x = twinX + (goingDown ? CROSS_TWIN_OFFSET : -CROSS_TWIN_OFFSET);
			const y1 = goingDown ? fromP.y + fromP.node.height : fromP.y;
			const y2 = goingDown ? toP.y : toP.y + toP.node.height;
			out.push(
				...this.verticalRun(
					x,
					y1,
					y2,
					this.headerBands(orig.from, orig.to),
					`stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}`,
					marker,
					pen.markerStart,
				),
			);
			if (label) {
				const lower = goingDown ? orig.to : orig.from;
				const labelY = this.enclosingTop(lower) - CROSS_LABEL_GAP;
				out.push(
					goingDown
						? edgeLabel(x + EDGE_LABEL_OFFSET, labelY, label)
						: edgeLabel(x - EDGE_LABEL_OFFSET, labelY, label, "end"),
				);
			}
			return;
		}

		const channelX = this.crossBackChannels.get(orig);
		if (channelX !== undefined) {
			const r = 6;
			const endX = toP.x + toP.node.width;
			const endY = toP.cy;
			// Out of the source's bottom and under it where that way is
			// clear, otherwise out of its right side.
			const underY = this.crossUnders.get(orig);
			const startY = underY ?? fromP.cy;
			const start =
				underY === undefined
					? [
							`M ${fromP.x + fromP.node.width} ${startY}`,
							`L ${channelX - r} ${startY}`,
						]
					: [
							`M ${fromP.cx} ${fromP.y + fromP.node.height}`,
							`L ${fromP.cx} ${underY - r}`,
							`Q ${fromP.cx} ${underY} ${fromP.cx + r} ${underY}`,
							`L ${channelX - r} ${underY}`,
						];
			if (toP.node.kind === "compound") {
				// Over the top and down into the middle of the compound's top.
				const overY = toP.y - CROSS_TOP_RISE;
				const overPath = [
					...start,
					`Q ${channelX} ${startY} ${channelX} ${startY - r}`,
					`L ${channelX} ${overY + r}`,
					`Q ${channelX} ${overY} ${channelX - r} ${overY}`,
					`L ${toP.cx + r} ${overY}`,
					`Q ${toP.cx} ${overY} ${toP.cx} ${overY + r}`,
					`L ${toP.cx} ${toP.y}`,
				].join(" ");
				out.push(
					`<path d="${overPath}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${pen.markerStart}${marker}/>`,
				);
				if (label) {
					out.push(
						edgeLabel(
							channelX + EDGE_LABEL_OFFSET,
							(startY + overY) / 2 + 4,
							label,
						),
					);
				}
				return;
			}
			const path = [
				...start,
				`Q ${channelX} ${startY} ${channelX} ${startY - r}`,
				`L ${channelX} ${endY + r}`,
				`Q ${channelX} ${endY} ${channelX - r} ${endY}`,
				`L ${endX} ${endY}`,
			].join(" ");
			out.push(
				`<path d="${path}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${pen.markerStart}${marker}/>`,
			);
			if (label) {
				out.push(
					edgeLabel(
						channelX + EDGE_LABEL_OFFSET,
						(startY + endY) / 2 + 4,
						label,
					),
				);
			}
			return;
		}

		// Straight where it fits: when one end's x lies inside the other
		// end's box, both take that x and the edge drops in one line.
		const inside = (x: number, p: { x: number; node: { width: number } }) => {
			const inset = Math.min(CROSS_STRAIGHT_INSET, p.node.width / 4);
			return x >= p.x + inset && x <= p.x + p.node.width - inset;
		};
		let sx = fromP.cx;
		let ex = toP.cx;
		if (inside(sx, toP)) ex = sx;
		else if (inside(ex, fromP)) sx = ex;
		const sy = fromP.y + fromP.node.height;
		const ey = toP.y;

		// Jog must clear the source's enclosing compound (if any) on the way
		// down, and clear the target's enclosing compound (if any) on the way
		// up. Pad by 12px so the line sits visibly outside the cluster border.
		const CLEARANCE = 12;
		let minJogY = sy + 16;
		const sourceScope = this.containing.get(orig.from);
		if (sourceScope && sourceScope !== ROOT_SCOPE) {
			const compoundP = this.flowPlaced(sourceScope);
			if (compoundP) {
				minJogY = Math.max(
					minJogY,
					compoundP.y + compoundP.node.height + CLEARANCE,
				);
			}
		}
		let maxJogY = ey - 16;
		const targetScope = this.containing.get(orig.to);
		if (targetScope && targetScope !== ROOT_SCOPE) {
			const compoundP = this.flowPlaced(targetScope);
			if (compoundP) {
				maxJogY = Math.min(compoundP.y - CLEARANCE, maxJogY);
			}
		}
		// Prefer the jog close to the target so the long descending segment
		// runs at the source's X — usually a clear column on the side of any
		// enclosing compound — rather than at the target's X, which may pass
		// through nodes that sit above the target.
		const preferredJogY = ey - 28;
		const jogY = Math.max(minJogY, Math.min(maxJogY, preferredJogY));

		if (Math.abs(sx - ex) < 1) {
			out.push(
				...this.verticalRun(
					sx,
					sy,
					ey,
					this.headerBands(orig.from, orig.to),
					`stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}`,
					marker,
					pen.markerStart,
				),
			);
		} else {
			const r = 6;
			const dir = ex > sx ? 1 : -1;
			const path = [
				`M ${sx} ${sy}`,
				`L ${sx} ${jogY - r}`,
				`Q ${sx} ${jogY} ${sx + dir * r} ${jogY}`,
				`L ${ex - dir * r} ${jogY}`,
				`Q ${ex} ${jogY} ${ex} ${jogY + r}`,
				`L ${ex} ${ey}`,
			].join(" ");
			out.push(
				`<path d="${path}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${pen.markerStart}${marker}/>`,
			);
		}

		if (label) {
			// Same source-side descent positioning as in-scope L-shape edges,
			// kept above the box the edge enters.
			const labelY = Math.min(
				jogY + 16,
				this.enclosingTop(orig.to) - CROSS_LABEL_GAP,
			);
			if (ex >= sx) {
				out.push(edgeLabel(ex - EDGE_LABEL_OFFSET, labelY, label, "end"));
			} else {
				out.push(edgeLabel(ex + EDGE_LABEL_OFFSET, labelY, label));
			}
		}
	}

	/** The y a climbing edge runs along beneath its source on the way to its
	 * channel: just below the outermost box that holds the source. Undefined
	 * when a box lies under the source or along that run, so the edge leaves
	 * by the source's right side instead. */
	private crossUnderY(
		e: FlowEdge,
		from: { x: number; y: number; cx: number; node: LayoutNode },
		channelX: number,
	): number | undefined {
		const around = new Set([e.from, ...this.scopesOf(e.from)]);
		const boxes: Array<{ x: number; y: number; w: number; h: number }> = [];
		let outerBottom = from.y + from.node.height;
		const walk = (layout: LayoutResult, ox: number, oy: number) => {
			for (const p of layout.placements.values()) {
				if (p.node.kind === "virtual") continue;
				const x = p.x + ox;
				const y = p.y + oy;
				const flow = this.crossFrame.toFlow({
					x,
					y,
					width: p.node.width,
					height: p.node.height,
				});
				if (!around.has(p.node.id)) {
					boxes.push({ x: flow.x, y: flow.y, w: flow.width, h: flow.height });
					continue;
				}
				outerBottom = Math.max(outerBottom, flow.y + flow.height);
				if (p.node.innerLayout) {
					walk(
						p.node.innerLayout,
						x + COMPOUND_SIDE_PAD,
						y + COMPOUND_HEADER + this.topInnerPad(p.node.id),
					);
				}
			}
		};
		walk(this.layout, 0, 0);
		const underY = outerBottom + CROSS_BOTTOM_DROP;
		const top = from.y + from.node.height;
		const gap = CROSS_UNDER_CLEARANCE;
		const blocked = boxes.some((b) => {
			const overX = b.x - gap < channelX && b.x + b.w + gap > from.cx;
			const overY = b.y - gap < underY && b.y + b.h + gap > top;
			const underSource = b.x - gap < from.cx && b.x + b.w + gap > from.cx;
			const onRun = b.y - gap < underY && b.y + b.h + gap > underY;
			return (underSource && overY) || (onRun && overX);
		});
		return blocked ? undefined : underY;
	}

	/** The x a two-way cross-scope pair shares: the middle of where the two
	 * boxes overlap horizontally. Undefined when `e` has no edge running the
	 * other way, or the overlap is too narrow to hold both lines. */
	private crossTwinX(
		e: FlowEdge,
		from: { x: number; node: { width: number } },
		to: { x: number; node: { width: number } },
	): number | undefined {
		const paired = this.crossScopeEdges.some(
			(o) => o !== e && o.from === e.to && o.to === e.from,
		);
		if (!paired) return undefined;
		const left = Math.max(from.x, to.x);
		const right = Math.min(from.x + from.node.width, to.x + to.node.width);
		const room = 2 * (CROSS_TWIN_OFFSET + CROSS_STRAIGHT_INSET);
		return right - left >= room ? (left + right) / 2 : undefined;
	}

	/** The header strips of every compound that holds one of `a` and `b`
	 * but not the other, the ones an edge between them may cross: each as
	 * [top, bottom, left, right] in the edge's flow space. */
	private headerBands(a: string, b: string): HeaderBand[] {
		const scopesA = this.scopesOf(a);
		const scopesB = this.scopesOf(b);
		const crossed = [
			...scopesA.filter((s) => !scopesB.includes(s)),
			...scopesB.filter((s) => !scopesA.includes(s)),
		];
		const bands: HeaderBand[] = [];
		for (const scope of crossed) {
			const placed = this.findPlacement(this.layout, scope, 0, 0);
			if (!placed) continue;
			const strip = this.crossFrame.toFlow({
				x: placed.x,
				y: placed.y,
				width: placed.node.width,
				height: COMPOUND_HEADER,
			});
			bands.push([
				strip.y,
				strip.y + strip.height,
				strip.x,
				strip.x + strip.width,
			]);
		}
		return bands;
	}

	/** A vertical line from `y1` to `y2` that passes behind each band, so it
	 * never runs through a compound's title. The arrowhead goes on the last
	 * stretch, and a marker at the source end on the first. */
	private verticalRun(
		x: number,
		y1: number,
		y2: number,
		bands: HeaderBand[],
		style: string,
		marker: string,
		markerStart = "",
	): string[] {
		const lo = Math.min(y1, y2);
		const hi = Math.max(y1, y2);
		const shown: Array<[number, number]> = [];
		let from = lo;
		for (const [top, bottom, left, right] of [...bands].sort(
			(p, q) => p[0] - q[0],
		)) {
			if (bottom <= from || top >= hi || x < left || x > right) continue;
			if (top > from) shown.push([from, top]);
			from = Math.max(from, bottom);
		}
		if (from < hi) shown.push([from, hi]);
		if (y2 < y1) shown.reverse();
		return shown.map(([top, bottom], i) => {
			const [start, end] = y2 < y1 ? [bottom, top] : [top, bottom];
			const head = i === shown.length - 1 ? marker : "";
			const tail = i === 0 ? markerStart : "";
			return `<line x1="${x}" y1="${start}" x2="${x}" y2="${end}" ${style}${tail}${head}/>`;
		});
	}

	/** Padding between a compound's header and its inner layout. */
	private topInnerPad(id: string): number {
		return this.crossedTops.has(id)
			? COMPOUND_TOP_CROSSED_PAD
			: COMPOUND_TOP_INNER_PAD;
	}

	/** Every compound that holds `id`, innermost first. */
	private scopesOf(id: string): string[] {
		const scopes: string[] = [];
		for (
			let scope = this.containing.get(id);
			scope && scope !== ROOT_SCOPE;
			scope = this.containing.get(scope)
		) {
			scopes.push(scope);
		}
		return scopes;
	}

	/** Top of the outermost box that holds `id`, or of `id` itself when it
	 * sits at the root. */
	private enclosingTop(id: string): number {
		let outer = id;
		for (
			let scope = this.containing.get(outer);
			scope && scope !== ROOT_SCOPE;
			scope = this.containing.get(outer)
		) {
			outer = scope;
		}
		return this.flowPlaced(outer)?.y ?? 0;
	}

	// ─── Lane assignment ─────────────────────────────────────────────────────

	/** Compute a "lane" per node. The lane reflects which fan-out branch
	 * descends to this node: when a source has multiple outgoing AST edges,
	 * the first declared edge contributes 0, the second contributes 1, etc.
	 * Lane is propagated along chains; merge nodes inherit the minimum lane
	 * of any path that reaches them. Used as the primary tiebreaker for
	 * within-rank ordering so parallel branches occupy distinct columns. */
	private computeLanes(
		allNodes: LayoutNode[],
		internalEdges: InternalEdge[],
		astEdges: FlowEdge[],
	): Map<string, number> {
		// Index of each AST edge among its source's outgoing edges, in
		// declaration order.
		const outgoingIdx = new Map<FlowEdge, number>();
		const seenPerSource = new Map<string, number>();
		for (const e of astEdges) {
			const i = seenPerSource.get(e.from) ?? 0;
			outgoingIdx.set(e, i);
			seenPerSource.set(e.from, i + 1);
		}

		// Build forward adjacency over segment edges (chain steps), tagging
		// each with the lane contribution it adds. Only the first segment of
		// a chain contributes (its source is a real fan-out point); subsequent
		// virtual-to-virtual or virtual-to-target steps contribute 0.
		const fwd = new Map<string, { to: string; contrib: number }[]>();
		const inDeg = new Map<string, number>();
		for (const n of allNodes) inDeg.set(n.id, 0);
		for (const e of internalEdges) {
			if (e.isBack || !e.chain || e.chain.length < 2) continue;
			// Phantoms propagate lane unchanged: the cross-scope edge isn't a
			// separately-laned outgoing of the compound, but its chain
			// virtuals still need to inherit the compound's lane so they sit
			// in the right column instead of falling back to lane 0.
			const baseContrib = e.phantom ? 0 : (outgoingIdx.get(e.original) ?? 0);
			for (let i = 0; i < e.chain.length - 1; i++) {
				const from = e.chain[i] ?? "";
				const to = e.chain[i + 1] ?? "";
				const contrib = i === 0 ? baseContrib : 0;
				const list = fwd.get(from) ?? [];
				list.push({ to, contrib });
				fwd.set(from, list);
				inDeg.set(to, (inDeg.get(to) ?? 0) + 1);
			}
		}

		const lanes = new Map<string, number>();
		const queue: string[] = [];
		for (const n of allNodes) {
			if ((inDeg.get(n.id) ?? 0) === 0) {
				lanes.set(n.id, 0);
				queue.push(n.id);
			}
		}
		while (queue.length > 0) {
			const cur = queue.shift() as string;
			const curLane = lanes.get(cur) ?? 0;
			for (const { to, contrib } of fwd.get(cur) ?? []) {
				const newLane = curLane + contrib;
				const existing = lanes.get(to);
				if (existing === undefined || newLane < existing) {
					lanes.set(to, newLane);
				}
				const rem = (inDeg.get(to) ?? 0) - 1;
				inDeg.set(to, rem);
				if (rem === 0) queue.push(to);
			}
		}
		// Any nodes not reached (cyclic remnants, isolated) default to 0.
		for (const n of allNodes) {
			if (!lanes.has(n.id)) lanes.set(n.id, 0);
		}
		return lanes;
	}

	/** Project a desired X onto a cylinder's top or bottom ellipse. The
	 * bezier-drawn ellipse peaks `0.1625 * ry` past the bbox edge at the
	 * center and meets the body shoulders (`y + ry` / `y + h - ry`) at the
	 * sides. We approximate the curve with a true ellipse — close enough that
	 * an arrow's start/end follows the visible outline. */
	private cylinderEdgePoint(
		cx: number,
		topY: number,
		w: number,
		h: number,
		desiredX: number,
		side: "top" | "bottom",
	): { x: number; y: number } {
		const ry = CYLINDER_ELLIPSE_RY;
		const halfW = w / 2;
		const dx = Math.max(-halfW, Math.min(halfW, desiredX - cx));
		const t = Math.abs(dx) / halfW;
		// Bezier control points at ±ry*0.55 produce a peak 0.1625*ry past the
		// bbox edge — total ellipse depth from the shoulder is therefore
		// ry + 0.1625*ry.
		const depth = ry * 1.1625;
		const shoulderY = side === "top" ? topY + ry : topY + h - ry;
		const dir = side === "top" ? -1 : 1;
		const y = shoulderY + dir * depth * Math.sqrt(1 - t * t);
		return { x: cx + dx, y };
	}

	/** Project a desired X onto a diamond's upper or lower outline. The diamond
	 * has corners at top (cx, y), right (x+w, cy), bottom (cx, y+h), left
	 * (x, cy). On either the upper or lower outline, Y rises toward `cy` as
	 * X moves away from the center. */
	private diamondEdgePoint(
		cx: number,
		topY: number,
		w: number,
		h: number,
		desiredX: number,
		side: "top" | "bottom",
	): { x: number; y: number } {
		const halfW = w / 2;
		const halfH = h / 2;
		const dx = Math.max(-halfW, Math.min(halfW, desiredX - cx));
		const t = Math.abs(dx) / halfW; // 0 at center point, 1 at side point
		const cy = topY + halfH;
		const peakY = side === "top" ? topY : topY + h;
		// Linear interpolation between peak (t=0) and side point (t=1).
		const y = peakY + (cy - peakY) * t;
		return { x: cx + dx, y };
	}

	// ─── Node rendering ──────────────────────────────────────────────────────────

	private shapeWidth(node: FlowNode): number {
		const min = node.shape === "circle" ? NODE_HEIGHT + 8 : 60;
		return Math.max(
			min,
			Math.ceil(linesWidth(this.linesOf(node))) + NODE_HORIZONTAL_PAD * 2,
		);
	}

	/** A node's label as lines of runs. */
	private linesOf(node: FlowNode): TextLine[] {
		return labelLines(node.label ?? node.id, node.labelType);
	}

	/** The box a node takes in the layout. */
	private nodeSize(
		node: FlowNode,
		horizontal = false,
	): { width: number; height: number } {
		// A fork or join bar lies across the flow.
		if (node.shape === "fork" && horizontal) {
			const bar = shapeSize("fork", 0, 0);
			return { width: bar.height, height: bar.width };
		}
		const lines = this.linesOf(node);
		const labelled = Boolean(node.label);
		const labelW = labelled ? Math.ceil(linesWidth(lines)) : 0;
		const labelH = labelled ? linesHeight(lines) + MEDIA_LABEL_GAP : 0;
		if (node.image) {
			const side = node.image.h ?? node.image.w ?? IMAGE_SIZE;
			const width = node.image.w ?? side;
			return {
				width: Math.max(width, labelW),
				height: (node.image.h ?? side) + labelH,
			};
		}
		if (node.icon) {
			const side = Math.max(ICON_SIZE, node.icon.h ?? ICON_SIZE);
			return { width: Math.max(side, labelW), height: side + labelH };
		}
		if (!isBracketShape(node.shape)) {
			return shapeSize(
				node.shape as MermaidShape,
				Math.ceil(linesWidth(lines)),
				linesHeight(lines),
			);
		}
		// Further lines of a label make the box taller by a line each.
		const extra = (lines.length - 1) * LABEL_LINE_HEIGHT;
		return {
			width: this.shapeWidth(node),
			height: this.shapeHeight(node) + extra,
		};
	}

	/** An edge's label as the one line of plain text the router places. An
	 * invisible edge has none. */
	private edgeText(edge: FlowEdge): string | undefined {
		if (!edge.label || edge.kind === "invisible") return undefined;
		return plainLabel(edge.label, edge.labelType) || undefined;
	}

	/** How an edge is drawn: its stroke, dashes, and the markers at its
	 * ends, after `linkStyle`, classes, and `style`. */
	private edgePen(edge: FlowEdge): EdgePen {
		const look = edgeLook(this.ast, edge);
		const dash = look.dashed
			? ""
			: edge.kind === "dotted"
				? ' stroke-dasharray="2,3"'
				: edge.animation
					? ` stroke-dasharray="${ANIMATION_DASH}"`
					: "";
		const end: FlowMarker =
			edge.endMarker ??
			(edge.kind === "line" || edge.kind === "invisible" ? "none" : "arrow");
		const start: FlowMarker = edge.startMarker ?? "none";
		const thick = edge.kind === "thick";
		const labelFill = look.labelFill;
		return {
			hidden: edge.kind === "invisible",
			stroke: look.stroke,
			strokeWidth: look.strokeWidth,
			dashAttr: `${dash}${look.extra}`,
			markerStart:
				start === "none"
					? ""
					: ` marker-start="url(#${this.marker(start, "start", look.stroke, thick)})"`,
			markerEnd:
				end === "none"
					? ""
					: ` marker-end="url(#${this.marker(end, "end", look.stroke, thick)})"`,
			label: (text) =>
				labelFill
					? text.replace(`fill="${COLOR_LABEL}"`, `fill="${labelFill}"`)
					: text,
		};
	}

	/** The id of the marker for one end of an edge, defining it on first
	 * use. The plain arrowheads are always defined. */
	private marker(
		kind: Exclude<FlowMarker, "none">,
		end: "start" | "end",
		color: string,
		thick: boolean,
	): string {
		if (kind === "arrow" && end === "end") {
			if (!thick && color === COLOR_EDGE) return "flow-arr";
			if (thick && color === COLOR_EDGE_THICK) return "flow-arr-thick";
		}
		const id = `flow-${kind}-${end}-${color.replace(/[^a-zA-Z0-9]/g, "")}`;
		if (!this.markers.has(id)) {
			// The marker's tip, or its edge, sits on the end of the line.
			const ref = end === "end" ? 10 : 0;
			const shape =
				kind === "arrow"
					? end === "end"
						? `<path d="M 0 0 L 10 5 L 0 10 z" fill="${color}"/>`
						: `<path d="M 10 0 L 0 5 L 10 10 z" fill="${color}"/>`
					: kind === "circle"
						? `<circle cx="5" cy="5" r="4" fill="${color}"/>`
						: `<path d="M 1.5 1.5 L 8.5 8.5 M 8.5 1.5 L 1.5 8.5" stroke="${color}" stroke-width="1.5" fill="none"/>`;
			this.markers.set(
				id,
				`<marker id="${id}" markerWidth="10" markerHeight="10" refX="${kind === "arrow" ? ref : end === "end" ? 9 : 1}" refY="5" orient="auto" markerUnits="strokeWidth">${shape}</marker>`,
			);
		}
		return id;
	}

	/** Add what moves to an edge already drawn as `out[first…]`: marching
	 * dashes for `animation`, and a dot that travels it on its `step`. */
	private animateEdge(
		edge: FlowEdge,
		pen: EdgePen,
		out: string[],
		first: number,
	): void {
		if (!edge.animation && edge.step === undefined) return;
		const paths: string[] = [];
		for (let i = first; i < out.length; i++) {
			const el = out[i] as string;
			const d = /^<path d="([^"]*)"/.exec(el)?.[1];
			const line =
				/^<line x1="([^"]*)" y1="([^"]*)" x2="([^"]*)" y2="([^"]*)"/.exec(el);
			if (d) paths.push(d);
			else if (line)
				paths.push(`M ${line[1]} ${line[2]} L ${line[3]} ${line[4]}`);
			else continue;
			if (!edge.animation) continue;
			const tag = d ? "path" : "line";
			const period = edge.kind === "dotted" ? 5 : 14;
			const child = `<animate attributeName="stroke-dashoffset" from="${period}" to="0" dur="${ANIMATION_SECONDS[edge.animation]}s" repeatCount="indefinite"/>`;
			out[i] = `${el.slice(0, -2)}>${child}</${tag}>`;
		}
		if (edge.step === undefined || paths.length === 0) return;
		const total = Math.max(
			...this.ast.edges.map((e) => e.step ?? 0),
			edge.step,
		);
		const from = (edge.step - 1) / total;
		const to = edge.step / total;
		const dur = `${total * STEP_SECONDS}s`;
		// Shown only during its own step of the cycle.
		const shown =
			total === 1
				? ""
				: from === 0
					? `<animate attributeName="opacity" values="1;0" keyTimes="0;${to}" calcMode="discrete" dur="${dur}" repeatCount="indefinite"/>`
					: to === 1
						? `<animate attributeName="opacity" values="0;1" keyTimes="0;${from}" calcMode="discrete" dur="${dur}" repeatCount="indefinite"/>`
						: `<animate attributeName="opacity" values="0;1;0" keyTimes="0;${from};${to}" calcMode="discrete" dur="${dur}" repeatCount="indefinite"/>`;
		out.push(
			`<circle r="3.5" fill="${pen.stroke}"><animateMotion path="${paths.join(" ")}" dur="${dur}" keyPoints="0;0;1;1" keyTimes="0;${from};${to};1" calcMode="linear" repeatCount="indefinite"/>${shown}</circle>`,
		);
	}

	/** Per-shape height. Diamonds taper to roughly square so the rotated-rect
	 * outline reads as a diamond; cylinders get extra height for the top/bottom
	 * ellipses; circles match the shape width. Everything else uses the
	 * default. */
	private shapeHeight(node: FlowNode): number {
		switch (node.shape) {
			case "diamond":
				return Math.max(
					DIAMOND_HEIGHT_MIN,
					Math.min(
						DIAMOND_HEIGHT_MAX,
						this.shapeWidth(node) * DIAMOND_HEIGHT_RATIO,
					),
				);
			case "cylinder":
				return CYLINDER_HEIGHT;
			case "circle":
			case "double-circle":
				return this.shapeWidth(node);
			default:
				return NODE_HEIGHT;
		}
	}

	/** Draw a node, inside its link when a `click` gives it one. */
	private renderNode(p: Placement, out: string[]): void {
		const node = p.node.node;
		if (!node) return;
		if (!node.click) {
			this.drawNode(p, node, out);
			return;
		}
		const parts: string[] = [];
		this.drawNode(p, node, parts);
		out.push(wrapClick(node.click, parts));
	}

	private drawNode(p: Placement, node: FlowNode, out: string[]): void {
		const x = p.x;
		const y = p.y;
		const w = p.node.width;
		const h = p.node.height;
		const cx = p.cx;
		const cy = p.cy;
		const look = shapeLook(this.ast, node);
		const stroke = look.stroke;
		const fill = look.fill;
		const sw = look.strokeWidth;
		const extra = look.extra;
		const lines = this.linesOf(node);

		if (node.image || node.icon) {
			this.renderMedia(node, p, look.text, out);
			return;
		}

		switch (node.shape) {
			case "rect":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			case "round":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ry="8" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			case "stadium":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			case "subroutine":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
					`<line x1="${x + 6}" y1="${y}" x2="${x + 6}" y2="${y + h}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
					`<line x1="${x + w - 6}" y1="${y}" x2="${x + w - 6}" y2="${y + h}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			case "cylinder": {
				const ry = CYLINDER_ELLIPSE_RY;
				// Outer outline: top ellipse → right side → bottom ellipse → left side.
				// `C` cubic curves give a fuller, more elliptical top/bottom than
				// the previous `Q` quadratics, so the cylinder reads clearly as a
				// database shape rather than a rounded rect.
				const path = [
					`M ${x} ${y + ry}`,
					`C ${x} ${y - ry * 0.55}, ${x + w} ${y - ry * 0.55}, ${x + w} ${y + ry}`,
					`L ${x + w} ${y + h - ry}`,
					`C ${x + w} ${y + h + ry * 0.55}, ${x} ${y + h + ry * 0.55}, ${x} ${y + h - ry}`,
					`Z`,
				].join(" ");
				// Horizon line: front face of the top ellipse, mirrors the top
				// outline so the cylinder has a clear cap.
				const horizon = [
					`M ${x} ${y + ry}`,
					`C ${x} ${y + ry * 2.55}, ${x + w} ${y + ry * 2.55}, ${x + w} ${y + ry}`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
					`<path d="${horizon}" fill="none" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "circle": {
				const r = Math.max(w, h) / 2;
				out.push(
					`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "double-circle": {
				const r = Math.max(w, h) / 2;
				out.push(
					`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
					`<circle cx="${cx}" cy="${cy}" r="${r - 5}" fill="none" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "asymmetric": {
				// Flag-shape rectangle with a chevron pointing into the left edge.
				const chevron = 12;
				const path = [
					`M ${x + chevron} ${y}`,
					`L ${x + w} ${y}`,
					`L ${x + w} ${y + h}`,
					`L ${x + chevron} ${y + h}`,
					`L ${x} ${cy}`,
					`Z`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "diamond": {
				const path = [
					`M ${cx} ${y}`,
					`L ${x + w} ${cy}`,
					`L ${cx} ${y + h}`,
					`L ${x} ${cy}`,
					`Z`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "hexagon": {
				const ix = 10;
				const path = [
					`M ${x + ix} ${y}`,
					`L ${x + w - ix} ${y}`,
					`L ${x + w} ${cy}`,
					`L ${x + w - ix} ${y + h}`,
					`L ${x + ix} ${y + h}`,
					`L ${x} ${cy}`,
					`Z`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "parallelogram": {
				const skew = 12;
				const path = [
					`M ${x + skew} ${y}`,
					`L ${x + w} ${y}`,
					`L ${x + w - skew} ${y + h}`,
					`L ${x} ${y + h}`,
					`Z`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "parallelogram-alt": {
				const skew = 12;
				const path = [
					`M ${x} ${y}`,
					`L ${x + w - skew} ${y}`,
					`L ${x + w} ${y + h}`,
					`L ${x + skew} ${y + h}`,
					`Z`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "trapezoid": {
				const skew = 12;
				const path = [
					`M ${x + skew} ${y}`,
					`L ${x + w - skew} ${y}`,
					`L ${x + w} ${y + h}`,
					`L ${x} ${y + h}`,
					`Z`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "trapezoid-alt": {
				const skew = 12;
				const path = [
					`M ${x} ${y}`,
					`L ${x + w} ${y}`,
					`L ${x + w - skew} ${y + h}`,
					`L ${x + skew} ${y + h}`,
					`Z`,
				].join(" ");
				out.push(
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			}
			case "ellipse":
				out.push(
					`<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				);
				break;
			default: {
				// Every shape with no bracket form, by its Mermaid name.
				const shape = node.shape as MermaidShape;
				const box = { x, y, width: w, height: h };
				out.push(
					...renderShape(shape, box, { fill, stroke, strokeWidth: sw, extra }),
				);
				if (shapeHidesLabel(shape)) return;
				const at = shapeLabelCenter(shape, box);
				out.push(renderLines(lines, at.cx, at.cy, look.text));
				return;
			}
		}
		// Cylinder text sits between the horizon line and the bottom ellipse,
		// not at the bounding-rect center — otherwise it appears too close to
		// the top cap.
		const textYOffset =
			node.shape === "cylinder" ? CYLINDER_ELLIPSE_RY * 0.6 : 0;
		out.push(renderLines(lines, cx, cy + textYOffset, look.text));
	}

	/** An image or icon node: the picture, with its label above or below.
	 * There is no icon font to draw an icon from, so an icon is its frame
	 * with the icon's name inside. */
	private renderMedia(
		node: FlowNode,
		p: Placement,
		textAttrs: string,
		out: string[],
	): void {
		const lines = this.linesOf(node);
		const labelled = Boolean(node.label);
		const labelH = labelled ? linesHeight(lines) + MEDIA_LABEL_GAP : 0;
		const above = (node.image?.pos ?? node.icon?.pos) === "t";
		const top = above ? p.y + labelH : p.y;
		const side = p.node.height - labelH;
		if (node.image) {
			const width = node.image.w ?? side;
			const fit = node.image.constraint === "on" ? "xMidYMid meet" : "none";
			out.push(
				`<image href="${svgEsc(safeUrl(node.image.src))}" x="${p.cx - width / 2}" y="${top}" width="${width}" height="${side}" preserveAspectRatio="${fit}"/>`,
			);
		} else if (node.icon) {
			const left = p.cx - side / 2;
			const form = node.icon.form;
			const frame = `fill="none" stroke="${COLOR_EDGE}" stroke-width="1"`;
			if (form === "circle") {
				out.push(
					`<circle cx="${p.cx}" cy="${top + side / 2}" r="${side / 2}" ${frame}/>`,
				);
			} else if (form) {
				const r = form === "rounded" ? 8 : 0;
				out.push(
					`<rect x="${left}" y="${top}" width="${side}" height="${side}" rx="${r}" ry="${r}" ${frame}/>`,
				);
			}
			const name = node.icon.name.replace(/^[a-z]+:(fa-)?/, "");
			out.push(
				`<text x="${p.cx}" y="${top + side / 2 + 4}" text-anchor="middle" font-size="${FONT_SIZE_LABEL}" fill="${COLOR_LABEL}">${svgEsc(name)}</text>`,
			);
		}
		if (!labelled) return;
		const labelCy = above
			? p.y + (labelH - MEDIA_LABEL_GAP) / 2
			: p.y + p.node.height - (labelH - MEDIA_LABEL_GAP) / 2;
		out.push(renderLines(lines, p.cx, labelCy, textAttrs));
	}
}

/** The link literal for an edge: its stroke, its length, and the markers
 * at its ends. */
function arrowLiteral(edge: FlowEdge): string {
	const length = Math.max(1, edge.length ?? 1);
	const sign = (marker: FlowMarker, arrow: string): string =>
		marker === "arrow"
			? arrow
			: marker === "circle"
				? "o"
				: marker === "cross"
					? "x"
					: "";
	const end: FlowMarker =
		edge.endMarker ??
		(edge.kind === "line" || edge.kind === "invisible" ? "none" : "arrow");
	const head = sign(end, ">");
	const tail = sign(edge.startMarker ?? "none", "<");
	switch (edge.kind) {
		case "invisible":
			return "~".repeat(length + 2);
		case "dotted":
			return `${tail}-${".".repeat(length)}-${head}`;
		case "thick":
			return `${tail}${"=".repeat(length + 1)}${head || "="}`;
		default:
			return `${tail}${"-".repeat(length + 1)}${head || "-"}`;
	}
}
