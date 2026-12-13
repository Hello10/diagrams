import {
	type RoutedEdge,
	type RoutedLabel,
	type RouteOptions,
	roundedPath,
} from "../../edgeRouter.ts";
import {
	labelRect,
	type Pt,
	type Rect,
	segmentIntersectsRect,
} from "../../geometry.ts";
import type { Placement } from "../../layout.ts";
import { clamp } from "../../numbers.ts";
import {
	type Frame,
	frameOf,
	isHorizontal,
	mapPath,
} from "../../orientation.ts";
import {
	buildContainmentMap,
	computeLcaPhantom,
	ROOT_SCOPE,
} from "../../scope.ts";
import {
	COMPOUND_HEADER,
	type ScopeEdge,
	type ScopeLayout,
	type ScopeLink,
	type ScopeNode,
	ScopedRenderer,
} from "../../ScopedRenderer.ts";
import {
	COLOR_PRIMARY,
	COLOR_LINE,
	COLOR_EDGE_THICK,
	COLOR_LABEL,
	COLOR_MAIN_BKG,
	FONT_SIZE_LABEL,
	PADDING_OUTER,
	STROKE_EMPHASIZED,
} from "../../style.ts";
import {
	lineLook,
	safeUrl,
	shapeLook,
	stylesOf,
	wrapClick,
	joinStyles,
} from "../../styling.ts";
import {
	edgeLabel,
	endMarker,
	estimateTextWidth,
	markerHeads,
	renderCompoundFrame,
	renderTitle,
	svgEsc,
	type TextAnchor,
} from "../../svg.ts";
import {
	LABEL_LINE_HEIGHT,
	labelLines,
	linesHeight,
	linesWidth,
	plainLabel,
	renderLines,
	titleFrontMatter,
	type TextLine,
	encodeText,
	accessibilitySource,
} from "../../text.ts";
import { BRACKETS } from "./FlowchartParser.ts";
import {
	CYLINDER_CAP_RY,
	renderShape,
	shapeHidesLabel,
	shapeLabelCenter,
	shapeSize,
} from "./flowchartShapes.ts";
import type {
	FlowchartAST,
	FlowDirection,
	FlowEdge,
	FlowPlace,
	FlowMarker,
	FlowNode,
	FlowShape,
	FlowSubgraph,
} from "./flowchartTypes.ts";

// ─── Layout constants (diagram-specific) ────────────────────────────────────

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

/** Between one cell and the next, where a scope's author placed what is
 * in it. */
const CELL_GAP = 40;
const RANK_GAP_Y = 56;
/** Room a sideways rank gap leaves around the longest label lying in it. */
const RANK_LABEL_PAD = 28;
const NODE_GAP_X = 32;

/** Padding between a compound subgraph's header and the inner layout. */
const COMPOUND_TOP_INNER_PAD = 12;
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

interface LayoutNode extends ScopeNode<LayoutNode, FlowEdge> {
	kind: "node" | "virtual" | "compound";
	/** Set when `kind === "node"`. */
	node?: FlowNode;
	/** Compound label (the subgraph's display name). */
	label?: string;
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
	/** The label's colour, when a style gives the edge one. */
	labelFill: string | undefined;
}

/** Where an edge runs and where its label sits, before any of it is
 * written as SVG. */
interface EdgeGeometry {
	/** Path data for each stretch of the line, in order from the source.
	 * An edge between scopes is broken where it passes behind a title. */
	runs: string[];
	label?: { x: number; y: number; text: string; anchor: TextAnchor };
}

/** How each shape with a bracket form is written, from the table the
 * parser reads them by. */
const BRACKET_LITERALS = new Map<FlowShape, [string, string]>(
	BRACKETS.flatMap(({ open, close }) =>
		close.map(([closer, shape]): [FlowShape, [string, string]] => [
			shape,
			[open, closer],
		]),
	),
);

/** An edge worked out in a frame's flow space, as it lies on the screen:
 * its line turned with the frame, and its label put beside the line where
 * the line now runs. */
function turnGeometry(geometry: EdgeGeometry, frame: Frame): EdgeGeometry {
	if (frame.dir === "TB") return geometry;
	const runs = geometry.runs.map((d) =>
		mapPath(d, (x, y) => frame.toScreen(x, y)),
	);
	const label = geometry.label;
	if (!label) return { runs };
	const [x, y] = frame.toScreen(label.x, label.y);
	if (frame.dir === "BT") {
		// Still beside the line; the text hangs below its point now.
		return { runs, label: { ...label, x, y: y + 9 } };
	}
	// The line is level: a label that was to its right goes below it, and
	// it ends where the line reaches what it enters.
	return {
		runs,
		label: {
			...label,
			x,
			y: y + (label.anchor === "start" ? 9 : 0),
			anchor: frame.dir === "LR" ? "end" : "start",
		},
	};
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
			const node: FlowNode = { id: sg.id, shape: "rect" };
			if (sg.label !== undefined) node.label = sg.label;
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
	return `"${encodeText(label)}"`;
}

