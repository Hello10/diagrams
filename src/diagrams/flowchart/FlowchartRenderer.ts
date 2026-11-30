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
	buildContainmentMap,
	partitionEdgesByScope,
	ROOT_SCOPE,
	type ScopePhantom,
} from "../../scope.ts";
import {
	COLOR_EDGE,
	COLOR_EDGE_THICK,
	FONT_SIZE_LABEL,
	PADDING_OUTER,
} from "../../style.ts";
import {
	arrowMarker,
	edgeLabel,
	estimateTextWidth,
	renderCompoundFrame,
	renderTitle,
	svgEsc,
} from "../../svg.ts";
import type {
	FlowchartAST,
	FlowEdge,
	FlowEdgeKind,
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

const RANK_GAP_Y = 56;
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
	/** Room above the layout for climbing edges that drop into a compound
	 * at the very top. */
	private crossTopRoom = 0;
	/** Climbing cross-scope edges that leave by their source's bottom, with
	 * the y they run along beneath it. */
	private readonly crossUnders = new Map<FlowEdge, number>();
	/** Room below the layout for those runs. */
	private crossBottomRoom = 0;
	/** Per-LCA-scope projection of each cross-scope edge as a phantom between
	 * the immediate-child ancestors. Phantoms feed ranking/ordering only. */
	private readonly phantomsByScope: Map<string, ScopePhantom<FlowEdge>[]>;
	private readonly layout: LayoutResult;
	protected readonly width: number;
	protected readonly height: number;

	constructor(ast: FlowchartAST) {
		super(ast);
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
		// Cross-scope edges that climb get a channel each, right of the
		// diagram, and the canvas widens to hold them and their labels.
		let channelRoom = 0;
		for (const e of this.crossScopeEdges) {
			const from = this.findPlacement(this.layout, e.from, 0, 0);
			const to = this.findPlacement(this.layout, e.to, 0, 0);
			if (!from || !to) continue;
			const twinX = this.crossTwinX(e, from, to);
			if (twinX !== undefined) {
				this.crossTwins.set(e, twinX);
				continue;
			}
			if (to.y >= from.y + from.node.height) continue;
			if (to.node.kind === "compound") {
				this.crossTopRoom = Math.max(this.crossTopRoom, CROSS_TOP_RISE - to.y);
			}
			const offset =
				CROSS_BACK_OFFSET + this.crossBackChannels.size * CROSS_BACK_STEP;
			const channelX = this.layout.width + offset;
			this.crossBackChannels.set(e, channelX);
			const underY = this.crossUnderY(e, from, channelX);
			if (underY !== undefined) {
				this.crossUnders.set(e, underY);
				this.crossBottomRoom = Math.max(
					this.crossBottomRoom,
					underY - this.layout.height,
				);
			}
			const labelRoom = e.label
				? EDGE_LABEL_OFFSET + estimateTextWidth(e.label, FONT_SIZE_LABEL)
				: 0;
			channelRoom = Math.max(channelRoom, offset + labelRoom + 4);
		}
		this.width = this.layout.width + channelRoom + PADDING_OUTER * 2;
		this.height =
			this.layout.height +
			this.topOffset() +
			this.crossBottomRoom +
			PADDING_OUTER;
	}

	protected override topOffset(): number {
		return super.topOffset() + this.crossTopRoom;
	}

	protected override renderDefs(): string {
		return `${arrowMarker("flow-arr")}${arrowMarker("flow-arr-thick", COLOR_EDGE_THICK)}`;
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
			`<g transform="translate(${PADDING_OUTER}, ${topOffset})">`,
			...inner,
			`</g>`,
		].join("\n");
	}

	toPlaintext(): string {
		const ast = this.ast;
		const lines: string[] = [`flowchart ${ast.direction}`];
		if (ast.title) lines.push(`  title ${ast.title}`);
		if (ast.accTitle) lines.push(`  accTitle: ${ast.accTitle}`);
		if (ast.accDescr) lines.push(`  accDescr: ${ast.accDescr}`);

		const memberOf = new Map<string, string>();
		for (const sg of ast.subgraphs) {
			for (const c of sg.children) memberOf.set(c, sg.id);
		}

		const emitted = new Set<string>();

		const nodeDecl = (node: FlowNode): string => {
			const label = node.label ?? node.id;
			return `${node.id}${this.openerFor(node.shape)}${label}${this.closerFor(node.shape)}`;
		};
		const emitNode = (id: string, indent: string): void => {
			if (emitted.has(id)) return;
			const node = ast.nodes.find((n) => n.id === id);
			if (!node) return;
			emitted.add(id);
			lines.push(`${indent}${nodeDecl(node)}`);
		};
		const emitEdge = (e: FlowEdge, indent: string): void => {
			const labelPart = e.label ? `|${e.label}|` : "";
			lines.push(
				`${indent}${e.from} ${this.arrowFor(e.kind)}${labelPart} ${e.to}`,
			);
		};

		for (const sg of ast.subgraphs) {
			const header = sg.label
				? `subgraph ${sg.id}[${sg.label}]`
				: `subgraph ${sg.id}`;
			lines.push(`  ${header}`);
			if (sg.direction) lines.push(`    direction ${sg.direction}`);
			for (const childId of sg.children) emitNode(childId, "    ");
			for (const e of ast.edges) {
				if (memberOf.get(e.from) === sg.id && memberOf.get(e.to) === sg.id) {
					emitEdge(e, "    ");
				}
			}
			lines.push(`  end`);
		}

		for (const node of ast.nodes) {
			if (memberOf.has(node.id)) continue;
			emitNode(node.id, "  ");
		}

		for (const e of ast.edges) {
			const fromSg = memberOf.get(e.from);
			const toSg = memberOf.get(e.to);
			if (fromSg && fromSg === toSg) continue;
			emitEdge(e, "  ");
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

		for (const n of allNodes) {
			if ((this.containing.get(n.id) ?? ROOT_SCOPE) !== scopeId) continue;
			layoutNodes.push({
				id: n.id,
				kind: "node",
				width: this.shapeWidth(n),
				height: this.shapeHeight(n),
				node: n,
			});
		}

		for (const sg of allSubgraphs) {
			if ((this.containing.get(sg.id) ?? ROOT_SCOPE) !== scopeId) continue;
			const innerLayout = this.layoutScope(sg.id, allNodes, allSubgraphs);
			const labelText = sg.label ?? sg.id;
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

		const scopeEdges = this.edgesByScope.get(scopeId) ?? [];
		const internalEdges: InternalEdge[] = scopeEdges.map((e) => ({
			from: e.from,
			to: e.to,
			label: e.label,
			kind: e.kind,
			isBack: false,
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

		const { placements, width, height } = assignColumnPositions(
			groups,
			sortedRanks,
			RANK_GAP_Y,
			NODE_GAP_X,
		);
		barycenterLoneRanks(placements, segmentEdges, sortedRanks, groups);

		const routes = this.routeScope(placements, internalEdges, width, height);
		if (routes.shiftX > 0) {
			for (const p of placements.values()) {
				p.x += routes.shiftX;
				p.cx += routes.shiftX;
			}
		}
		return {
			placements,
			edges: internalEdges,
			routed: routes.routed,
			width: routes.width,
			height: routes.height,
		};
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
	): {
		routed: { edge: FlowEdge; route: RoutedEdge }[];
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
		for (const e of internalEdges) {
			if (e.phantom || seen.has(e.original)) continue;
			seen.add(e.original);
			originals.push(e.original);
			edges.push({
				key: String(originals.length - 1),
				from: e.from,
				to: e.to,
				label: e.label,
				isBack: e.isBack,
				chain: e.chain,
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
				if (shape === "cylinder") {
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
			out.push(
				renderCompoundFrame({
					x,
					y,
					width: p.node.width,
					height: p.node.height,
					headerHeight: COMPOUND_HEADER,
					label: p.node.label ?? p.node.id,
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
			const stroke = edge.kind === "thick" ? COLOR_EDGE_THICK : COLOR_EDGE;
			const strokeWidth = edge.kind === "thick" ? 2 : 1;
			const dashAttr = edge.kind === "dotted" ? ' stroke-dasharray="2,3"' : "";
			const marker =
				edge.kind === "line"
					? ""
					: ` marker-end="url(#flow-arr${edge.kind === "thick" ? "-thick" : ""})"`;
			out.push(
				`<path d="${translatePath(route.d, offsetX, offsetY)}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${marker}/>`,
			);
			if (route.label) {
				out.push(
					edgeLabel(
						route.label.x + offsetX,
						route.label.y + offsetY,
						route.label.text,
						route.label.anchor,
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
			this.renderCrossScopeEdge(e, out);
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
		const fromP = this.findPlacement(this.layout, orig.from, 0, 0);
		const toP = this.findPlacement(this.layout, orig.to, 0, 0);
		if (!fromP || !toP) return;

		const stroke = orig.kind === "thick" ? COLOR_EDGE_THICK : COLOR_EDGE;
		const strokeWidth = orig.kind === "thick" ? 2 : 1;
		const dashAttr = orig.kind === "dotted" ? ' stroke-dasharray="2,3"' : "";
		const marker =
			orig.kind === "line"
				? ""
				: ` marker-end="url(#flow-arr${orig.kind === "thick" ? "-thick" : ""})"`;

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
				),
			);
			if (orig.label) {
				const lower = goingDown ? orig.to : orig.from;
				const labelY = this.enclosingTop(lower) - CROSS_LABEL_GAP;
				out.push(
					goingDown
						? edgeLabel(x + EDGE_LABEL_OFFSET, labelY, orig.label)
						: edgeLabel(x - EDGE_LABEL_OFFSET, labelY, orig.label, "end"),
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
					`<path d="${overPath}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${marker}/>`,
				);
				if (orig.label) {
					out.push(
						edgeLabel(
							channelX + EDGE_LABEL_OFFSET,
							(startY + overY) / 2 + 4,
							orig.label,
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
				`<path d="${path}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${marker}/>`,
			);
			if (orig.label) {
				out.push(
					edgeLabel(
						channelX + EDGE_LABEL_OFFSET,
						(startY + endY) / 2 + 4,
						orig.label,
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
			const compoundP = this.findPlacement(this.layout, sourceScope, 0, 0);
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
			const compoundP = this.findPlacement(this.layout, targetScope, 0, 0);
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
				`<path d="${path}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${marker}/>`,
			);
		}

		if (orig.label) {
			// Same source-side descent positioning as in-scope L-shape edges,
			// kept above the box the edge enters.
			const labelY = Math.min(
				jogY + 16,
				this.enclosingTop(orig.to) - CROSS_LABEL_GAP,
			);
			if (ex >= sx) {
				out.push(edgeLabel(ex - EDGE_LABEL_OFFSET, labelY, orig.label, "end"));
			} else {
				out.push(edgeLabel(ex + EDGE_LABEL_OFFSET, labelY, orig.label));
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
				if (!around.has(p.node.id)) {
					boxes.push({ x, y, w: p.node.width, h: p.node.height });
					continue;
				}
				outerBottom = Math.max(outerBottom, y + p.node.height);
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

	/** The header strips, as [top, bottom], of every compound that holds one
	 * of `a` and `b` but not the other: the ones an edge between them crosses. */
	private headerBands(a: string, b: string): Array<[number, number]> {
		const scopesA = this.scopesOf(a);
		const scopesB = this.scopesOf(b);
		const crossed = [
			...scopesA.filter((s) => !scopesB.includes(s)),
			...scopesB.filter((s) => !scopesA.includes(s)),
		];
		const bands: Array<[number, number]> = [];
		for (const scope of crossed) {
			const placed = this.findPlacement(this.layout, scope, 0, 0);
			if (placed) bands.push([placed.y, placed.y + COMPOUND_HEADER]);
		}
		return bands;
	}

	/** A vertical line from `y1` to `y2` that passes behind each band, so it
	 * never runs through a compound's title. The arrowhead goes on the last
	 * stretch. */
	private verticalRun(
		x: number,
		y1: number,
		y2: number,
		bands: Array<[number, number]>,
		style: string,
		marker: string,
	): string[] {
		const lo = Math.min(y1, y2);
		const hi = Math.max(y1, y2);
		const shown: Array<[number, number]> = [];
		let from = lo;
		for (const [top, bottom] of [...bands].sort((p, q) => p[0] - q[0])) {
			if (bottom <= from || top >= hi) continue;
			if (top > from) shown.push([from, top]);
			from = Math.max(from, bottom);
		}
		if (from < hi) shown.push([from, hi]);
		if (y2 < y1) shown.reverse();
		return shown.map(([top, bottom], i) => {
			const [start, end] = y2 < y1 ? [bottom, top] : [top, bottom];
			const head = i === shown.length - 1 ? marker : "";
			return `<line x1="${x}" y1="${start}" x2="${x}" y2="${end}" ${style}${head}/>`;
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
		return this.findPlacement(this.layout, outer, 0, 0)?.y ?? 0;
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
		const label = node.label ?? node.id;
		const min = node.shape === "circle" ? NODE_HEIGHT + 8 : 60;
		return Math.max(
			min,
			Math.ceil(estimateTextWidth(label)) + NODE_HORIZONTAL_PAD * 2,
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

	private renderNode(p: Placement, out: string[]): void {
		const node = p.node.node;
		if (!node) return;
		const x = p.x;
		const y = p.y;
		const w = p.node.width;
		const h = p.node.height;
		const cx = p.cx;
		const cy = p.cy;
		const label = node.label ?? node.id;
		const stroke = "#1f2937";
		const fill = "#ffffff";

		switch (node.shape) {
			case "rect":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
				);
				break;
			case "round":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ry="8" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
				);
				break;
			case "stadium":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
				);
				break;
			case "subroutine":
				out.push(
					`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
					`<line x1="${x + 6}" y1="${y}" x2="${x + 6}" y2="${y + h}" stroke="${stroke}" stroke-width="1.2"/>`,
					`<line x1="${x + w - 6}" y1="${y}" x2="${x + w - 6}" y2="${y + h}" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
					`<path d="${horizon}" fill="none" stroke="${stroke}" stroke-width="1.2"/>`,
				);
				break;
			}
			case "circle": {
				const r = Math.max(w, h) / 2;
				out.push(
					`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
				);
				break;
			}
			case "double-circle": {
				const r = Math.max(w, h) / 2;
				out.push(
					`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
					`<circle cx="${cx}" cy="${cy}" r="${r - 5}" fill="none" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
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
					`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/>`,
				);
				break;
			}
		}
		// Cylinder text sits between the horizon line and the bottom ellipse,
		// not at the bounding-rect center — otherwise it appears too close to
		// the top cap.
		const textYOffset =
			node.shape === "cylinder" ? CYLINDER_ELLIPSE_RY * 0.6 : 0;
		out.push(
			`<text x="${cx}" y="${cy + 4 + textYOffset}" text-anchor="middle">${svgEsc(label)}</text>`,
		);
	}

	// ─── toPlaintext helpers ─────────────────────────────────────────────────────

	private openerFor(shape: FlowShape): string {
		switch (shape) {
			case "rect":
				return "[";
			case "round":
				return "(";
			case "stadium":
				return "([";
			case "subroutine":
				return "[[";
			case "cylinder":
				return "[(";
			case "circle":
				return "((";
			case "double-circle":
				return "(((";
			case "diamond":
				return "{";
			case "hexagon":
				return "{{";
			case "parallelogram":
				return "[/";
			case "parallelogram-alt":
				return "[\\";
			case "trapezoid":
				return "[/";
			case "trapezoid-alt":
				return "[\\";
			case "asymmetric":
				return ">";
		}
	}

	private closerFor(shape: FlowShape): string {
		switch (shape) {
			case "rect":
				return "]";
			case "round":
				return ")";
			case "stadium":
				return "])";
			case "subroutine":
				return "]]";
			case "cylinder":
				return ")]";
			case "circle":
				return "))";
			case "double-circle":
				return ")))";
			case "diamond":
				return "}";
			case "hexagon":
				return "}}";
			case "parallelogram":
				return "/]";
			case "parallelogram-alt":
				return "\\]";
			case "trapezoid":
				return "\\]";
			case "trapezoid-alt":
				return "/]";
			case "asymmetric":
				return "]";
		}
	}

	private arrowFor(kind: FlowEdgeKind): string {
		switch (kind) {
			case "arrow":
				return "-->";
			case "line":
				return "---";
			case "thick":
				return "==>";
			case "dotted":
				return "-.->";
		}
	}
}
