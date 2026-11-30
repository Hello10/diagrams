import { DiagramRenderer } from "../../DiagramRenderer.ts";
import {
	type RoutedEdge,
	type RouteEdge,
	type RouteOptions,
	type RoutePlacement,
	roundedPath,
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
	partitionEdgesByScope,
	ROOT_SCOPE,
	type ScopePhantom,
} from "../../scope.ts";
import {
	COLOR_COMPOUND_HEADER_FILL,
	COLOR_EDGE,
	COLOR_LABEL,
	COLOR_NOTE_BORDER,
	COLOR_NOTE_FILL,
	COLOR_NOTE_FOLD,
	COLOR_SUBGRAPH_BORDER,
	COLOR_TEXT_DIM,
	FONT_SIZE_LABEL,
	PADDING_OUTER,
	RADIUS_COMPOUND,
} from "../../style.ts";
import {
	arrowMarker,
	edgeLabel,
	estimateTextWidth,
	renderCompoundFrame,
	renderStickyNote,
	renderTitle,
	svgEsc,
	type TextAnchor,
} from "../../svg.ts";
import { decodeText } from "../flowchart/FlowchartParser.ts";
import {
	labelLines,
	linesHeight,
	linesWidth,
	renderLines,
	type TextLine,
} from "../flowchart/flowchartText.ts";
import { statePlaintext } from "./statePlaintext.ts";
import {
	indexStates,
	isComposite,
	isRegionKey,
	regionKey,
	STAR,
	type StateIndex,
	scopeKey,
	starHome,
} from "./stateScopes.ts";
import { readableOn, stateLook } from "./stateStyle.ts";
import type {
	StateDiagramAST,
	StateLink,
	StateNode,
	StateNote,
} from "./stateTypes.ts";

// ─── Layout constants (diagram-specific; style tokens come from ../../style.ts) ───

const STATE_HORIZONTAL_PAD = 18;
const STATE_HEIGHT = 36;
/** Above and below the text of a state with several lines. */
const STATE_VERTICAL_PAD = 11;
/** Between a state's name and its description lines; the rule sits midway. */
const DESCRIPTION_GAP = 12;

/** A choice is a diamond this wide and high. */
const CHOICE_SIZE = 32;
/** A fork or join is a bar: this high, and wide enough for its arrows. */
const BAR_HEIGHT = 8;
const BAR_MIN_WIDTH = 70;
const BAR_LANE = 24;

const RANK_GAP_Y = 56;
const NODE_GAP_X = 32;

const COMPOUND_HEADER = 26;
const COMPOUND_BOTTOM_PAD = 16;
const COMPOUND_SIDE_PAD = 50; // wide enough for twin-edge labels (e.g. "start work" / "done") to fit inside
const COMPOUND_TOP_INNER_PAD = 14;
/** The same, in a composite a transition enters from outside: room for
 * the arrow between the header and the state it reaches. */
const COMPOUND_TOP_CROSSED_PAD = 36;
/** Either side of a concurrency region, inside its composite. */
const REGION_PAD = 20;

const MARKER_RADIUS = 8;
/** How far each arc of a twin pair bows from the straight line. */
const TWIN_BOW = 14;
const BACK_CHANNEL_OFFSET = 24;

const NOTE_PAD = 12;
const NOTE_GAP = 24;
/** Width of the folded corner of a note; matches `renderStickyNote`. */
const NOTE_FOLD = 8;
/** Between two notes on the same side of one state. */
const NOTE_STACK_GAP = 8;

/** A transition between scopes: the least it drops before it counts as
 * going down, and the least gap it crosses sideways. */
const CROSS_MIN_DROP = 16;
const CROSS_MIN_RUN = 16;
/** How far outside a composite's border its jog stays. */
const CROSS_CLEARANCE = 12;
/** The channel right of the diagram for a transition that climbs. */
const CROSS_CHANNEL_OFFSET = 24;
const CROSS_CHANNEL_STEP = 14;
const CROSS_LABEL_OFFSET = 6;
/** How near a box a transition between scopes may pass. */
const CROSS_BOX_GAP = 5;
/** Between two such transitions running down side by side. */
const CROSS_LANE = 14;
/** Between the baselines of a transition label's lines. */
const EDGE_LABEL_LINE = 13;

// ─── Types ───────────────────────────────────────────────────────────────────

type SyntheticKind =
	| "marker-start"
	| "marker-end"
	| "state"
	| "choice"
	| "fork"
	| "join"
	| "compound"
	| "region"
	| "virtual";

interface LayoutNode {
	id: string;
	kind: SyntheticKind;
	originalId: string;
	label?: string;
	/** A state's name, and the description lines under it. */
	lines?: TextLine[];
	details?: TextLine[];
	state?: StateNode;
	width: number;
	height: number;
	innerLayout?: LayoutResult;
}

interface Placement {
	node: LayoutNode;
	x: number;
	y: number;
	cx: number;
	cy: number;
}

/** A transition with each `[*]` replaced by the marker it means. */
interface ResolvedTx {
	from: string;
	to: string;
	/** The widest line of the label: what routing makes room for. */
	label?: string;
	lines?: string[];
}

interface InternalTx extends ResolvedTx {
	isBack: boolean;
	/**
	 * Full chain through any virtual nodes inserted to keep the edge from
	 * cutting through intermediate-rank boxes. Always [from, …, to]; length 2
	 * for short edges, longer when virtual nodes are inserted.
	 */
	chain?: string[];
	/** Stands in for a transition that leaves this scope: it ranks the
	 * nodes it joins, and is not drawn. */
	phantom?: boolean;
}

interface LayoutResult {
	placements: Map<string, Placement>;
	transitions: InternalTx[];
	routed: RoutedEdge[];
	width: number;
	height: number;
}

interface NotePosition {
	x: number;
	y: number;
	shiftedAroundBlocker: boolean;
}

type Pt = { x: number; y: number };

interface Box {
	x: number;
	y: number;
	right: number;
	bottom: number;
	cx: number;
	cy: number;
	width: number;
	compound: boolean;
}