// ─── Edge rendering ──────────────────────────────────────────────────────────

// ─── Class entry point ──────────────────────────────────────────────────────

export class FlowchartRenderer extends ScopedRenderer<
	FlowchartAST,
	LayoutNode,
	FlowEdge
> {
	/** Map from any node-or-subgraph id to its enclosing scope id (parent
	 * subgraph id, or `ROOT_SCOPE`). */
	protected readonly containing: Map<string, string>;
	protected readonly padding = {
		side: COMPOUND_SIDE_PAD,
		top: COMPOUND_TOP_INNER_PAD,
		bottom: COMPOUND_BOTTOM_PAD,
	};
	/** Channel x, in root coordinates, for each cross-scope edge that climbs. */
	private readonly crossBackChannels = new Map<FlowEdge, number>();
	/** Cross-scope edges drawn as half of a two-way pair, with the x the
	 * pair shares. */
	private readonly crossTwins = new Map<FlowEdge, number>();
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
	protected readonly layout: ScopeLayout<LayoutNode, FlowEdge>;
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
		this.partition(ast.edges);
		// The later edge of a two-way pair climbs back: it enters nothing
		// from above.
		this.enterTops(
			this.crossScopeEdges.filter(
				(e, i) =>
					!this.crossScopeEdges.some(
						(o, j) => j < i && o.from === e.to && o.to === e.from,
					),
			),
		);
		this.layout = this.layoutScope(ROOT_SCOPE);
		// Cross-scope edges that climb get a channel each, beside the
		// diagram, and the canvas grows to hold them and their labels.
		for (const e of this.crossScopeEdges) {
			// In a scope its author placed, an edge takes no channel.
			const shared = computeLcaPhantom(e.from, e.to, this.containing);
			if (shared && this.isPlaced(shared.scope)) continue;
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

	protected ownDirection(scope: string): FlowDirection | undefined {
		return scope === ROOT_SCOPE
			? this.ast.direction
			: this.ast.subgraphs.find((sg) => sg.id === scope)?.direction;
	}

	protected link(e: FlowEdge): ScopeLink {
		return {
			from: e.from,
			to: e.to,
			label: this.edgeText(e),
			minLength: e.length,
		};
	}

	/** A placement in the flow space of the cross-scope edge in hand. */
	private flowPlaced(id: string): Placement<LayoutNode> | undefined {
		return this.placedIn(this.crossFrame, id);
	}

	protected override renderDefs(): string {
		return [...this.markers.values()].join("");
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
		this.renderCompoundBackgrounds(inner);
		// Edges in every scope, the innermost scopes first.
		this.renderScopeEdges(inner);
		// Cross-scope edges (one scope's inside connecting to another scope).
		this.renderCrossScopeEdges(inner);
		// Foreground nodes (real shape rendering).
		this.renderLayoutNodes(inner);

		return [
			`<g transform="translate(${PADDING_OUTER + this.margin.left}, ${topOffset})">`,
			...inner,
			`</g>`,
		].join("\n");
	}

	toPlaintext(): string {
		const ast = this.source;
		// A title is front matter, the only place a flowchart takes one from.
		const lines: string[] = [
			...(ast.title ? titleFrontMatter(ast.title) : []),
			`flowchart ${ast.direction}`,
		];
		lines.push(...accessibilitySource(ast));

		const memberOf = new Map<string, string>();
		for (const sg of ast.subgraphs) {
			for (const c of sg.children) memberOf.set(c, sg.id);
		}
		const subgraphs = new Map(ast.subgraphs.map((sg) => [sg.id, sg]));
		const nodes = new Map(ast.nodes.map((n) => [n.id, n]));
		const emittedNodes = new Set<string>();
		/** Edges in the order written, which is what `linkStyle` counts. */
		const emittedEdges: FlowEdge[] = [];

		/** `at`, `width` and `height`, as the entries of an `@{ … }`. */
		const placeProps = (place: FlowPlace | undefined): string[] =>
			place
				? [
						`at: ${place.col},${place.row}`,
						...(place.width === undefined ? [] : [`width: ${place.width}`]),
						...(place.height === undefined ? [] : [`height: ${place.height}`]),
					]
				: [];
		const nodeDecl = (node: FlowNode): string => {
			const place = placeProps(node.place);
			const placed = place.length > 0 ? `@{ ${place.join(", ")} }` : "";
			const text = labelSource(
				node.label ?? node.id,
				node.labelType === "markdown",
			);
			if (node.icon || node.image) {
				const props: string[] = [];
				if (node.icon) {
					props.push(`icon: "${node.icon.name}"`);
					if (node.icon.form) props.push(`form: "${node.icon.form}"`);
					if (node.icon.h !== undefined) props.push(`height: ${node.icon.h}`);
				}
				if (node.image) {
					props.push(`img: "${node.image.src}"`);
					if (node.image.w !== undefined) props.push(`width: ${node.image.w}`);
					if (node.image.h !== undefined) props.push(`height: ${node.image.h}`);
					if (node.image.constraint) {
						props.push(`constraint: "${node.image.constraint}"`);
					}
				}
				const pos = node.icon?.pos ?? node.image?.pos;
				if (pos) props.push(`pos: "${pos}"`);
				if (node.label) props.push(`label: ${quoted(node)}`);
				props.push(...place);
				return `${node.id}@{ ${props.join(", ")} }`;
			}
			const literal = BRACKET_LITERALS.get(node.shape);
			if (literal) {
				// A plain box with no text of its own is just its id.
				if (node.shape === "rect" && node.label === undefined) {
					return `${node.id}${placed}`;
				}
				return `${node.id}${literal[0]}${text}${literal[1]}${placed}`;
			}
			return `${node.id}@{ ${[`shape: ${node.shape}`, `label: ${quoted(node)}`, ...place].join(", ")} }`;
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
			if (sg.place) {
				lines.push(`  ${sg.id}@{ ${placeProps(sg.place).join(", ")} }`);
			}
		}
		for (const [name, styles] of Object.entries(ast.classDefs ?? {})) {
			lines.push(`  classDef ${name} ${joinStyles(styles)}`);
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
					lines.push(`  style ${target.id} ${joinStyles(target.styles)}`);
				}
			} else if (target.styles?.length) {
				lines.push(`  style ${target.id} ${joinStyles(target.styles)}`);
			}
		}
		if (ast.defaultLinkStyle || ast.defaultInterpolate) {
			const curve = ast.defaultInterpolate
				? ` interpolate ${ast.defaultInterpolate}`
				: "";
			const styles = ast.defaultLinkStyle
				? ` ${joinStyles(ast.defaultLinkStyle)}`
				: "";
			lines.push(`  linkStyle default${curve}${styles}`);
		}
		emittedEdges.forEach((e, index) => {
			if (e.styles?.length) {
				lines.push(`  linkStyle ${index} ${joinStyles(e.styles)}`);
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

	// ─── What the shared layout asks for ─────────────────────────────────────

	/** A scope's nodes, then its subgraphs, each of those laid out first
	 * and taking part as one sized box. */
	protected scopeNodes(scope: string, horizontal: boolean): LayoutNode[] {
		const nodes: LayoutNode[] = [];
		for (const n of this.ast.nodes) {
			if ((this.containing.get(n.id) ?? ROOT_SCOPE) !== scope) continue;
			const size = this.nodeSize(n, horizontal);
			nodes.push({
				id: n.id,
				kind: "node",
				width: size.width,
				height: size.height,
				node: n,
			});
		}
		for (const sg of this.ast.subgraphs) {
			if ((this.containing.get(sg.id) ?? ROOT_SCOPE) !== scope) continue;
			const innerLayout = this.layoutScope(sg.id);
			const label = plainLabel(sg.label ?? sg.id, sg.labelType);
			const labelRoom =
				Math.ceil(estimateTextWidth(label)) + COMPOUND_SIDE_PAD * 2;
			const size = this.compoundSize(sg.id, innerLayout, labelRoom);
			nodes.push({
				id: sg.id,
				kind: "compound",
				width: size.width,
				height: size.height,
				innerLayout,
				label,
			});
		}
		return nodes;
	}

	/** Where the author put a node or subgraph, when they did. */
	private placeOf(id: string): FlowPlace | undefined {
		return (
			this.ast.nodes.find((n) => n.id === id) ??
			this.ast.subgraphs.find((sg) => sg.id === id)
		)?.place;
	}

	/**
	 * A scope whose author placed what is in it is not laid out: each
	 * thing goes in the cells it was given. Every cell is one size, the
	 * least that holds the largest thing in the cells it covers, and
	 * between two cells is a gap, where the edges run.
	 */
	protected override layoutScope(
		scope: string,
	): ScopeLayout<LayoutNode, FlowEdge> {
		if (!this.isPlaced(scope)) return super.layoutScope(scope);

		const nodes = this.scopeNodes(scope, false);
		const span = (n: LayoutNode) => {
			const place = this.placeOf(n.id);
			return {
				col: place?.col ?? 0,
				row: place?.row ?? 0,
				width: place?.width ?? 1,
				height: place?.height ?? 1,
			};
		};
		let cellWidth = 0;
		let cellHeight = 0;
		for (const n of nodes) {
			const s = span(n);
			cellWidth = Math.max(
				cellWidth,
				(n.width + CELL_GAP) / s.width - CELL_GAP,
			);
			cellHeight = Math.max(
				cellHeight,
				(n.height + CELL_GAP) / s.height - CELL_GAP,
			);
		}
		cellWidth = Math.ceil(cellWidth);
		cellHeight = Math.ceil(cellHeight);
		const left = Math.min(...nodes.map((n) => span(n).col));
		const top = Math.min(...nodes.map((n) => span(n).row));

		const placements = new Map<string, Placement<LayoutNode>>();
		for (const n of nodes) {
			const s = span(n);
			// A node fills its cells. A subgraph is as large as what it holds.
			if (n.kind === "node") {
				n.width = s.width * (cellWidth + CELL_GAP) - CELL_GAP;
				n.height = s.height * (cellHeight + CELL_GAP) - CELL_GAP;
			}
			const x = (s.col - left) * (cellWidth + CELL_GAP);
			const y = (s.row - top) * (cellHeight + CELL_GAP);
			placements.set(n.id, {
				node: n,
				x,
				y,
				cx: x + n.width / 2,
				cy: y + n.height / 2,
			});
		}

		const edges: ScopeEdge<FlowEdge>[] = (
			this.edgesByScope.get(scope) ?? []
		).map((original) => ({ ...this.link(original), isBack: false, original }));
		const boxes = [...placements.values()].map((p) => ({
			id: p.node.id,
			rect: { x: p.x, y: p.y, w: p.node.width, h: p.node.height },
		}));
		const routed: RoutedEdge[] = [];
		edges.forEach((edge, index) => {
			const from = boxes.find((box) => box.id === edge.from);
			const to = boxes.find((box) => box.id === edge.to);
			if (!from || !to || from === to) return;
			const points = placedRoute(
				from.rect,
				to.rect,
				boxes
					.filter((box) => box !== from && box !== to)
					.map((box) => box.rect),
			);
			routed.push({
				key: String(index),
				kind: points.length === 2 ? "straight" : "jog",
				d: roundedPath(points, 6),
				label: edge.label ? placedLabel(points, edge.label) : undefined,
			});
		});

		let width = Math.max(0, ...boxes.map((box) => box.rect.x + box.rect.w));
		const height = Math.max(0, ...boxes.map((box) => box.rect.y + box.rect.h));
		for (const route of routed) {
			if (!route.label) continue;
			const rect = labelRect(
				route.label.text,
				route.label.x,
				route.label.y,
				route.label.anchor,
			);
			width = Math.max(width, rect.x + rect.w);
		}
		return { placements, edges, routed, width, height };
	}

	protected gaps(): { rank: number; node: number; label: number } {
		return { rank: RANK_GAP_Y, node: NODE_GAP_X, label: RANK_LABEL_PAD };
	}

	/** Lane is the tiebreaker; for tied lanes the stable sort preserves the
	 * rank's current order across sweeps. */
	protected override rankOrder(
		scope: string,
		nodes: LayoutNode[],
		edges: ScopeEdge<FlowEdge>[],
	): (a: LayoutNode, b: LayoutNode) => number {
		const lanes = this.computeLanes(
			nodes,
			edges,
			this.edgesByScope.get(scope) ?? [],
		);
		return (a, b) => (lanes.get(a.id) ?? 0) - (lanes.get(b.id) ?? 0);
	}

	/** A fork is one arrow that branches: its edges share a fork key, and
	 * it carries its label once, on its first edge. An edge that runs back
	 * up is no part of its fork. */
	protected override routeScope(
		scope: string,
		layout: ScopeLayout<LayoutNode, FlowEdge>,
		horizontal: boolean,
	): void {
		const labelled = new Set<string>();
		for (const e of layout.edges) {
			if (e.phantom || e.original.fork === undefined || e.isBack) continue;
			e.fork = String(e.original.fork);
			const key = `${e.from}\n${e.fork}`;
			if (labelled.has(key)) e.label = undefined;
			labelled.add(key);
		}
		super.routeScope(scope, layout, horizontal);
	}

	/** Sources and targets are projected onto diamond and cylinder
	 * outlines. */
	protected override routeOptions(
		placements: Map<string, Placement<LayoutNode>>,
		horizontal: boolean,
	): RouteOptions {
		return {
			anchor: (node, role, aimX) => {
				const shape = placements.get(node.id)?.node.node?.shape;
				if (shape === "diam") {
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
				if (shape === "cyl" && !horizontal) {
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
		};
	}

	// ─── Rendering ───────────────────────────────────────────────────────────

	/** A subgraph's rectangle and header. */
	protected renderCompound(p: Placement<LayoutNode>): string[] {
		const subgraph = this.ast.subgraphs.find((sg) => sg.id === p.node.id);
		// The `default` class is for nodes; a subgraph takes only the
		// classes and styles it is given.
		const styles = subgraph
			? stylesOf(this.ast.classDefs, subgraph, false)
			: [];
		const look =
			styles.length > 0
				? shapeLook(styles, {
						fill: COLOR_MAIN_BKG,
						stroke: COLOR_PRIMARY,
						strokeWidth: STROKE_EMPHASIZED,
					})
				: undefined;
		return [
			renderCompoundFrame({
				x: p.x,
				y: p.y,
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
		];
	}

	/** The edges of every scope, each scope's after those of the scopes
	 * inside it. */
	private renderScopeEdges(out: string[]): void {
		for (const { edge, d, label } of this.routes("innerFirst")) {
			out.push(...this.drawEdge(edge.original, { runs: [d], label }));
		}
	}

	/** Cross-scope edges — those whose endpoints live in different scopes.
	 * Looked up via `findPlacement` so we can anchor on the actual nested
	 * positions and draw a single path that crosses any compound boundaries. */
	private renderCrossScopeEdges(out: string[]): void {
		for (const e of this.crossScopeEdges) {
			if (e.stroke === "invisible") continue;
			const placed = this.placedCrossGeometry(e);
			if (placed) {
				out.push(...this.drawEdge(e, placed));
				continue;
			}
			this.crossFrame = this.frameFor(e);
			const geometry = this.crossScopeGeometry(e);
			if (!geometry) continue;
			out.push(...this.drawEdge(e, turnGeometry(geometry, this.crossFrame)));
		}
	}

	/** An edge between scopes, when the innermost scope that holds both
	 * its ends is one its author placed: joined as two placed boxes are,
	 * around every other node. Undefined in a scope that is laid out. */
	private placedCrossGeometry(edge: FlowEdge): EdgeGeometry | undefined {
		const shared = computeLcaPhantom(edge.from, edge.to, this.containing);
		if (!shared || !this.isPlaced(shared.scope)) return undefined;
		const rect = (p: Placement<LayoutNode>): Rect => ({
			x: p.x,
			y: p.y,
			w: p.node.width,
			h: p.node.height,
		});
		const from = this.findPlacement(edge.from);
		const to = this.findPlacement(edge.to);
		if (!from || !to) return undefined;
		const points = placedRoute(
			rect(from),
			rect(to),
			[...this.boxes()]
				.filter(
					(p) =>
						p.node.kind === "node" &&
						p.node.id !== edge.from &&
						p.node.id !== edge.to,
				)
				.map(rect),
		);
		const text = this.edgeText(edge);
		return {
			runs: [roundedPath(points, 6)],
			label: text ? placedLabel(points, text) : undefined,
		};
	}

	/** True for a scope whose author placed what is in it. */
	private isPlaced(scope: string): boolean {
		return [...this.ast.nodes, ...this.ast.subgraphs].some(
			(each) =>
				each.place && (this.containing.get(each.id) ?? ROOT_SCOPE) === scope,
		);
	}

	/** An edge as SVG: each stretch of its line, a marker at either end,
	 * its label, and whatever moves along it. */
	private drawEdge(edge: FlowEdge, geometry: EdgeGeometry): string[] {
		const pen = this.edgePen(edge);
		if (pen.hidden) return [];
		const marching = edge.animation
			? `<animate attributeName="stroke-dashoffset" from="${edge.stroke === "dotted" ? 5 : 14}" to="0" dur="${ANIMATION_SECONDS[edge.animation]}s" repeatCount="indefinite"/>`
			: "";
		const last = geometry.runs.length - 1;
		const out = geometry.runs.map((d, i) => {
			const attrs = `d="${d}" fill="none" stroke="${pen.stroke}" stroke-width="${pen.strokeWidth}"${pen.dashAttr}${i === 0 ? pen.markerStart : ""}${i === last ? pen.markerEnd : ""}`;
			return marching
				? `<path ${attrs}>${marching}</path>`
				: `<path ${attrs}/>`;
		});
		const dot = this.stepDot(edge, pen, geometry.runs);
		if (dot) out.push(dot);
		const label = geometry.label;
		if (label) {
			out.push(
				edgeLabel(label.x, label.y, label.text, label.anchor, pen.labelFill),
			);
		}
		return out;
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
	private crossScopeGeometry(orig: FlowEdge): EdgeGeometry | undefined {
		const fromP = this.flowPlaced(orig.from);
		const toP = this.flowPlaced(orig.to);
		if (!fromP || !toP) return undefined;
		const text = this.edgeText(orig);
		/** The edge's geometry, with its label at a point if it has one. */
		const edge = (
			runs: string[],
			x: number,
			y: number,
			anchor: TextAnchor = "start",
		): EdgeGeometry =>
			text ? { runs, label: { x, y, text, anchor } } : { runs };

		const twinX = this.crossTwins.get(orig);
		if (twinX !== undefined) {
			// Down on the right, up on the left, so the pair reads clockwise.
			const goingDown = toP.y >= fromP.y + fromP.node.height;
			const x = twinX + (goingDown ? CROSS_TWIN_OFFSET : -CROSS_TWIN_OFFSET);
			const y1 = goingDown ? fromP.y + fromP.node.height : fromP.y;
			const y2 = goingDown ? toP.y : toP.y + toP.node.height;
			const runs = this.verticalRun(
				x,
				y1,
				y2,
				this.headerBands(orig.from, orig.to),
			);
			const lower = goingDown ? orig.to : orig.from;
			const labelY = this.enclosingTop(lower) - CROSS_LABEL_GAP;
			return goingDown
				? edge(runs, x + EDGE_LABEL_OFFSET, labelY)
				: edge(runs, x - EDGE_LABEL_OFFSET, labelY, "end");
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
				return edge(
					[overPath],
					channelX + EDGE_LABEL_OFFSET,
					(startY + overY) / 2 + 4,
				);
			}
			const path = [
				...start,
				`Q ${channelX} ${startY} ${channelX} ${startY - r}`,
				`L ${channelX} ${endY + r}`,
				`Q ${channelX} ${endY} ${channelX - r} ${endY}`,
				`L ${endX} ${endY}`,
			].join(" ");
			return edge(
				[path],
				channelX + EDGE_LABEL_OFFSET,
				(startY + endY) / 2 + 4,
			);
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
		const jogY = clamp(preferredJogY, minJogY, maxJogY);

		let runs: string[];
		if (Math.abs(sx - ex) < 1) {
			runs = this.verticalRun(sx, sy, ey, this.headerBands(orig.from, orig.to));
		} else {
			const r = 6;
			const dir = ex > sx ? 1 : -1;
			runs = [
				[
					`M ${sx} ${sy}`,
					`L ${sx} ${jogY - r}`,
					`Q ${sx} ${jogY} ${sx + dir * r} ${jogY}`,
					`L ${ex - dir * r} ${jogY}`,
					`Q ${ex} ${jogY} ${ex} ${jogY + r}`,
					`L ${ex} ${ey}`,
				].join(" "),
			];
		}

		// Same source-side descent positioning as in-scope L-shape edges,
		// kept above the box the edge enters.
		const labelY = Math.min(
			jogY + 16,
			this.enclosingTop(orig.to) - CROSS_LABEL_GAP,
		);
		return ex >= sx
			? edge(runs, ex - EDGE_LABEL_OFFSET, labelY, "end")
			: edge(runs, ex + EDGE_LABEL_OFFSET, labelY);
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
		const walk = (
			layout: ScopeLayout<LayoutNode, FlowEdge>,
			ox: number,
			oy: number,
		) => {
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
					const inner = this.innerOrigin(p.node, x, y);
					walk(p.node.innerLayout, inner.x, inner.y);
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
		const crossed = [...this.scopesApart(a, b), ...this.scopesApart(b, a)];
		const bands: HeaderBand[] = [];
		for (const scope of crossed) {
			const placed = this.findPlacement(scope);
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
	 * never runs through a compound's title: the path data of each stretch
	 * that shows, in the order the line is drawn. */
	private verticalRun(
		x: number,
		y1: number,
		y2: number,
		bands: HeaderBand[],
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
		return shown.map(([top, bottom]) => {
			const [start, end] = y2 < y1 ? [bottom, top] : [top, bottom];
			return `M ${x} ${start} L ${x} ${end}`;
		});
	}

	/** Top of the outermost box that holds `id`, or of `id` itself when it
	 * sits at the root. */
	private enclosingTop(id: string): number {
		const outer = this.scopesOf(id).pop() ?? id;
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
		internalEdges: ScopeEdge<FlowEdge>[],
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
		const ry = CYLINDER_CAP_RY;
		const halfW = w / 2;
		const dx = clamp(desiredX - cx, -halfW, halfW);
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
		const dx = clamp(desiredX - cx, -halfW, halfW);
		const t = Math.abs(dx) / halfW; // 0 at center point, 1 at side point
		const cy = topY + halfH;
		const peakY = side === "top" ? topY : topY + h;
		// Linear interpolation between peak (t=0) and side point (t=1).
		const y = peakY + (cy - peakY) * t;
		return { x: cx + dx, y };
	}

	// ─── Node rendering ──────────────────────────────────────────────────────────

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
		return shapeSize(
			node.shape,
			Math.ceil(linesWidth(lines)),
			linesHeight(lines),
		);
	}

	/** An edge's label as the one line of plain text the router places. An
	 * invisible edge has none. */
	private edgeText(edge: FlowEdge): string | undefined {
		if (!edge.label || edge.stroke === "invisible") return undefined;
		return plainLabel(edge.label, edge.labelType) || undefined;
	}

	/** How an edge is drawn: its stroke, dashes, and the markers at its
	 * ends, after `linkStyle`, classes, and `style`. */
	private edgePen(edge: FlowEdge): EdgePen {
		const thick = edge.stroke === "thick";
		const look = lineLook(
			[
				...(this.ast.defaultLinkStyle ?? []),
				...stylesOf(this.ast.classDefs, edge, false),
			],
			{
				stroke: thick ? COLOR_EDGE_THICK : COLOR_LINE,
				strokeWidth: thick ? 2 : 1,
			},
		);
		const dash = look.dashed
			? ""
			: edge.stroke === "dotted"
				? ' stroke-dasharray="2,3"'
				: edge.animation
					? ` stroke-dasharray="${ANIMATION_DASH}"`
					: "";
		const labelFill = look.labelFill;
		return {
			hidden: edge.stroke === "invisible",
			stroke: look.stroke,
			strokeWidth: look.strokeWidth,
			dashAttr: `${dash}${look.extra}`,
			markerStart:
				edge.start === "none"
					? ""
					: ` marker-start="url(#${this.marker(edge.start, "start", look.stroke)})"`,
			markerEnd:
				edge.end === "none"
					? ""
					: ` marker-end="url(#${this.marker(edge.end, "end", look.stroke)})"`,
			labelFill,
		};
	}

	/** The id of the marker for one end of an edge, defining it on first
	 * use. */
	private marker(
		kind: Exclude<FlowMarker, "none">,
		end: "start" | "end",
		color: string,
	): string {
		const id = `flow-${kind}-${end}-${color.replace(/[^a-zA-Z0-9]/g, "")}`;
		if (!this.markers.has(id)) {
			const head =
				kind === "arrow"
					? markerHeads.arrow(color)
					: kind === "circle"
						? markerHeads.dot(color)
						: markerHeads.heavyCross(color);
			this.markers.set(id, endMarker(id, head, end));
		}
		return id;
	}

	/** The dot that travels an edge on its `step` of a step-by-step flow,
	 * shown only during that step of the cycle. */
	private stepDot(
		edge: FlowEdge,
		pen: EdgePen,
		runs: string[],
	): string | undefined {
		if (edge.step === undefined || runs.length === 0) return undefined;
		const total = Math.max(
			...this.ast.edges.map((e) => e.step ?? 0),
			edge.step,
		);
		const from = (edge.step - 1) / total;
		const to = edge.step / total;
		const dur = `${total * STEP_SECONDS}s`;
		const shown =
			total === 1
				? ""
				: from === 0
					? `<animate attributeName="opacity" values="1;0" keyTimes="0;${to}" calcMode="discrete" dur="${dur}" repeatCount="indefinite"/>`
					: to === 1
						? `<animate attributeName="opacity" values="0;1" keyTimes="0;${from}" calcMode="discrete" dur="${dur}" repeatCount="indefinite"/>`
						: `<animate attributeName="opacity" values="0;1;0" keyTimes="0;${from};${to}" calcMode="discrete" dur="${dur}" repeatCount="indefinite"/>`;
		return `<circle r="3.5" fill="${pen.stroke}"><animateMotion path="${runs.join(" ")}" dur="${dur}" keyPoints="0;0;1;1" keyTimes="0;${from};${to};1" calcMode="linear" repeatCount="indefinite"/>${shown}</circle>`;
	}

	/** Draw a node, inside its link when a `click` gives it one. */
	protected renderNode(p: Placement<LayoutNode>): string[] {
		const node = p.node.node;
		if (!node) return [];
		const parts: string[] = [];
		this.drawNode(p, node, parts);
		return node.click ? [wrapClick(node.click, parts)] : parts;
	}

	private drawNode(
		p: Placement<LayoutNode>,
		node: FlowNode,
		out: string[],
	): void {
		const x = p.x;
		const y = p.y;
		const w = p.node.width;
		const h = p.node.height;
		const look = shapeLook(stylesOf(this.ast.classDefs, node));
		const stroke = look.stroke;
		const fill = look.fill;
		const sw = look.strokeWidth;
		const extra = look.extra;
		const lines = this.linesOf(node);

		if (node.image || node.icon) {
			this.renderMedia(node, p, look.text, out);
			return;
		}

		const box = { x, y, width: w, height: h };
		out.push(
			...renderShape(node.shape, box, { fill, stroke, strokeWidth: sw, extra }),
		);
		if (shapeHidesLabel(node.shape)) return;
		const at = shapeLabelCenter(node.shape, box);
		out.push(renderLines(lines, at.cx, at.cy, look.text));
	}

	/** An image or icon node: the picture, with its label above or below.
	 * There is no icon font to draw an icon from, so an icon is its frame
	 * with the icon's name inside. */
	private renderMedia(
		node: FlowNode,
		p: Placement<LayoutNode>,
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
			const frame = `fill="none" stroke="${COLOR_LINE}" stroke-width="1"`;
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
	const sign = (marker: FlowMarker, arrow: string): string =>
		marker === "arrow"
			? arrow
			: marker === "circle"
				? "o"
				: marker === "cross"
					? "x"
					: "";
	const head = sign(edge.end, ">");
	const tail = sign(edge.start, "<");
	switch (edge.stroke) {
		case "invisible":
			return "~".repeat(edge.length + 2);
		case "dotted":
			return `${tail}-${".".repeat(edge.length)}-${head}`;
		case "thick":
			return `${tail}${"=".repeat(edge.length + 1)}${head || "="}`;
		case "normal":
			return `${tail}${"-".repeat(edge.length + 1)}${head || "-"}`;
	}
}

/**
 * The line of an edge between two placed boxes. Two that share a column
 * or a row are joined straight, between the sides that face each other.
 * Any other two are joined with one corner, out of a side of the first
 * and into a side of the second, the way that crosses none of `others`.
 */
function placedRoute(a: Rect, b: Rect, others: Rect[]): Pt[] {
	const right = (rect: Rect) => rect.x + rect.w;
	const bottom = (rect: Rect) => rect.y + rect.h;
	const shared = (
		aStart: number,
		aSize: number,
		bStart: number,
		bSize: number,
	): number | undefined => {
		const low = Math.max(aStart, bStart);
		const high = Math.min(aStart + aSize, bStart + bSize);
		if (high <= low) return undefined;
		// Through the middle of the narrower box when the other faces it
		// there, and otherwise through the middle of what they share.
		const [narrow, wide] =
			aSize <= bSize
				? [aStart + aSize / 2, bStart + bSize / 2]
				: [bStart + bSize / 2, aStart + aSize / 2];
		if (narrow >= low && narrow <= high) return narrow;
		if (wide >= low && wide <= high) return wide;
		return (low + high) / 2;
	};
	const apart = {
		down: bottom(a) <= b.y,
		up: bottom(b) <= a.y,
		right: right(a) <= b.x,
		left: right(b) <= a.x,
	};
	const x = shared(a.x, a.w, b.x, b.w);
	if (x !== undefined && (apart.down || apart.up)) {
		return apart.down
			? [
					{ x, y: bottom(a) },
					{ x, y: b.y },
				]
			: [
					{ x, y: a.y },
					{ x, y: bottom(b) },
				];
	}
	const y = shared(a.y, a.h, b.y, b.h);
	if (y !== undefined && (apart.right || apart.left)) {
		return apart.right
			? [
					{ x: right(a), y },
					{ x: b.x, y },
				]
			: [
					{ x: a.x, y },
					{ x: right(b), y },
				];
	}
	const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
	const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
	// One is on the other: centre to centre.
	if (!(apart.down || apart.up) || !(apart.right || apart.left))
		return [ca, cb];
	const across: Pt[] = [
		{ x: apart.right ? right(a) : a.x, y: ca.y },
		{ x: cb.x, y: ca.y },
		{ x: cb.x, y: apart.down ? b.y : bottom(b) },
	];
	const along: Pt[] = [
		{ x: ca.x, y: apart.down ? bottom(a) : a.y },
		{ x: ca.x, y: cb.y },
		{ x: apart.right ? b.x : right(b), y: cb.y },
	];
	const crosses = (points: Pt[]) =>
		others.some((rect) =>
			points.some((point, index) => {
				const next = points[index + 1];
				return next && segmentIntersectsRect(point, next, rect);
			}),
		);
	return crosses(across) && !crosses(along) ? along : across;
}

/** Where a placed edge's text goes: beside the middle of its longest run. */
function placedLabel(points: Pt[], text: string): RoutedLabel {
	let best: [Pt, Pt] = [points[0] as Pt, points[1] as Pt];
	let longest = -1;
	points.slice(1).forEach((point, index) => {
		const prev = points[index] as Pt;
		const length = Math.hypot(point.x - prev.x, point.y - prev.y);
		if (length > longest) {
			longest = length;
			best = [prev, point];
		}
	});
	const [a, b] = best;
	const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
	return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
		? { x: mid.x, y: mid.y - 6, anchor: "middle", text }
		: { x: mid.x + 7, y: mid.y + 4, anchor: "start", text };
}
