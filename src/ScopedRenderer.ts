import { DiagramRenderer } from "./DiagramRenderer.ts";
import {
	type RoutedEdge,
	type RoutedLabel,
	type RouteEdge,
	type RouteOptions,
	type RoutePlacement,
	routeEdges,
	translatePath,
} from "./edgeRouter.ts";
import type { Pt } from "./geometry.ts";
import {
	assignColumnPositions,
	assignRanks,
	barycenterLoneRanks,
	buildSegmentEdges,
	classifyBackEdges,
	insertVirtualNodes,
	type LayoutNodeLike,
	type Placement,
	reorderRanksByMedian,
} from "./layout.ts";
import {
	type FlowAxis,
	type Frame,
	frameOf,
	isHorizontal,
	labelAlong,
	mapPath,
} from "./orientation.ts";
import {
	partitionEdgesByScope,
	ROOT_SCOPE,
	type ScopePhantom,
	scopesOf,
} from "./scope.ts";
import { FONT_SIZE_LABEL } from "./style.ts";
import { estimateTextWidth } from "./svg.ts";
import type { DiagramAST } from "./types.ts";

/**
 * The layout of a diagram whose boxes nest: flowchart subgraphs, composite
 * states, class namespaces. A box that holds others is a compound, and what
 * it holds is a scope; everything outside every compound is the root scope.
 *
 * `ScopedRenderer` owns what such diagrams do the same way:
 *
 *   - which scope each thing is in, and which scopes an edge leaves and
 *     enters (on `src/scope.ts`);
 *   - the direction each scope flows;
 *   - the layout of a scope: inner scopes first, each then one sized box in
 *     the scope around it; rank, order and position (`src/layout.ts`);
 *     route (`src/edgeRouter.ts`); and the turn onto the screen for a scope
 *     that does not flow down the page (`src/orientation.ts`);
 *   - where a box ended up, on the screen or in a frame's flow space;
 *   - the walk over the nested layouts that draws compounds, boxes and
 *     edges.
 *
 * A renderer supplies what is its own: its boxes and how big they are, the
 * padding of its compounds, its gaps, where edges meet its shapes, and how
 * each thing is drawn.
 */

/** Height of the strip across the top of a compound that carries its name. */
export const COMPOUND_HEADER = 26;
/** Padding under the header of a compound that an edge enters from above:
 * room for the edge's last stretch and its arrowhead. */
const COMPOUND_TOP_CROSSED_PAD = 36;

/** The padding of a compound: at each side of what it holds, between its
 * header and that, and beneath that. */
export interface CompoundPadding {
	side: number;
	top: number;
	bottom: number;
}

/** A box in a scope's layout. What a renderer adds to it is optional: a
 * virtual node has none of it. */
export interface ScopeNode<N extends LayoutNodeLike, R> {
	id: string;
	/** `"virtual"` is a waypoint of an edge that spans several ranks: it
	 * takes a place in the layout and is not drawn. The other kinds are the
	 * renderer's own. */
	kind: string;
	width: number;
	height: number;
	/** In a box that holds a scope: that scope, laid out. */
	innerLayout?: ScopeLayout<N, R>;
}

/** One of the diagram's edges as the layout sees it: the two boxes it
 * joins, by id. */
export interface ScopeLink {
	from: string;
	to: string;
	/** Its text on one line: what the layout makes room for and the router
	 * places. */
	label?: string;
	/** Ranks the edge asks to span. */
	minLength?: number;
}

/** An edge in a scope's layout. */
export interface ScopeEdge<R> extends ScopeLink {
	/** The diagram's edge this stands for. */
	original: R;
	isBack: boolean;
	/** `[from, …virtual ids…, to]`, set by the layout. */
	chain?: string[];
	/** Edges from one box that share a fork key leave it as one line. */
	fork?: string;
	/** Stands in for an edge between scopes, in the innermost scope that
	 * holds both its ends: it ranks the two boxes it joins there, and is not
	 * drawn. */
	phantom?: boolean;
}

export interface ScopeLayout<N extends LayoutNodeLike, R> {
	placements: Map<string, Placement<N>>;
	edges: ScopeEdge<R>[];
	/** The scope's own edges, routed. A route's `key` is the index of its
	 * edge in `edges`. */
	routed: RoutedEdge[];
	width: number;
	height: number;
}