interface Bounds {
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

/** A link address, unless it would run script. */
function safeUrl(url: string): string {
	return /^\s*(javascript|vbscript|data:text\/html)/i.test(url) ? "#" : url;
}

function wrapLink(link: StateLink, parts: string[]): string {
	const tooltip = link.tooltip ? `<title>${svgEsc(link.tooltip)}</title>` : "";
	return `<a href="${svgEsc(safeUrl(link.href))}">${tooltip}${parts.join("")}</a>`;
}

/** Text as it displays, in lines. */
function textLines(raw: string): TextLine[] {
	return labelLines(decodeText(raw));
}

function lineText(line: TextLine | undefined): string {
	return (line ?? []).map((run) => run.text).join("");
}

// ─── Class entry point ──────────────────────────────────────────────────────

export class StateRenderer extends DiagramRenderer<StateDiagramAST> {
	private readonly index: StateIndex;
	/** The scope each state, marker, and region is in. A region's scope is
	 * its composite; a composite's is whatever holds it. */
	private readonly containing = new Map<string, string>();
	private readonly scopeStates = new Map<string, StateNode[]>();
	/** The start and end markers of each scope that uses `[*]`. */
	private readonly markers = new Map<string, LayoutNode[]>();
	private readonly txByScope: Map<string, ResolvedTx[]>;
	private readonly crossTx: ResolvedTx[];
	private readonly phantomsByScope: Map<string, ScopePhantom<ResolvedTx>[]>;
	/** Composites a transition enters from outside. */
	private readonly crossedTops = new Set<string>();
	/** Arrows at each fork and join: the most on either side. */
	private readonly fan = new Map<string, { in: number; out: number }>();

	private readonly layout: LayoutResult;
	private readonly crossParts: string[] = [];
	private readonly noteParts: string[] = [];
	protected readonly width: number;
	protected readonly height: number;
	private readonly offsetX: number;
	private readonly offsetY: number;

	constructor(ast: StateDiagramAST) {
		super(ast);
		this.index = indexStates(ast);
		for (const [id, state] of this.index.byId) {
			const scope = scopeKey(this.index.home.get(id) ?? {});
			this.containing.set(id, scope);
			const list = this.scopeStates.get(scope) ?? [];
			list.push(state);
			this.scopeStates.set(scope, list);
		}
		for (const [id, state] of this.index.byId) {
			for (let r = 0; r < (state.regions ?? 0); r++) {
				this.containing.set(regionKey(id, r), id);
			}
		}

		const partitioned = partitionEdgesByScope(
			this.resolveTransitions(),
			this.containing,
			(t) => ({ from: t.from, to: t.to }),
		);
		this.txByScope = partitioned.byScope;
		this.crossTx = partitioned.crossScope;
		this.phantomsByScope = partitioned.phantomsByScope;
		for (const t of this.crossTx) {
			const inside = this.scopesOf(t.to);
			if (inside.includes(t.from)) this.crossedTops.add(t.from);
			const outside = new Set([t.from, ...this.scopesOf(t.from)]);
			for (const scope of inside) {
				if (!outside.has(scope)) this.crossedTops.add(scope);
			}
		}

		this.layout = this.layoutScope(ROOT_SCOPE);

		const bounds: Bounds = {
			x1: 0,
			y1: 0,
			x2: this.layout.width,
			y2: this.layout.height,
		};
		this.drawCrossEdges(bounds);
		this.drawNotes(bounds);
		this.width = bounds.x2 - bounds.x1 + PADDING_OUTER * 2;
		this.height = bounds.y2 - bounds.y1 + this.topOffset() + PADDING_OUTER;
		this.offsetX = PADDING_OUTER - bounds.x1;
		this.offsetY = -bounds.y1;
	}

	protected override renderDefs(): string {
		return arrowMarker("state-arr");
	}

	protected renderBody(): string {
		const layout = this.layout;
		const topOffset = this.topOffset();

		const bg: string[] = [];
		const nodes: string[] = [];
		this.renderLayoutNodes(layout, 0, 0, bg, nodes);

		const edges: string[] = [];
		this.renderLayoutEdges(layout, 0, 0, edges);

		return [
			`<g transform="translate(${this.offsetX}, ${topOffset + this.offsetY})">`,
			renderTitle(
				this.titleText(),
				layout.width / 2,
				-topOffset - this.offsetY + PADDING_OUTER - 12,
			),
			...bg,
			...edges,
			...this.crossParts,
			...nodes,
			...this.noteParts,
			`</g>`,
		].join("\n");
	}

	toPlaintext(): string {
		return statePlaintext(this.ast);
	}

	// ─── Scopes ──────────────────────────────────────────────────────────────

	/** The transitions between layout nodes: each `[*]` becomes the start
	 * or end marker of the scope the transition was written in. One shared
	 * start marker and one shared end marker per scope — Mermaid's
	 * convention, and it avoids bullseye clutter. */
	private resolveTransitions(): ResolvedTx[] {
		const resolved: ResolvedTx[] = [];
		for (const t of this.ast.transitions) {
			const star =
				t.from === STAR || t.to === STAR
					? scopeKey(starHome(t, this.index))
					: ROOT_SCOPE;
			const known = (id: string) => id === STAR || this.index.byId.has(id);
			if (!known(t.from) || !known(t.to)) continue;
			const from = t.from === STAR ? this.marker("start", star) : t.from;
			const to = t.to === STAR ? this.marker("end", star) : t.to;
			const tx: ResolvedTx = { from, to };
			const lines = t.label ? textLines(t.label).map(lineText) : [];
			if (lines.some(Boolean)) {
				tx.lines = lines;
				tx.label = lines.reduce((a, b) => (b.length > a.length ? b : a));
			}
			resolved.push(tx);
			for (const [id, side] of [
				[from, "out"],
				[to, "in"],
			] as const) {
				const count = this.fan.get(id) ?? { in: 0, out: 0 };
				count[side] += 1;
				this.fan.set(id, count);
			}
		}
		return resolved;
	}

	private marker(kind: "start" | "end", scope: string): string {
		const id = `__${kind}__${scope}`;
		if (!this.containing.has(id)) {
			this.containing.set(id, scope);
			const list = this.markers.get(scope) ?? [];
			list.push({
				id,
				kind: `marker-${kind}`,
				originalId: STAR,
				width: MARKER_RADIUS * 2,
				height: MARKER_RADIUS * 2,
			});
			this.markers.set(scope, list);
		}
		return id;
	}

	/** Every composite that holds `id`, innermost first. */
	private scopesOf(id: string): string[] {
		const scopes: string[] = [];
		for (
			let scope = this.containing.get(id);
			scope && scope !== ROOT_SCOPE;
			scope = this.containing.get(scope)
		) {
			if (!isRegionKey(scope)) scopes.push(scope);
		}
		return scopes;
	}

	/** Padding between a composite's header and what is inside it. */
	private topInnerPad(id: string): number {
		return this.crossedTops.has(id)
			? COMPOUND_TOP_CROSSED_PAD
			: COMPOUND_TOP_INNER_PAD;
	}

	// ─── Per-scope layout (recursive for compounds) ──────────────────────────────

	/** Lay out one scope: the top level, the inside of a composite, or one
	 * region of a composite that has several. Its states become layout nodes
	 * (a composite is laid out first and takes part as one sized box), its
	 * `[*]` markers join them, and the shared pipeline ranks, orders, and
	 * places the lot top to bottom.
	 *
	 * Direction is read and not yet drawn. It plugs in here: the top level
	 * takes `ast.direction`, a composite (and each of its regions) its own
	 * `StateNode.direction`, top to bottom when unset; `layoutFlatList` is
	 * where ranks become y and order becomes x, and `layoutRegions` where
	 * regions are set side by side. */
	private layoutScope(scope: string): LayoutResult {
		const layoutNodes: LayoutNode[] = (this.scopeStates.get(scope) ?? []).map(
			(s) => this.buildLayoutNode(s),
		);
		layoutNodes.push(...(this.markers.get(scope) ?? []));

		const transitions: InternalTx[] = (this.txByScope.get(scope) ?? []).map(
			(t) => ({ ...t, isBack: false }),
		);
		// A transition that crosses scopes ranks the two boxes it joins here.
		for (const phantom of this.phantomsByScope.get(scope) ?? []) {
			transitions.push({
				from: phantom.from,
				to: phantom.to,
				isBack: false,
				phantom: true,
			});
		}

		return this.layoutFlatList(layoutNodes, transitions);
	}

	/** The regions of a concurrent composite, side by side. Each is a scope
	 * of its own, with its own markers. */
	private layoutRegions(id: string, count: number): LayoutResult {
		const layouts = Array.from({ length: count }, (_, r) =>
			this.layoutScope(regionKey(id, r)),
		);
		const height = Math.max(0, ...layouts.map((l) => l.height));
		const placements = new Map<string, Placement>();
		let x = 0;
		layouts.forEach((innerLayout, r) => {
			const width = innerLayout.width + REGION_PAD * 2;
			const node: LayoutNode = {
				id: regionKey(id, r),
				kind: "region",
				originalId: id,
				width,
				height,
				innerLayout,
			};
			placements.set(node.id, {
				node,
				x,
				y: 0,
				cx: x + width / 2,
				cy: height / 2,
			});
			x += width;
		});
		return { placements, transitions: [], routed: [], width: x, height };
	}

	private buildLayoutNode(state: StateNode): LayoutNode {
		const lines = textLines(state.label ?? state.id);
		const base = { id: state.id, originalId: state.id, state };

		if (isComposite(state)) {
			const label = lines.map(lineText).filter(Boolean).join(" ");
			const labelWidth = Math.max(
				60,
				Math.ceil(estimateTextWidth(label)) + STATE_HORIZONTAL_PAD * 2,
			);
			const innerLayout = state.regions
				? this.layoutRegions(state.id, state.regions)
				: this.layoutScope(state.id);
			const innerWidth = Math.max(innerLayout.width, labelWidth);
			const compoundWidth = innerWidth + COMPOUND_SIDE_PAD * 2;
			const compoundHeight =
				innerLayout.height +
				COMPOUND_HEADER +
				this.topInnerPad(state.id) +
				COMPOUND_BOTTOM_PAD;
			return {
				...base,
				kind: "compound",
				label,
				width: compoundWidth,
				height: compoundHeight,
				innerLayout,
			};
		}

		if (state.kind === "choice") {
			return {
				...base,
				kind: "choice",
				width: CHOICE_SIZE,
				height: CHOICE_SIZE,
			};
		}
		if (state.kind === "fork" || state.kind === "join") {
			const fan = this.fan.get(state.id) ?? { in: 0, out: 0 };
			const lanes = Math.max(fan.in, fan.out);
			return {
				...base,
				kind: state.kind,
				width: Math.max(BAR_MIN_WIDTH, (lanes + 1) * BAR_LANE),
				height: BAR_HEIGHT,
			};
		}

		const details = (state.descriptions ?? []).flatMap(textLines);
		const textWidth = Math.max(linesWidth(lines), linesWidth(details));
		const width = Math.max(60, Math.ceil(textWidth) + STATE_HORIZONTAL_PAD * 2);
		let height = STATE_HEIGHT;
		if (lines.length > 1 || details.length > 0) {
			height = STATE_VERTICAL_PAD * 2 + linesHeight(lines);
			if (details.length > 0) height += DESCRIPTION_GAP + linesHeight(details);
		}
		return {
			...base,
			kind: "state",
			label: lineText(lines[0]),
			lines,
			details: details.length > 0 ? details : undefined,
			width,
			height,
		};
	}

	// ─── Flat layout: rank, order, position ──────────────────────────────────────

	private layoutFlatList(
		nodes: LayoutNode[],
		transitions: InternalTx[],
	): LayoutResult {
		if (nodes.length === 0) {
			return {
				placements: new Map(),
				transitions: [],
				routed: [],
				width: 0,
				height: 0,
			};
		}

		const idSet = new Set(nodes.map((n) => n.id));
		const validTx = transitions.filter(
			(t) => idSet.has(t.from) && idSet.has(t.to),
		);

		const backEdges = classifyBackEdges(nodes, validTx);
		const annotatedTx: InternalTx[] = validTx.map((t) => ({
			...t,
			isBack: backEdges.has(t) || t.from === t.to,
		}));

		const forwardTx = annotatedTx.filter((t) => !t.isBack);
		const ranks = assignRanks(nodes, forwardTx);

		const virtualNodes = insertVirtualNodes<LayoutNode, InternalTx>(
			annotatedTx,
			ranks,
			(id) => ({
				id,
				kind: "virtual",
				originalId: id,
				width: 1,
				height: 1,
			}),
		);

		const allNodes = [...nodes, ...virtualNodes];
		const segmentEdges = buildSegmentEdges(annotatedTx);

		const groups = new Map<number, LayoutNode[]>();
		for (const n of allNodes) {
			const r = ranks.get(n.id) ?? 0;
			const list = groups.get(r) ?? [];
			list.push(n);
			groups.set(r, list);
		}
		const sortedRanks = [...groups.keys()].sort((a, b) => a - b);

		// No explicit tiebreaker: JS Array.sort is stable, so ties preserve the
		// current order within each rank. Across the 4 sweeps this lets each
		// sweep refine the previous sweep's result rather than collapsing back
		// to the initial declaration order.
		reorderRanksByMedian(groups, sortedRanks, segmentEdges, () => 0);

		const {
			placements,
			width: maxWidth,
			height: totalHeight,
		} = assignColumnPositions(
			groups,
			sortedRanks,
			RANK_GAP_Y,
			Math.max(NODE_GAP_X, this.twinLabelRoom(annotatedTx)),
		);

		barycenterLoneRanks(placements, segmentEdges, sortedRanks, groups);

		const { routed, shiftX, width, height } = this.routeScope(
			placements,
			annotatedTx,
			maxWidth,
			totalHeight,
		);
		if (shiftX > 0) {
			for (const p of placements.values()) {
				p.x += shiftX;
				p.cx += shiftX;
			}
		}

		return {
			placements,
			transitions: annotatedTx,
			routed,
			width,
			height,
		};
	}