/** A routed edge where it is on the screen. */
export interface PlacedRoute<R> {
	edge: ScopeEdge<R>;
	d: string;
	label?: RoutedLabel;
}

export abstract class ScopedRenderer<
	AST extends DiagramAST,
	N extends ScopeNode<N, R>,
	R,
> extends DiagramRenderer<AST> {
	/** The scope each box is in, by id. One not listed is in the root. */
	protected abstract readonly containing: Map<string, string>;
	/** The root scope, laid out. */
	protected abstract readonly layout: ScopeLayout<N, R>;
	protected abstract readonly padding: CompoundPadding;

	/** The edges with both ends in one scope, by that scope. */
	protected edgesByScope = new Map<string, R[]>();
	/** The edges between scopes. Each renderer draws its own, once every
	 * scope is placed. */
	protected crossScopeEdges: R[] = [];
	protected phantomsByScope = new Map<string, ScopePhantom<R>[]>();
	/** Compounds with an edge across their border. */
	private readonly linkedOutside = new Set<string>();
	/** Compounds an edge enters from above, under the header. */
	private readonly crossedTops = new Set<string>();

	// ─── What a renderer supplies ────────────────────────────────────────────

	/** The direction a scope states for itself; the root's is the
	 * diagram's. Undefined for a scope that flows as the one around it. */
	protected abstract ownDirection(scope: string): FlowAxis | undefined;

	/** The two boxes one of the diagram's edges joins. */
	protected abstract link(original: R): ScopeLink;

	/** The boxes of a scope, at the size they are drawn. A compound is laid
	 * out first (`layoutScope`) and sized around the result. */
	protected abstract scopeNodes(scope: string, horizontal: boolean): N[];

	/** The least gap between two ranks and between two boxes of a rank, and
	 * what a sideways rank gap keeps beyond the longest text lying in it. */
	protected abstract gaps(
		edges: ScopeEdge<R>[],
		horizontal: boolean,
	): { rank: number; node: number; label: number };

	/** A compound's frame, and a box that is not a compound, drawn at a
	 * placement on the screen. */
	protected abstract renderCompound(placed: Placement<N>): string[];
	protected abstract renderNode(placed: Placement<N>): string[];

	/** How two boxes of a rank are ordered when the edges do not say. The
	 * sort is stable, so by default they stay as they were. */
	protected rankOrder(
		_scope: string,
		_nodes: N[],
		_edges: ScopeEdge<R>[],
	): (a: N, b: N) => number {
		return () => 0;
	}

	/** How long an edge's text is, lying along the gap between two ranks. */
	protected labelLength(edge: ScopeEdge<R>): number {
		return edge.label ? estimateTextWidth(edge.label, FONT_SIZE_LABEL) : 0;
	}

	/** Where edges meet this diagram's shapes, and how its routes bend. */
	protected routeOptions(
		_placements: Map<string, Placement<N>>,
		_horizontal: boolean,
	): RouteOptions {
		return {};
	}

	/** Where a compound's inner layout starts, given where the compound is. */
	protected innerOrigin(node: N, x: number, y: number): Pt {
		return {
			x: x + this.padding.side,
			y: y + COMPOUND_HEADER + this.topInnerPad(node.id),
		};
	}

	// ─── Scopes ──────────────────────────────────────────────────────────────

	/** Sort the diagram's edges into the scopes they lie in. Run once
	 * `containing` is complete, before anything is laid out. */
	protected partition(edges: ReadonlyArray<R>): void {
		const parts = partitionEdgesByScope(edges, this.containing, (e) =>
			this.link(e),
		);
		this.edgesByScope = parts.byScope;
		this.crossScopeEdges = parts.crossScope;
		this.phantomsByScope = parts.phantomsByScope;
		for (const e of parts.crossScope) {
			const { from, to } = this.link(e);
			for (const scope of this.scopesApart(from, to)) {
				this.linkedOutside.add(scope);
			}
			for (const scope of this.scopesApart(to, from)) {
				this.linkedOutside.add(scope);
			}
		}
	}

	/** Every compound that holds `id`, innermost first. */
	protected scopesOf(id: string): string[] {
		return scopesOf(id, this.containing);
	}

	/** The compounds that hold `id` and not `other`, innermost first. */
	protected scopesApart(id: string, other: string): string[] {
		const shared = new Set(this.scopesOf(other));
		return this.scopesOf(id).filter((scope) => !shared.has(scope));
	}

	/** The direction a scope's contents flow. A scope with a direction of
	 * its own keeps it only while nothing in it links outside it: one with
	 * an edge across its border cannot be laid out apart from what that
	 * joins it to and, as in Mermaid, flows the way its parent does. */
	protected scopeDir(scope: string): FlowAxis {
		const own = this.ownDirection(scope);
		if (scope === ROOT_SCOPE) return own ?? "TB";
		if (own === undefined || this.linkedOutside.has(scope)) {
			return this.scopeDir(this.containing.get(scope) ?? ROOT_SCOPE);
		}
		return own;
	}

	/** The direction of the innermost scope that holds both ends of an
	 * edge. */
	protected edgeDir(original: R): FlowAxis {
		const { from, to } = this.link(original);
		const around = new Set([to, ...this.scopesOf(to)]);
		const shared = [from, ...this.scopesOf(from)].find((s) => around.has(s));
		return this.scopeDir(shared ?? ROOT_SCOPE);
	}

	/** The frame an edge between scopes is worked out in: the whole
	 * layout, flowing the way of the innermost scope that holds both the
	 * edge's ends. */
	protected frameFor(original: R): Frame {
		return frameOf(
			this.edgeDir(original),
			this.layout.width,
			this.layout.height,
		);
	}

	/** Give the compounds these edges enter from above room under their
	 * headers. Only a top-to-bottom edge enters a compound under its
	 * header. Run before anything is laid out. */
	protected enterTops(edges: Iterable<R>): void {
		for (const e of edges) {
			if (this.edgeDir(e) !== "TB") continue;
			const { from, to } = this.link(e);
			for (const scope of this.scopesApart(to, from)) {
				this.crossedTops.add(scope);
			}
		}
	}

	/** Padding between a compound's header and what is inside it. */
	protected topInnerPad(id: string): number {
		return this.crossedTops.has(id)
			? COMPOUND_TOP_CROSSED_PAD
			: this.padding.top;
	}

	/** The size of a compound around its inner layout, which is given at
	 * least `labelRoom` across so the compound's name fits its header. */
	protected compoundSize(
		id: string,
		inner: ScopeLayout<N, R>,
		labelRoom: number,
	): { width: number; height: number } {
		return {
			width: Math.max(inner.width, labelRoom) + this.padding.side * 2,
			height:
				inner.height +
				COMPOUND_HEADER +
				this.topInnerPad(id) +
				this.padding.bottom,
		};
	}

	// ─── Layout ──────────────────────────────────────────────────────────────

	/** Lay out one scope. Its boxes, each compound among them already laid
	 * out and taking part as one sized box, are ranked, ordered and placed
	 * by the shared pipeline, and its own edges routed. The pipeline lays
	 * ranks out down the page: a scope that flows another way is laid out
	 * with its boxes on their sides, and turned onto the screen at the end. */
	protected layoutScope(scope: string): ScopeLayout<N, R> {
		const dir = this.scopeDir(scope);
		const horizontal = isHorizontal(dir);
		const nodes = this.scopeNodes(scope, horizontal);
		if (horizontal) {
			for (const n of nodes) [n.width, n.height] = [n.height, n.width];
		}

		const edges: ScopeEdge<R>[] = (this.edgesByScope.get(scope) ?? []).map(
			(original) => {
				const { from, to, label, minLength } = this.link(original);
				return { from, to, label, minLength, isBack: false, original };
			},
		);
		// An edge between scopes ranks the two boxes it joins here.
		for (const phantom of this.phantomsByScope.get(scope) ?? []) {
			edges.push({
				from: phantom.from,
				to: phantom.to,
				isBack: false,
				original: phantom.original,
				phantom: true,
			});
		}

		const back = classifyBackEdges(nodes, edges);
		for (const e of edges) {
			if (back.has(e) || e.from === e.to) e.isBack = true;
		}
		const ranks = assignRanks(
			nodes,
			edges.filter((e) => !e.isBack),
		);
		const virtualNodes = insertVirtualNodes<N, ScopeEdge<R>>(
			edges,
			ranks,
			(id) => ({ id, kind: "virtual", width: 1, height: 1 }) as N,
		);
		const allNodes = [...nodes, ...virtualNodes];
		const segments = buildSegmentEdges(edges);

		const groups = new Map<number, N[]>();
		for (const n of allNodes) {
			const rank = ranks.get(n.id) ?? 0;
			const list = groups.get(rank) ?? [];
			list.push(n);
			groups.set(rank, list);
		}
		const sortedRanks = [...groups.keys()].sort((a, b) => a - b);
		reorderRanksByMedian(
			groups,
			sortedRanks,
			segments,
			this.rankOrder(scope, allNodes, edges),
		);

		// Sideways, an edge's text lies along the gap between two ranks, so
		// the gap is at least as long as the longest text.
		const gaps = this.gaps(edges, horizontal);
		const longest = Math.max(0, ...edges.map((e) => this.labelLength(e)));
		const { placements, width, height } = assignColumnPositions(
			groups,
			sortedRanks,
			horizontal
				? Math.max(gaps.rank, Math.ceil(longest) + gaps.label)
				: gaps.rank,
			gaps.node,
		);
		barycenterLoneRanks(placements, segments, sortedRanks, groups);

		const layout: ScopeLayout<N, R> = {
			placements,
			edges,
			routed: [],
			width,
			height,
		};
		this.routeScope(scope, layout, horizontal);
		if (dir !== "TB") this.orient(layout, dir);
		return layout;
	}

	/** Route a scope's own edges, one each (phantoms only rank), through
	 * the shared router. Channels beside the boxes may spill past them: the
	 * scope grows to hold them, and its boxes shift right for a spill on
	 * the left. */
	protected routeScope(
		_scope: string,
		layout: ScopeLayout<N, R>,
		horizontal: boolean,
	): void {
		const nodes = new Map<string, RoutePlacement>();
		for (const p of layout.placements.values()) {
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
		const edges: RouteEdge[] = [];
		layout.edges.forEach((e, i) => {
			if (e.phantom) return;
			edges.push({
				key: String(i),
				from: e.from,
				to: e.to,
				// Sideways, text is placed after the turn (see `orient`).
				label: horizontal ? undefined : e.label,
				isBack: e.isBack,
				chain: e.chain,
				fork: e.fork,
			});
		});
		const result = routeEdges(
			nodes,
			edges,
			this.routeOptions(layout.placements, horizontal),
		);
		const shiftX = Math.max(0, -result.bounds.x1);
		layout.routed = shiftX
			? result.edges.map((route) => ({
					...route,
					d: translatePath(route.d, shiftX, 0),
					label: route.label
						? { ...route.label, x: route.label.x + shiftX }
						: undefined,
				}))
			: result.edges;
		if (shiftX > 0) {
			for (const p of layout.placements.values()) {
				p.x += shiftX;
				p.cx += shiftX;
			}
		}
		layout.width = Math.max(layout.width, result.bounds.x2) + shiftX;
		layout.height = Math.max(layout.height, result.bounds.y2);
	}

	/** Turn a scope laid out down the page onto the direction it flows:
	 * its boxes, the right way up again, its edges, and their text. */
	private orient(layout: ScopeLayout<N, R>, dir: FlowAxis): void {
		const horizontal = isHorizontal(dir);
		const frame = frameOf(
			dir,
			horizontal ? layout.height : layout.width,
			horizontal ? layout.width : layout.height,
		);
		for (const p of layout.placements.values()) {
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
		let right = horizontal ? layout.height : layout.width;
		layout.routed = layout.routed.map((route) => {
			const d = mapPath(route.d, (x, y) => frame.toScreen(x, y));
			if (!horizontal) {
				// Bottom to top: the text stays beside its line.
				const label = route.label
					? { ...route.label, y: frame.along - route.label.y + 9 }
					: undefined;
				return { ...route, d, label };
			}
			// Sideways it was left unplaced, and goes along the turned line.
			const text = layout.edges[Number(route.key)]?.label;
			if (!text) return { ...route, d };
			const label = labelAlong(d, text);
			const width = estimateTextWidth(text, FONT_SIZE_LABEL);
			right = Math.max(
				right,
				label.anchor === "start" ? label.x + width : label.x + width / 2,
			);
			return { ...route, d, label };
		});
		layout.height = horizontal ? layout.width : layout.height;
		layout.width = right;
	}

	// ─── Where things are ────────────────────────────────────────────────────

	/** A placement by id, anywhere in the nested layouts, on the screen. */
	protected findPlacement(
		id: string,
		layout: ScopeLayout<N, R> = this.layout,
		x = 0,
		y = 0,
	): Placement<N> | undefined {
		const direct = layout.placements.get(id);
		if (direct) {
			return {
				node: direct.node,
				x: direct.x + x,
				y: direct.y + y,
				cx: direct.cx + x,
				cy: direct.cy + y,
			};
		}
		for (const p of layout.placements.values()) {
			const inner = p.node.innerLayout;
			if (!inner) continue;
			const origin = this.innerOrigin(p.node, p.x + x, p.y + y);
			const hit = this.findPlacement(id, inner, origin.x, origin.y);
			if (hit) return hit;
		}
		return undefined;
	}

	/** A placement by id in a frame's flow space, where ranks run down the
	 * page: the space edges between scopes are worked out in. */
	protected placedIn(frame: Frame, id: string): Placement<N> | undefined {
		const placed = this.findPlacement(id);
		if (!placed || frame.dir === "TB") return placed;
		const box = frame.toFlow({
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

	// ─── Walking the nested layouts ──────────────────────────────────────────

	/** Every box of every scope where it is on the screen, a compound
	 * before the boxes inside it. */
	protected *boxes(
		layout: ScopeLayout<N, R> = this.layout,
		x = 0,
		y = 0,
	): Generator<Placement<N>> {
		for (const p of layout.placements.values()) {
			const placed = {
				node: p.node,
				x: p.x + x,
				y: p.y + y,
				cx: p.cx + x,
				cy: p.cy + y,
			};
			yield placed;
			const inner = p.node.innerLayout;
			if (!inner) continue;
			const origin = this.innerOrigin(p.node, placed.x, placed.y);
			yield* this.boxes(inner, origin.x, origin.y);
		}
	}

	/** Every scope's layout with where it starts on the screen, a scope
	 * before or after the scopes inside it. */
	protected *layouts(
		order: "outerFirst" | "innerFirst",
		layout: ScopeLayout<N, R> = this.layout,
		x = 0,
		y = 0,
	): Generator<{ layout: ScopeLayout<N, R>; x: number; y: number }> {
		if (order === "outerFirst") yield { layout, x, y };
		for (const p of layout.placements.values()) {
			const inner = p.node.innerLayout;
			if (!inner) continue;
			const origin = this.innerOrigin(p.node, p.x + x, p.y + y);
			yield* this.layouts(order, inner, origin.x, origin.y);
		}
		if (order === "innerFirst") yield { layout, x, y };
	}

	/** Every routed edge where it is on the screen, in the order it is
	 * painted. */
	protected *routes(
		order: "outerFirst" | "innerFirst",
	): Generator<PlacedRoute<R>> {
		for (const { layout, x, y } of this.layouts(order)) {
			for (const route of layout.routed) {
				const edge = layout.edges[Number(route.key)];
				if (!edge) continue;
				yield {
					edge,
					d: translatePath(route.d, x, y),
					label: route.label && {
						...route.label,
						x: route.label.x + x,
						y: route.label.y + y,
					},
				};
			}
		}
	}

	/** Draw every compound's frame, outer before inner. They go under
	 * everything else. */
	protected renderCompoundBackgrounds(out: string[]): void {
		for (const placed of this.boxes()) {
			if (placed.node.innerLayout) out.push(...this.renderCompound(placed));
		}
	}

	/** Draw every box that is not a compound. */
	protected renderLayoutNodes(out: string[]): void {
		for (const placed of this.boxes()) {
			if (placed.node.innerLayout || placed.node.kind === "virtual") continue;
			out.push(...this.renderNode(placed));
		}
	}
}