	// ─── Rendering ───────────────────────────────────────────────────────────────

	/** Where a compound's or a region's inner layout starts, given where
	 * the box itself is. */
	private innerOrigin(n: LayoutNode, x: number, y: number): Pt {
		const innerWidth = n.innerLayout?.width ?? 0;
		if (n.kind === "region") return { x: x + REGION_PAD, y };
		return {
			x:
				x +
				COMPOUND_SIDE_PAD +
				(n.width - 2 * COMPOUND_SIDE_PAD - innerWidth) / 2,
			y: y + COMPOUND_HEADER + this.topInnerPad(n.id),
		};
	}

	private renderLayoutNodes(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
		bg: string[],
		fg: string[],
	): void {
		for (const p of layout.placements.values()) {
			const px = p.x + offsetX;
			const py = p.y + offsetY;
			const cx = p.cx + offsetX;
			const cy = p.cy + offsetY;
			const n = p.node;

			if (n.kind === "virtual") {
				continue; // virtual nodes are placement helpers, not rendered
			}

			if (n.kind === "marker-start") {
				fg.push(
					`<circle cx="${cx}" cy="${cy}" r="${MARKER_RADIUS}" fill="${COLOR_COMPOUND_HEADER_FILL}"/>`,
				);
			} else if (n.kind === "marker-end") {
				fg.push(
					`<circle cx="${cx}" cy="${cy}" r="${MARKER_RADIUS}" fill="white" stroke="${COLOR_COMPOUND_HEADER_FILL}" stroke-width="1.5"/>`,
					`<circle cx="${cx}" cy="${cy}" r="${MARKER_RADIUS - 4}" fill="${COLOR_COMPOUND_HEADER_FILL}"/>`,
				);
			} else if (n.kind === "compound" && n.innerLayout) {
				bg.push(this.renderCompound(n, px, py));
				const inner = this.innerOrigin(n, px, py);
				this.renderLayoutNodes(n.innerLayout, inner.x, inner.y, bg, fg);
			} else if (n.kind === "region" && n.innerLayout) {
				// A dashed line parts each region from the one before it.
				if (p.x > 0) {
					const top = py - this.topInnerPad(n.originalId);
					const bottom = py + n.height + COMPOUND_BOTTOM_PAD;
					bg.push(
						`<line x1="${px}" y1="${top}" x2="${px}" y2="${bottom}" stroke="${COLOR_SUBGRAPH_BORDER}" stroke-width="1" stroke-dasharray="5,4"/>`,
					);
				}
				const inner = this.innerOrigin(n, px, py);
				this.renderLayoutNodes(n.innerLayout, inner.x, inner.y, bg, fg);
			} else {
				const parts = this.renderState(n, px, py, cx, cy);
				const link = n.state?.link;
				if (link) fg.push(wrapLink(link, parts));
				else fg.push(...parts);
			}
		}
	}

	private renderCompound(n: LayoutNode, x: number, y: number): string {
		const look = n.state ? stateLook(this.ast, n.state) : undefined;
		const frame = {
			x,
			y,
			width: n.width,
			height: n.height,
			headerHeight: COMPOUND_HEADER,
			label: n.label ?? n.id,
		};
		if (!look) return renderCompoundFrame(frame);
		// The header takes the border's colour, so its label must show on it.
		const labelFill = look.stroke
			? ` fill="${svgEsc(readableOn(look.stroke))}"`
			: "";
		return renderCompoundFrame({
			...frame,
			fill: look.fill,
			stroke: look.stroke,
			strokeWidth: look.strokeWidth,
			extra: look.extra,
			labelAttrs: `${labelFill}${look.text}`,
		});
	}

	/** A choice as a diamond, a fork or join as a bar, any other state as
	 * a box with its name and description lines. */
	private renderState(
		n: LayoutNode,
		px: number,
		py: number,
		cx: number,
		cy: number,
	): string[] {
		const look = n.state ? stateLook(this.ast, n.state) : undefined;
		const fill = look?.fill ?? COLOR_COMPOUND_HEADER_FILL;
		const outline = look?.outline ?? "";

		if (n.kind === "choice") {
			const points = [
				`${cx},${py}`,
				`${px + n.width},${cy}`,
				`${cx},${py + n.height}`,
				`${px},${cy}`,
			].join(" ");
			return [`<polygon points="${points}" fill="${fill}"${outline}/>`];
		}
		if (n.kind === "fork" || n.kind === "join") {
			return [
				`<rect x="${px}" y="${py}" width="${n.width}" height="${n.height}" rx="2" ry="2" fill="${fill}"${outline}/>`,
			];
		}

		const textFill = look?.textFill ?? "white";
		const extra = look?.text ?? "";
		const nameAttrs = ` fill="${textFill}" font-weight="${look?.fontWeight ?? "600"}"${extra}`;
		const lines = n.lines ?? [[{ text: n.label ?? n.id }]];
		const parts = [
			`<rect x="${px}" y="${py}" width="${n.width}" height="${n.height}" rx="${RADIUS_COMPOUND}" ry="${RADIUS_COMPOUND}" fill="${fill}"${outline}/>`,
		];
		if (!n.details) {
			parts.push(renderLines(lines, cx, cy, nameAttrs));
			return parts;
		}
		const nameHeight = linesHeight(lines);
		const ruleY = py + STATE_VERTICAL_PAD + nameHeight + DESCRIPTION_GAP / 2;
		const weight = look?.fontWeight ? ` font-weight="${look.fontWeight}"` : "";
		parts.push(
			renderLines(
				lines,
				cx,
				py + STATE_VERTICAL_PAD + nameHeight / 2,
				nameAttrs,
			),
			`<line x1="${px}" y1="${ruleY}" x2="${px + n.width}" y2="${ruleY}" stroke="${textFill}" stroke-opacity="0.35" stroke-width="1"/>`,
			renderLines(
				n.details,
				cx,
				ruleY + DESCRIPTION_GAP / 2 + linesHeight(n.details) / 2,
				` fill="${textFill}"${weight}${extra}`,
			),
		);
		return parts;
	}

	/** Route one scope's transitions. Channels beside the graph may spill
	 * past the nodes; the scope grows to hold them, shifting the nodes
	 * right when the spill is on the left. */
	private routeScope(
		placements: Map<string, Placement>,
		transitions: InternalTx[],
		width: number,
		height: number,
	): { routed: RoutedEdge[]; shiftX: number; width: number; height: number } {
		const nodes = new Map<string, RoutePlacement>();
		let diamonds = false;
		for (const p of placements.values()) {
			if (p.node.kind === "choice") diamonds = true;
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
		transitions.forEach((t, i) => {
			if (t.phantom) return;
			edges.push({
				key: String(i),
				from: t.from,
				to: t.to,
				label: t.label,
				isBack: t.isBack,
				chain: t.chain,
			});
		});
		const options: RouteOptions = {
			twinBow: TWIN_BOW,
			channelOffset: BACK_CHANNEL_OFFSET,
		};
		if (diamonds) {
			// An arrow meets a diamond on its outline, not on its box.
			options.anchor = (node, role, aimX) => {
				const y = role === "source" ? node.y + node.height : node.y;
				if (placements.get(node.id)?.node.kind !== "choice") {
					return { x: aimX, y };
				}
				const off = Math.min(Math.abs(aimX - node.cx), node.width / 2);
				const rise = (off * node.height) / node.width;
				return { x: aimX, y: role === "source" ? y - rise : y + rise };
			};
		}
		const result = routeEdges(nodes, edges, options);
		const shiftX = Math.max(0, -result.bounds.x1);
		const routed = shiftX
			? result.edges.map((e) => ({
					...e,
					d: translatePath(e.d, shiftX, 0),
					label: e.label ? { ...e.label, x: e.label.x + shiftX } : undefined,
				}))
			: result.edges;
		return {
			routed,
			shiftX,
			width: Math.max(width, result.bounds.x2) + shiftX,
			height: Math.max(height, result.bounds.y2),
		};
	}

	private renderLayoutEdges(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
		out: string[],
	): void {
		const routed = layout.routed;
		for (const e of routed) {
			out.push(
				`<path d="${translatePath(e.d, offsetX, offsetY)}" fill="none" stroke="${COLOR_EDGE}" stroke-width="1" marker-end="url(#state-arr)"/>`,
			);
			if (e.label) {
				out.push(
					this.transitionLabel(
						e.label.x + offsetX,
						e.label.y + offsetY,
						layout.transitions[Number(e.key)]?.lines ?? [e.label.text],
						e.label.anchor,
					),
				);
			}
		}
		for (const p of layout.placements.values()) {
			const n = p.node;
			if ((n.kind === "compound" || n.kind === "region") && n.innerLayout) {
				const inner = this.innerOrigin(n, p.x + offsetX, p.y + offsetY);
				this.renderLayoutEdges(n.innerLayout, inner.x, inner.y, out);
			}
		}
	}

	/** A transition's text; several lines stack about the point a single
	 * line would sit on. */
	private transitionLabel(
		x: number,
		y: number,
		lines: string[],
		anchor: TextAnchor,
	): string {
		if (lines.length <= 1) return edgeLabel(x, y, lines[0] ?? "", anchor);
		const first = y - ((lines.length - 1) * EDGE_LABEL_LINE) / 2;
		const anchorAttr = anchor === "start" ? "" : ` text-anchor="${anchor}"`;
		const spans = lines
			.map(
				(line, i) =>
					`<tspan x="${x}" y="${first + i * EDGE_LABEL_LINE}">${svgEsc(line)}</tspan>`,
			)
			.join("");
		return `<text x="${x}" y="${first}"${anchorAttr} font-size="${FONT_SIZE_LABEL}" fill="${COLOR_LABEL}">${spans}</text>`;
	}

	/** Twin pairs (A→B and B→A) draw both labels beside the pair, so a
	 * column needs room for the wider of the two before its neighbour. */
	private twinLabelRoom(transitions: InternalTx[]): number {
		const pairs = new Map<string, InternalTx[]>();
		for (const t of transitions) {
			if (t.from === t.to || t.phantom) continue;
			const key = t.from < t.to ? `${t.from}|${t.to}` : `${t.to}|${t.from}`;
			const list = pairs.get(key) ?? [];
			list.push(t);
			pairs.set(key, list);
		}
		let room = 0;
		for (const list of pairs.values()) {
			if (list.length < 2) continue;
			for (const t of list) {
				if (!t.label) continue;
				room = Math.max(
					room,
					Math.ceil(estimateTextWidth(t.label, FONT_SIZE_LABEL)) * 2 +
						TWIN_BOW * 2,
				);
			}
		}
		return room;
	}

	// ─── Transitions that cross a composite's border ─────────────────────────

	private boxOf(id: string): Box | undefined {
		const p = this.findPlacement(this.layout, id, 0, 0);
		if (!p) return undefined;
		return {
			x: p.x,
			y: p.y,
			right: p.x + p.node.width,
			bottom: p.y + p.node.height,
			cx: p.x + p.node.width / 2,
			cy: p.y + p.node.height / 2,
			width: p.node.width,
			compound: p.node.kind === "compound",
		};
	}

	/** Every box drawn, in the diagram's own coordinates. */
	private allBoxes(): Array<{ id: string; box: Box }> {
		const out: Array<{ id: string; box: Box }> = [];
		const walk = (layout: LayoutResult, ox: number, oy: number) => {
			for (const p of layout.placements.values()) {
				const n = p.node;
				if (n.kind === "virtual") continue;
				const x = p.x + ox;
				const y = p.y + oy;
				if (n.kind !== "region") {
					out.push({
						id: n.id,
						box: {
							x,
							y,
							right: x + n.width,
							bottom: y + n.height,
							cx: x + n.width / 2,
							cy: y + n.height / 2,
							width: n.width,
							compound: n.kind === "compound",
						},
					});
				}
				if (n.innerLayout) {
					const inner = this.innerOrigin(n, x, y);
					walk(n.innerLayout, inner.x, inner.y);
				}
			}
		};
		walk(this.layout, 0, 0);
		return out;
	}

	/** Draw each transition whose ends are in different scopes, from where
	 * the two boxes really are. Down: one line where the boxes overlap,
	 * else out of the source's bottom, across in the gap between the
	 * composites it leaves and enters, and into the target's top. Sideways:
	 * straight across, or with one step. From a composite to a state inside
	 * it, or back: a line from the header, to the border, or from a side.
	 * Up, or wherever a box stands in the way of the above: round a channel
	 * right of the diagram. */
	private drawCrossEdges(bounds: Bounds): void {
		const boxes = this.crossTx.length > 0 ? this.allBoxes() : [];
		/** The vertical runs of the transitions drawn so far. */
		const used: Array<{ x: number; y1: number; y2: number }> = [];
		let channelEdge = 0;
		for (const t of this.crossTx) {
			const a = this.boxOf(t.from);
			const b = this.boxOf(t.to);
			if (!a || !b) continue;
			const fromScopes = this.scopesOf(t.from);
			const toScopes = this.scopesOf(t.to);
			// The outermost composite the transition leaves, and enters.
			const left = this.boxOf(
				fromScopes.filter((s) => s !== t.to && !toScopes.includes(s)).pop() ??
					"",
			);
			const entered = this.boxOf(
				toScopes.filter((s) => s !== t.from && !fromScopes.includes(s)).pop() ??
					"",
			);

			// A path may run through the composites that hold its two ends,
			// and through nothing else.
			const around = new Set([t.from, t.to, ...fromScopes, ...toScopes]);
			const clear = (pts: Pt[]) =>
				pts.every((p, i) => {
					const q = pts[i + 1];
					if (!q) return true;
					const x1 = Math.min(p.x, q.x) - CROSS_BOX_GAP;
					const x2 = Math.max(p.x, q.x) + CROSS_BOX_GAP;
					const y1 = Math.min(p.y, q.y) - CROSS_BOX_GAP;
					const y2 = Math.max(p.y, q.y) + CROSS_BOX_GAP;
					return !boxes.some(
						(o) =>
							!around.has(o.id) &&
							x1 < o.box.right &&
							x2 > o.box.x &&
							y1 < o.box.bottom &&
							y2 > o.box.y,
					);
				});
			// One line down at an x between `lo` and `hi`: at `mid` when the
			// transition has these boxes to itself, a little off it when
			// others meet them there too.
			const shared =
				(this.fan.get(t.from)?.out ?? 0) > 1 ||
				(this.fan.get(t.to)?.in ?? 0) > 1;
			const drop = (
				lo: number,
				hi: number,
				mid: number,
				y1: number,
				y2: number,
			): Pt[] | undefined => {
				const offsets = shared ? [1, -1, 2, -2, 0] : [0, 1, -1, 2, -2];
				for (const offset of offsets) {
					const x = mid + offset * CROSS_LANE;
					if (x < lo || x > hi) continue;
					const taken = used.some(
						(u) => Math.abs(u.x - x) < CROSS_LANE && u.y1 < y2 && u.y2 > y1,
					);
					const pts = [
						{ x, y: y1 },
						{ x, y: y2 },
					];
					if (!taken && clear(pts)) return pts;
				}
				return undefined;
			};
			const inset = (box: Box) => Math.min(10, box.width / 4);
			const across = (y: number, x1: number, x2: number): Pt[] => [
				{ x: x1, y },
				{ x: x2, y },
			];

			let pts: Pt[] | undefined;
			/** The stretch of a vertical line that is outside every box. */
			let gap: [number, number] = [a.bottom, b.y];
			if (toScopes.includes(t.from)) {
				// From a composite to a state inside it.
				const top = a.y + COMPOUND_HEADER;
				gap = [top, entered?.y ?? b.y];
				pts = drop(b.x + inset(b), b.right - inset(b), b.cx, top, b.y) ??
					[across(b.cy, a.x, b.x), across(b.cy, a.right, b.right)].find(
						clear,
					) ?? [
						{ x: b.cx, y: top },
						{ x: b.cx, y: b.y },
					];
			} else if (fromScopes.includes(t.to)) {
				// From a state to the composite it is in.
				gap = [left?.bottom ?? a.bottom, b.bottom];
				pts = drop(
					a.x + inset(a),
					a.right - inset(a),
					a.cx,
					a.bottom,
					b.bottom,
				) ??
					[across(a.cy, a.right, b.right), across(a.cy, a.x, b.x)].find(
						clear,
					) ?? [
						{ x: a.cx, y: a.bottom },
						{ x: a.cx, y: b.bottom },
					];
			} else if (b.y >= a.bottom + CROSS_MIN_DROP) {
				gap = [left?.bottom ?? a.bottom, entered?.y ?? b.y];
				// Straight where it fits: when one end's centre lies inside the
				// other end's box, the edge drops in one line.
				const lo = Math.max(a.x + inset(a), b.x + inset(b));
				const hi = Math.min(a.right - inset(a), b.right - inset(b));
				const mid =
					a.cx >= lo && a.cx <= hi
						? a.cx
						: b.cx >= lo && b.cx <= hi
							? b.cx
							: undefined;
				if (mid !== undefined) pts = drop(lo, hi, mid, a.bottom, b.y);
				if (!pts && Math.abs(a.cx - b.cx) >= 1) {
					// The jog sits in the gap between what the edge leaves and
					// what it enters, close to the target.
					const minJog = Math.max(
						a.bottom + CROSS_MIN_DROP,
						left ? left.bottom + CROSS_CLEARANCE : 0,
					);
					const maxJog = Math.min(
						b.y - CROSS_MIN_DROP,
						entered ? entered.y - CROSS_CLEARANCE : Number.POSITIVE_INFINITY,
					);
					const jog = Math.max(minJog, Math.min(maxJog, b.y - 28));
					const jogged = [
						{ x: a.cx, y: a.bottom },
						{ x: a.cx, y: jog },
						{ x: b.cx, y: jog },
						{ x: b.cx, y: b.y },
					];
					if (clear(jogged)) pts = jogged;
				}
			} else if (
				b.x >= a.right + CROSS_MIN_RUN ||
				b.right <= a.x - CROSS_MIN_RUN
			) {
				const rightward = b.x >= a.right;
				const x1 = rightward ? a.right : a.x;
				const x2 = rightward ? b.x : b.right;
				const lo = Math.max(a.y, b.y) + 6;
				const hi = Math.min(a.bottom, b.bottom) - 6;
				const mid = (x1 + x2) / 2;
				const stepped =
					lo <= hi
						? across(Math.max(lo, Math.min(hi, a.cy)), x1, x2)
						: [
								{ x: x1, y: a.cy },
								{ x: mid, y: a.cy },
								{ x: mid, y: b.cy },
								{ x: x2, y: b.cy },
							];
				if (clear(stepped)) pts = stepped;
			}
			if (!pts) {
				// Each channel is clear of the one before it and of its text.
				const channelX = Math.max(
					channelEdge,
					Math.max(this.layout.width, a.right, b.right) + CROSS_CHANNEL_OFFSET,
				);
				channelEdge =
					channelX +
					CROSS_CHANNEL_STEP +
					(t.label
						? CROSS_LABEL_OFFSET + estimateTextWidth(t.label, FONT_SIZE_LABEL)
						: 0);
				// A composite is left and entered beside its header.
				const startY = a.compound ? a.y + COMPOUND_HEADER / 2 : a.cy;
				const endY = b.compound ? b.y + COMPOUND_HEADER / 2 : b.cy;
				pts = [
					{ x: a.right, y: startY },
					{ x: channelX, y: startY },
					{ x: channelX, y: endY },
					{ x: b.right, y: endY },
				];
			}

			// The headers of the composites it enters: it passes behind them.
			const bands: Array<[number, number]> = [];
			for (const scope of toScopes) {
				if (scope === t.from || fromScopes.includes(scope)) continue;
				const box = this.boxOf(scope);
				if (box) bands.push([box.y, box.y + COMPOUND_HEADER]);
			}
			this.crossParts.push(...this.crossPath(pts, bands));
			pts.forEach((p, i) => {
				grow(bounds, p.x, p.y, p.x, p.y);
				const q = pts[i + 1];
				if (q && Math.abs(p.x - q.x) < 0.5) {
					used.push({
						x: p.x,
						y1: Math.min(p.y, q.y),
						y2: Math.max(p.y, q.y),
					});
				}
			});

			const lines = t.lines ?? [];
			if (!t.label || lines.length === 0) continue;
			const label = crossLabelAt(pts, gap, b.cx);
			this.crossParts.push(
				this.transitionLabel(label.x, label.y, lines, label.anchor),
			);
			const w = estimateTextWidth(t.label, FONT_SIZE_LABEL);
			const x1 =
				label.anchor === "start"
					? label.x
					: label.anchor === "end"
						? label.x - w
						: label.x - w / 2;
			const half = (lines.length * EDGE_LABEL_LINE) / 2;
			grow(bounds, x1, label.y - half - 6, x1 + w, label.y + half);
		}
	}

	/** The path through `pts`, with its arrowhead. Where its last stretch
	 * runs down through a header band it is drawn in pieces that skip the
	 * band, so it never crosses a composite's title. */
	private crossPath(pts: Pt[], bands: Array<[number, number]>): string[] {
		const style = `fill="none" stroke="${COLOR_EDGE}" stroke-width="1"`;
		const head = ' marker-end="url(#state-arr)"';
		const last = pts[pts.length - 1];
		const prev = pts[pts.length - 2];
		if (!last || !prev) return [];
		const drops = Math.abs(last.x - prev.x) < 0.5 && last.y > prev.y;
		const crossed = drops
			? bands
					.filter(([top, bottom]) => bottom > prev.y && top < last.y)
					.sort((p, q) => p[0] - q[0])
			: [];
		if (crossed.length === 0) {
			return [`<path d="${roundedPath(pts, 6)}" ${style}${head}/>`];
		}
		const out: string[] = [];
		let piece = pts.slice(0, -1);
		for (const [top, bottom] of crossed) {
			const end = piece[piece.length - 1] as Pt;
			if (top > end.y) piece.push({ x: last.x, y: top });
			if (piece.length > 1) {
				out.push(`<path d="${roundedPath(piece, 6)}" ${style}/>`);
			}
			piece = [{ x: last.x, y: Math.max(bottom, end.y) }];
		}
		piece.push(last);
		out.push(`<path d="${roundedPath(piece, 6)}" ${style}${head}/>`);
		return out;
	}

	// ─── Notes ───────────────────────────────────────────────────────────────

	/** Place a note beside `frame`, level with `centreY`. `frame` is the
	 * state the note is on, or the outermost composite holding it: a note on
	 * a state inside a composite sits outside the composite. */
	private computeNotePosition(
		position: "left of" | "right of",
		frame: { x: number; y: number; width: number; height: number },
		centreY: number,
		nested: boolean,
		noteWidth: number,
		noteHeight: number,
		layout: LayoutResult,
	): NotePosition {
		const targetTop = nested ? centreY - noteHeight / 2 : frame.y;
		const targetBottom = nested
			? centreY + noteHeight / 2
			: frame.y + frame.height;
		const targetLeft = frame.x;
		const targetRight = frame.x + frame.width;

		// Gather placements that overlap the target's vertical range — those are the
		// only ones that could collide horizontally with a same-row note.
		const blockers: Array<{ left: number; right: number; bottom: number }> = [];
		for (const p of layout.placements.values()) {
			if (p.x === frame.x && p.y === frame.y) continue;
			if (p.node.kind === "virtual") continue;
			const pTop = p.y;
			const pBottom = p.y + p.node.height;
			if (pBottom < targetTop || pTop > targetBottom) continue;
			blockers.push({
				left: p.x,
				right: p.x + p.node.width,
				bottom: pBottom,
			});
		}

		let x: number;
		if (position === "left of") {
			const onLeft = blockers
				.filter((b) => b.right <= targetLeft)
				.sort((a, b) => b.right - a.right);
			let right = targetLeft - NOTE_GAP;
			for (const b of onLeft) {
				const proposedLeft = right - noteWidth;
				if (b.right > proposedLeft) {
					right = b.left - NOTE_GAP;
				}
			}
			x = right - noteWidth;
		} else {
			const onRight = blockers
				.filter((b) => b.left >= targetRight)
				.sort((a, b) => a.left - b.left);
			let left = targetRight + NOTE_GAP;
			for (const b of onRight) {
				const proposedRight = left + noteWidth;
				if (b.left < proposedRight) {
					left = b.right + NOTE_GAP;
				}
			}
			x = left;
		}

		// Default Y: vertically centered on target.
		const defaultY = centreY - noteHeight / 2;

		// If any blocker sits in the horizontal channel between target and note,
		// shift the note vertically so the dotted attachment line angles around
		// the blocker rather than appearing to pass through it.
		const noteRight = x + noteWidth;
		const channelLeft = position === "left of" ? noteRight : targetRight;
		const channelRight = position === "left of" ? targetLeft : x;
		let maxBlockerBottom = Number.NEGATIVE_INFINITY;
		let hasInChannel = false;
		for (const b of blockers) {
			if (b.right <= channelLeft || b.left >= channelRight) continue;
			hasInChannel = true;
			if (b.bottom > maxBlockerBottom) maxBlockerBottom = b.bottom;
		}

		if (!hasInChannel) {
			return { x, y: defaultY, shiftedAroundBlocker: false };
		}

		return {
			x,
			y: maxBlockerBottom + 14,
			shiftedAroundBlocker: true,
		};
	}

	/** Place and draw every note, growing `bounds` to hold them. */
	private drawNotes(bounds: Bounds): void {
		const placed: Bounds[] = [];
		for (const note of this.ast.notes) {
			const drawn = this.drawNote(note, placed);
			if (!drawn) continue;
			placed.push(drawn);
			grow(bounds, drawn.x1, drawn.y1, drawn.x2, drawn.y2);
		}
	}

	private drawNote(note: StateNote, placed: Bounds[]): Bounds | undefined {
		const layout = this.layout;
		const target = this.findPlacement(layout, note.state, 0, 0);
		if (!target) return undefined;
		// A note on a nested state goes outside the outermost composite.
		const outer = this.scopesOf(note.state).pop();
		const frame = outer ? this.findPlacement(layout, outer, 0, 0) : undefined;
		const frameBox = frame ?? target;

		const lines = textLines(note.text);
		const w = Math.max(
			120,
			Math.ceil(linesWidth(lines, FONT_SIZE_LABEL)) + NOTE_PAD * 2,
		);
		const h =
			lines.length > 1 ? linesHeight(lines) + NOTE_PAD * 2 : STATE_HEIGHT;
		const targetCenterY = target.y + target.node.height / 2;
		const position = this.computeNotePosition(
			note.position,
			{
				x: frameBox.x,
				y: frameBox.y,
				width: frameBox.node.width,
				height: frameBox.node.height,
			},
			targetCenterY,
			frame !== undefined,
			w,
			h,
			layout,
		);
		const { x, shiftedAroundBlocker } = position;
		// A second note beside the same state goes under the first.
		let y = position.y;
		for (let moved = true; moved;) {
			moved = false;
			for (const other of placed) {
				const apart =
					x >= other.x2 ||
					x + w <= other.x1 ||
					y >= other.y2 + NOTE_STACK_GAP ||
					y + h + NOTE_STACK_GAP <= other.y1;
				if (apart) continue;
				y = other.y2 + NOTE_STACK_GAP;
				moved = true;
			}
		}

		// Dotted attachment line from the note's edge to the target. When the note
		// has been shifted around a blocker, anchor on the rounded corner that
		// faces the note — at the 45° point on the corner curve — so the line
		// terminates exactly on the visible outline.
		const noteCenterY = y + h / 2;
		const cornerInset = RADIUS_COMPOUND * (1 - Math.SQRT1_2); // 45° point on the curve
		let anchorX: number;
		let anchorY: number;
		if (shiftedAroundBlocker && !frame) {
			anchorY = target.y + target.node.height - cornerInset;
			anchorX =
				note.position === "left of"
					? target.x + cornerInset
					: target.x + target.node.width - cornerInset;
		} else {
			anchorY = targetCenterY;
			anchorX =
				note.position === "left of" ? target.x : target.x + target.node.width;
		}
		const noteEdgeX = note.position === "left of" ? x + w : x;
		this.noteParts.push(
			`<line x1="${noteEdgeX}" y1="${noteCenterY}" x2="${anchorX}" y2="${anchorY}" stroke="${COLOR_TEXT_DIM}" stroke-width="1" stroke-dasharray="2,3"/>`,
		);
		this.noteParts.push(
			lines.length > 1
				? stickyNoteLines(x, y, w, h, lines)
				: renderStickyNote({
						x,
						y,
						width: w,
						height: h,
						text: lineText(lines[0]),
					}),
		);
		return { x1: x, y1: y, x2: x + w, y2: y + h };
	}

	private findPlacement(
		layout: LayoutResult,
		id: string,
		offsetX: number,
		offsetY: number,
	): { node: LayoutNode; x: number; y: number } | undefined {
		const direct = layout.placements.get(id);
		if (direct) {
			return {
				node: direct.node,
				x: direct.x + offsetX,
				y: direct.y + offsetY,
			};
		}
		for (const p of layout.placements.values()) {
			const inner = p.node.innerLayout;
			if (!inner) continue;
			const origin = this.innerOrigin(p.node, p.x + offsetX, p.y + offsetY);
			const hit = this.findPlacement(inner, id, origin.x, origin.y);
			if (hit) return hit;
		}
		return undefined;
	}
}

/** Where the text of a transition between scopes goes, by the shape of
 * its path: beside a single drop, in the stretch `gap` where it is outside
 * every box, on the side away from `centre`; above a line across, by its
 * arrowhead; beside the last turn of a jog; beside
 * the upright of a step or a channel. */
function crossLabelAt(
	pts: Pt[],
	gap: [number, number],
	centre: number,
): { x: number; y: number; anchor: TextAnchor } {
	const first = pts[0] as Pt;
	const last = pts[pts.length - 1] as Pt;
	if (pts.length === 2) {
		if (Math.abs(first.x - last.x) < 0.5) {
			// On the side away from the middle, where other arrows are.
			const leftward = first.x < centre - 0.5;
			return {
				x: first.x + (leftward ? -CROSS_LABEL_OFFSET : CROSS_LABEL_OFFSET),
				y: (gap[0] + gap[1]) / 2 + 4,
				anchor: leftward ? "end" : "start",
			};
		}
		// Above the line, at the arrowhead's end of it.
		const rightward = last.x >= first.x;
		return {
			x: last.x + (rightward ? -12 : 12),
			y: first.y - 6,
			anchor: rightward ? "end" : "start",
		};
	}
	const second = pts[1] as Pt;
	const third = pts[2] as Pt;
	if (Math.abs(first.x - second.x) < 0.5) {
		const rightward = last.x >= first.x;
		return {
			x: last.x + (rightward ? -CROSS_LABEL_OFFSET : CROSS_LABEL_OFFSET),
			y: second.y - 5,
			anchor: rightward ? "end" : "start",
		};
	}
	return {
		x: second.x + CROSS_LABEL_OFFSET,
		y: (second.y + third.y) / 2 + 4,
		anchor: "start",
	};
}

function grow(
	bounds: Bounds,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): void {
	bounds.x1 = Math.min(bounds.x1, x1);
	bounds.y1 = Math.min(bounds.y1, y1);
	bounds.x2 = Math.max(bounds.x2, x2);
	bounds.y2 = Math.max(bounds.y2, y2);
}

/** A sticky note holding several lines: the shape `renderStickyNote`
 * draws, with a line of text per line of the note. */
function stickyNoteLines(
	x: number,
	y: number,
	w: number,
	h: number,
	lines: TextLine[],
): string {
	const body = [
		`M ${x} ${y}`,
		`L ${x + w} ${y}`,
		`L ${x + w} ${y + h - NOTE_FOLD}`,
		`L ${x + w - NOTE_FOLD} ${y + h}`,
		`L ${x} ${y + h}`,
		"Z",
	].join(" ");
	const foldTri = [
		`M ${x + w - NOTE_FOLD} ${y + h}`,
		`L ${x + w} ${y + h - NOTE_FOLD}`,
		`L ${x + w - NOTE_FOLD} ${y + h - NOTE_FOLD}`,
		"Z",
	].join(" ");
	return [
		`<path d="${body}" fill="${COLOR_NOTE_FILL}" stroke="${COLOR_NOTE_BORDER}" stroke-width="1"/>`,
		`<path d="${foldTri}" fill="${COLOR_NOTE_FOLD}" stroke="${COLOR_NOTE_BORDER}" stroke-width="1"/>`,
		renderLines(lines, x + w / 2, y + h / 2, ` font-size="${FONT_SIZE_LABEL}"`),
	].join("");
}
