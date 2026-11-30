import type { RenderDiagnostics } from "../../diagnostics.ts";
import { DiagramRenderer } from "../../DiagramRenderer.ts";
import { roundedPath } from "../../edgeRouter.ts";
import { computeFanLanes } from "../../edges.ts";
import {
	inflate,
	labelRect,
	type Pt,
	type Rect,
	rectsOverlap,
	segmentIntersectsRect,
	segmentRect,
} from "../../geometry.ts";
import {
	assignColumnPositions,
	assignRanks,
	barycenterLoneRanks,
	buildSegmentEdges,
	classifyBackEdges,
	insertVirtualNodes,
	reorderRanksByMedian,
} from "../../layout.ts";
import { type Frame, frameOf, isHorizontal } from "../../orientation.ts";
import {
	buildContainmentMap,
	partitionEdgesByScope,
	ROOT_SCOPE,
	type ScopePhantom,
} from "../../scope.ts";
import {
	COLOR_EDGE,
	COLOR_LABEL,
	COLOR_NODE_FILL,
	COLOR_NODE_STROKE,
	COLOR_TEXT,
	FONT_SIZE_LABEL,
	PADDING_OUTER,
} from "../../style.ts";
import {
	declarations,
	mergeAttributes,
	type ShapeLook,
	shapeLook,
	stylesOf,
	wrapClick,
} from "../../styling.ts";
import {
	edgeLabel,
	estimateTextWidth,
	renderCompoundFrame,
	renderStickyNote,
	renderTitle,
	svgEsc,
} from "../../svg.ts";
import { encodeText } from "../../text.ts";
import {
	arrowSource,
	genericText,
	interfaceOf,
	memberDisplay,
	memberSource,
	nameSource,
	relationshipSource,
} from "./classText.ts";
import type {
	ClassDiagramAST,
	ClassMarker,
	ClassMember,
	ClassNamespace,
	ClassNode,
	ClassNote,
	ClassRelationship,
} from "./classTypes.ts";

// ─── Layout constants ────────────────────────────────────────────────────────

const CLASS_HEADER_HEIGHT = 28;
const CLASS_STEREOTYPE_HEIGHT = 14;
/** Distance between the baselines of a class name that runs to two lines. */
const CLASS_TITLE_LINE = 15;
const CLASS_ROW_HEIGHT = 18;
const CLASS_MIN_WIDTH = 140;
const CLASS_SIDE_PAD = 14;
const CLASS_ROW_GAP = 0;
const CLASS_DIVIDER_PAD = 4;
/** The body of a class with no members, drawn only when a style fills it. */
const CLASS_EMPTY_BODY = 18;
/** Radius of a lollipop interface's circle. */
const LOLLIPOP_RADIUS = 6;
/** Height of an interface: its circle, then its name. */
const INTERFACE_HEIGHT = LOLLIPOP_RADIUS * 2 + 18;
const INTERFACE_MIN_WIDTH = 28;
/** Height of an interface in a diagram that flows sideways: its circle,
 * with its name beside it. */
const INTERFACE_SIDEWAYS_HEIGHT = 18;
/** Room kept in a sideways rank gap beyond the longest label in it. */
const RANK_LABEL_PAD = 24;
/** Distance between the baselines of a relationship label's lines. */
const LABEL_LINE_HEIGHT = 13;
const NOTE_WIDTH = 220;
const NOTE_LINE_HEIGHT = 16;
const NOTE_PADDING = 10;
const RANK_GAP_Y = 70;
const NODE_GAP_X = 60;

/** Namespace container metrics, mirroring the flowchart subgraph + state
 * compound-state values so the visual language stays consistent. */
const COMPOUND_HEADER = 26;
const COMPOUND_TOP_INNER_PAD = 12;
const COMPOUND_BOTTOM_PAD = 14;
const COMPOUND_SIDE_PAD = 24;

// ─── Marker definitions (one per relationship arrowhead) ────────────────────

const MARKER_IDS = {
	arrow: "class-arrow",
	triangle: "class-triangle",
	diamondFilled: "class-diamond-filled",
	diamondHollow: "class-diamond-hollow",
} as const;

// ─── Layout types ────────────────────────────────────────────────────────────

interface LayoutNode {
	/** A class's id, or the key of a namespace or an interface (see
	 * `namespaceKey`). */
	id: string;
	kind: "class" | "virtual" | "namespace" | "interface";
	width: number;
	height: number;
	class?: ClassNode;
	/** Inner layout for `kind: "namespace"`. */
	innerLayout?: LayoutResult;
	/** Display label for namespace headers and interfaces. */
	label?: string;
	/** For `kind: "interface"`: true when its class is below it, so its
	 * circle goes at the bottom. */
	above?: boolean;
}

/** A relationship as the layout sees it: the two things it joins, by layout
 * key, in the order written. `from` sits above `to`. */
interface Wire {
	from: string;
	to: string;
	/** The interface a lollipop ends on, when the relationship has one,
	 * and whether it is the `from` end, above its class. */
	interface?: { key: string; label: string; above: boolean };
}

/** A namespace's key in the layout. A class is keyed by its id, and no id
 * holds a backtick, so `namespace Order { class Order }` gives two keys. */
const namespaceKey = (id: string) => `\`${id}`;
/** An interface's key in the layout. */
const interfaceKey = (id: string) => `\`\`${id}`;

interface InternalEdge {
	from: string;
	to: string;
	isBack: boolean;
	chain?: string[];
	original: ClassRelationship;
	/** Phantom edges represent cross-scope relationships at their LCA scope
	 * so the parent's ranking pass treats the namespace containers as proper
	 * upstream/downstream partners. Phantoms are never rendered — the real
	 * cross-scope path is drawn separately. */
	phantom?: boolean;
}

interface LayoutResult {
	placements: Map<string, Placement>;
	edges: InternalEdge[];
	/** How far the boxes alone reach across the flow, in flow space. */
	contentAcross: number;
	/** The scope's size on the screen, with room beside the boxes for
	 * back-edge channels and self loops. */
	width: number;
	height: number;
}

/** An edge's route: forward edges drop from source bottom to target top;
 * back edges go up a channel beside their scope; self loops sit on the
 * node's right. */
interface EdgePath {
	kind: "forward" | "back" | "self";
	pts: Pt[];
	/** The channel's x, for back edges, and the x right of every channel
	 * of the scope, where its label goes. */
	channelX?: number;
	labelX?: number;
}

interface Placement {
	node: LayoutNode;
	x: number;
	y: number;
	cx: number;
	cy: number;
}

interface NotePlacement {
	note: ClassNote;
	/** Body text wrapped to the note's content width. */
	bodyLines: string[];
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Text placed beside an edge: its label and cardinalities. */
interface EdgeDecoration {
	x: number;
	y: number;
	text: string;
	anchor: "start" | "middle" | "end";
}

/** Something an edge must not pass through: a class box, or the label on
 * a namespace header. In root coordinates. */
interface Obstacle {
	id: string;
	rect: Rect;
}

/** How far an edge keeps from a box it routes beside. */
const EDGE_CLEARANCE = 12;
/** How far above a target (or below a source) the second jog of a detour
 * runs. */
const DETOUR_JOG = 14;
/** Spacing between back-edge channels beside one scope. */
const CHANNEL_STEP = 16;
/** How far a self loop reaches out from its node. */
const SELF_REACH = 24;
/** Room kept right of a scope's boxes for its channels' labels. */
const CHANNEL_LABEL_ROOM = 48;

// ─── Renderer ────────────────────────────────────────────────────────────────

export class ClassRenderer extends DiagramRenderer<ClassDiagramAST> {
	private readonly containing: Map<string, string>;
	/** Each relationship as written, by layout key. */
	private readonly wires = new Map<ClassRelationship, Wire>();
	/** How each class is painted. */
	private readonly paints = new Map<ClassNode, ClassPaint>();
	private readonly edgesByScope: Map<string, ClassRelationship[]>;
	private readonly crossScopeEdges: ClassRelationship[];
	private readonly phantomsByScope: Map<
		string,
		ScopePhantom<ClassRelationship>[]
	>;
	private readonly layout: LayoutResult;
	/** Per-relationship fan-out / fan-in lane X positions, in ROOT
	 * coordinates. Covers all relationships across all scopes (including
	 * cross-scope), so when several edges share a source or target their
	 * exit/entry X's don't collide. */
	private readonly fanOutX: Map<ClassRelationship, number>;
	private readonly fanInX: Map<ClassRelationship, number>;
	/** How the diagram's flow lies on the screen. */
	private readonly frame: Frame;
	/** Every class box and namespace label, in flow space. */
	private readonly obstacles: Obstacle[];
	/** The same, on the screen. */
	private readonly screenObstacles: Obstacle[];
	/** Each relationship's path, on the screen, in paint order. */
	private readonly edgeGeoms: Map<ClassRelationship, EdgePath>;
	/** Each relationship's label and cardinalities, placed clear of boxes,
	 * other labels, and other edges where there is room. */
	private readonly decorations: Map<ClassRelationship, EdgeDecoration[]>;
	/** Relationships the layout ranked against: drawn up a channel. */
	private readonly backRels = new Set<ClassRelationship>();
	/** The scope each relationship is routed in: its own, or the lowest
	 * scope containing both ends. */
	private readonly scopeOf = new Map<ClassRelationship, string>();
	/** Channels handed out so far, per scope, and how many each has. */
	private readonly channels = new Map<string, number>();
	private readonly channelCount = new Map<string, number>();
	protected readonly width: number;
	protected readonly height: number;

	constructor(ast: ClassDiagramAST) {
		super(ast);
		for (const c of ast.classes) this.paints.set(c, paintOf(ast, c));
		this.containing = this.buildContainment();
		for (const r of ast.relationships) this.wires.set(r, this.wireOf(r));
		const partitioned = partitionEdgesByScope(
			ast.relationships,
			this.containing,
			(r) => {
				const w = this.wire(r);
				return { from: w.from, to: w.to };
			},
		);
		this.edgesByScope = partitioned.byScope;
		this.crossScopeEdges = partitioned.crossScope;
		this.phantomsByScope = partitioned.phantomsByScope;
		this.layout = this.layoutScope(ROOT_SCOPE);
		// The boxes are on the screen now. Edges are routed in flow space,
		// where ranks run down the page whatever `direction` says, and are
		// then turned onto the screen like the boxes were.
		this.frame = frameOf(ast.direction, this.layout.width, this.layout.height);
		const lanes = this.computeFanLanes();
		this.fanOutX = lanes.out;
		this.fanInX = lanes.in;
		this.screenObstacles = this.collectObstacles(this.layout, 0, 0);
		this.obstacles = this.screenObstacles.map((o) => {
			const { x, y, w, h } = o.rect;
			const box = this.frame.toFlow({ x, y, width: w, height: h });
			return {
				id: o.id,
				rect: { x: box.x, y: box.y, w: box.width, h: box.height },
			};
		});
		this.edgeGeoms = new Map(
			[...this.computeEdgeGeometry()].map(([r, path]) => [
				r,
				{
					...path,
					pts: path.pts.map((pt) => {
						const [x, y] = this.frame.toScreen(pt.x, pt.y);
						return { x, y };
					}),
				},
			]),
		);
		this.decorations = this.placeDecorations();
		this.notePlacements = this.layoutNotes();
		// Canvas takes the larger of the class layout's footprint and the
		// notes band that sits beneath it.
		const notesBottom = this.notePlacements.reduce(
			(acc, n) => Math.max(acc, n.y + n.height),
			0,
		);
		this.width =
			Math.max(this.layout.width, this.maxNoteRowWidth()) + PADDING_OUTER * 2;
		this.height =
			Math.max(this.layout.height, notesBottom) +
			this.topOffset() +
			PADDING_OUTER;
	}

	/** What each class and namespace sits in, by layout key. A namespace
	 * holds its classes and the namespaces declared inside it. */
	private buildContainment(): Map<string, string> {
		const scopes = this.ast.namespaces.map((ns) => ({
			id: namespaceKey(ns.id),
			children: [
				...ns.classes,
				...this.ast.namespaces
					.filter((child) => child.parent === ns.id)
					.map((child) => namespaceKey(child.id)),
			],
		}));
		return buildContainmentMap(scopes);
	}

	/** A relationship by layout key. A lollipop with nothing on its other
	 * end stops at an interface, which sits in the namespace of its class. */
	private wireOf(r: ClassRelationship): Wire {
		const wire: Wire = { from: r.from, to: r.to };
		const face = interfaceOf(this.ast, r);
		if (!face) return wire;
		const key = interfaceKey(face.interface.id);
		const above = face.end === "from";
		wire.interface = { key, label: face.interface.label, above };
		if (above) wire.from = key;
		else wire.to = key;
		const scope = this.containing.get(face.interface.class);
		if (scope) this.containing.set(key, scope);
		return wire;
	}

	private wire(r: ClassRelationship): Wire {
		return this.wires.get(r) as Wire;
	}

	/** Where each note goes, on the screen: beside the class it is for when
	 * there is room, otherwise in a row below the diagram. A note for a
	 * class is captioned with the class's name, and joined to it by a
	 * leader when one can be drawn without crossing a box. */
	private readonly notePlacements: NotePlacement[];

	private layoutNotes(): NotePlacement[] {
		const out: NotePlacement[] = [];
		if (this.ast.notes.length === 0) return out;

		// Occupied rectangles: every top-level class box and every namespace
		// rectangle (namespaces cover their inner classes already), and every
		// edge segment, so a note never sits on a line. Notes are added as
		// they're placed so subsequent notes can't overlap earlier ones.
		const occupied: Rect[] = [];
		for (const p of this.layout.placements.values()) {
			if (p.node.kind === "virtual") continue;
			occupied.push({
				x: p.x,
				y: p.y,
				w: p.node.width,
				h: p.node.height,
			});
		}
		for (const { pts } of this.edgeGeoms.values()) {
			for (let i = 1; i < pts.length; i++) {
				const a = pts[i - 1] as Pt;
				const b = pts[i] as Pt;
				occupied.push(segmentRect(a, b, 6));
			}
		}

		for (const note of this.ast.notes) {
			const lines = wrapNoteText(note.text, NOTE_WIDTH - NOTE_PADDING * 2);
			// A note for a class carries the class's name as a caption, so
			// the tie reads wherever the note finds room.
			const h =
				(lines.length + (note.target ? 1 : 0)) * NOTE_LINE_HEIGHT +
				NOTE_PADDING * 2;
			const rect = this.findNotePlacement(note, h, occupied);
			out.push({
				note,
				bodyLines: lines,
				x: rect.x,
				y: rect.y,
				width: NOTE_WIDTH,
				height: h,
			});
			occupied.push(rect);
		}
		return out;
	}

	/** Pick a position for a single note. Preferred slots (in order):
	 *   1. Immediately right of the target's outer ancestor.
	 *   2. Right of any other class on the same row.
	 *   3. Below the target's outer ancestor.
	 *   4. A row below the entire layout, packed left-to-right.
	 *
	 * For each candidate the function verifies the note's rectangle doesn't
	 * intersect any occupied rect; the first fitting candidate wins. */
	private findNotePlacement(
		note: ClassNote,
		h: number,
		occupied: ReadonlyArray<Rect>,
	): Rect {
		const GAP = 18;
		const candidates: Rect[] = [];

		if (note.target) {
			const outer = this.outerBoxFor(note.target);
			if (outer) {
				// Aligned with the target's top, immediately right.
				candidates.push({
					x: outer.x + outer.w + GAP,
					y: outer.y,
					w: NOTE_WIDTH,
					h,
				});
				// Right but vertically centred — useful when the target is tall.
				candidates.push({
					x: outer.x + outer.w + GAP,
					y: outer.y + Math.max(0, (outer.h - h) / 2),
					w: NOTE_WIDTH,
					h,
				});
				// Below the target.
				candidates.push({
					x: outer.x,
					y: outer.y + outer.h + GAP,
					w: NOTE_WIDTH,
					h,
				});
				// Right of every box on the same row (some other class may sit
				// directly to the right of the target with empty space further
				// along — try those slots too).
				const sameRowBoxes = occupied
					.filter(
						(o) =>
							!rectsAreSame(o, outer) &&
							rangesOverlap(o.y, o.y + o.h, outer.y, outer.y + outer.h),
					)
					.sort((a, b) => a.x - b.x);
				for (const o of sameRowBoxes) {
					candidates.push({
						x: o.x + o.w + GAP,
						y: outer.y,
						w: NOTE_WIDTH,
						h,
					});
				}
			}
		}

		// Fallback: pack below the layout in a row, picking up where the
		// previous fallback notes left off.
		const fallbackY = this.layout.height + GAP * 2;
		let fallbackX = 0;
		for (const r of occupied) {
			if (r.y >= fallbackY - GAP) {
				fallbackX = Math.max(fallbackX, r.x + r.w + GAP);
			}
		}
		candidates.push({ x: fallbackX, y: fallbackY, w: NOTE_WIDTH, h });

		for (const c of candidates) {
			if (!overlapsAny(c, occupied)) return c;
		}
		// Last resort — use the final fallback even if it overlaps, so the
		// note still renders somewhere.
		return candidates[candidates.length - 1] as Rect;
	}

	/** Compute fan-out and fan-in X positions over every relationship in the
	 * AST. Anchors are looked up in flow space via `placed` so
	 * cross-scope edges (which terminate on inner nodes) participate
	 * alongside same-scope edges — without this, a target with both
	 * in-scope and cross-scope inbound arrows would collide their entry X's
	 * at the target's center. */
	private computeFanLanes(): {
		out: Map<ClassRelationship, number>;
		in: Map<ClassRelationship, number>;
	} {
		const anchorOf = (id: string) => {
			const p = this.placed(id);
			if (!p) return undefined;
			return { x: p.x, width: p.node.width, cx: p.cx };
		};
		const aimAt = (id: string) => this.placed(id)?.cx;
		const fanOut = computeFanLanes<ClassRelationship>({
			edges: this.ast.relationships,
			groupBy: (r) => this.wire(r).from,
			anchor: anchorOf,
			aimAt: (r) => aimAt(this.wire(r).to),
		});
		const fanIn = computeFanLanes<ClassRelationship>({
			edges: this.ast.relationships,
			groupBy: (r) => this.wire(r).to,
			anchor: anchorOf,
			aimAt: (r) => aimAt(this.wire(r).from),
		});
		return { out: fanOut, in: fanIn };
	}

	/** The outermost root-level rectangle that contains the target id —
	 * either the target's enclosing namespace bbox (if any), or the target
	 * class's own bbox. */
	private outerBoxFor(id: string): Rect | undefined {
		let outerId = id;
		for (let depth = 0; depth < 64; depth++) {
			const scope = this.containing.get(outerId);
			if (!scope || scope === ROOT_SCOPE) break;
			outerId = scope;
		}
		const p = this.layout.placements.get(outerId);
		if (!p) return undefined;
		return { x: p.x, y: p.y, w: p.node.width, h: p.node.height };
	}

	private maxNoteRowWidth(): number {
		let max = 0;
		for (const np of this.notePlacements) {
			max = Math.max(max, np.x + np.width);
		}
		return max;
	}

	protected override renderDefs(): string {
		return [
			markerArrow(MARKER_IDS.arrow),
			markerTriangle(MARKER_IDS.triangle),
			markerDiamond(MARKER_IDS.diamondFilled, COLOR_EDGE),
			markerDiamond(MARKER_IDS.diamondHollow, COLOR_NODE_FILL),
		].join("");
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

		// Layer order: namespace backgrounds → edges → class boxes → notes.
		// Edges paint before boxes so the line endpoints tuck under the class
		// outline; namespace cards paint first so everything sits on top.
		this.renderCompoundBackgrounds(this.layout, 0, 0, inner);
		for (const [r, path] of this.edgeGeoms) this.renderEdge(r, path, inner);
		this.renderClassBoxesRecursive(this.layout, 0, 0, inner);
		this.renderNotes(inner);

		return [
			`<g transform="translate(${PADDING_OUTER}, ${topOffset})">`,
			...inner,
			`</g>`,
		].join("\n");
	}

	/** The diagram as source that reads back to the same AST. Namespaces are
	 * written nested with their classes inside, and classes with their
	 * members in a body, wherever that gives back the order things were
	 * first named in; where it cannot, the classes are named up front and
	 * a namespace is opened again for what belongs in it. */
	toPlaintext(): string {
		const ast = this.ast;
		const head: string[] = [];
		if (ast.title) {
			const quoted = /^(".*"|'.*')$/.test(ast.title);
			head.push(
				"---",
				`title: ${quoted ? `"${ast.title}"` : ast.title}`,
				"---",
			);
		}
		head.push("classDiagram");
		if (ast.direction !== "TB") head.push(`  direction ${ast.direction}`);
		if (ast.accTitle) head.push(`  accTitle: ${ast.accTitle}`);
		if (ast.accDescr?.includes("\n")) {
			head.push(
				"  accDescr {",
				...ast.accDescr.split("\n").map((line) => `    ${line}`),
				"  }",
			);
		} else if (ast.accDescr) {
			head.push(`  accDescr: ${ast.accDescr}`);
		}

		const lines: string[] = [];
		const classIndex = new Map(ast.classes.map((c, i) => [c.id, i]));
		const classById = new Map(ast.classes.map((c) => [c.id, c]));
		const owned = new Set(ast.namespaces.flatMap((ns) => ns.classes));
		const namespaceById = new Map(ast.namespaces.map((ns) => [ns.id, ns]));
		const parentOf = (ns: ClassNamespace) =>
			ns.parent === undefined ? undefined : namespaceById.get(ns.parent);
		const childrenOf = (parent: ClassNamespace | undefined) =>
			ast.namespaces.filter((ns) => parentOf(ns) === parent);
		/** The order classes come to exist in when the text is read. */
		const declared: string[] = [];
		/** `Name : member` lines for members a body cannot hold. */
		let deferred: string[] = [];
		const flush = () => {
			lines.push(...deferred);
			deferred = [];
		};

		const emitClass = (cls: ClassNode, indent: string) => {
			declared.push(cls.id);
			const name = nameSource(cls.id);
			let decl = `${indent}class ${name}`;
			if (cls.typeParam !== undefined) decl += `~${cls.typeParam}~`;
			if (cls.label !== undefined) decl += `["${encodeText(cls.label)}"]`;
			const styleClass = cls.classes?.[0];
			if (styleClass) decl += `:::${styleClass}`;
			const body = cls.annotations.map((annotation) => `<<${annotation}>>`);
			// A body ends at the first brace, so a member with one in it,
			// and those after it, are `Name : member` lines instead.
			let spilled = false;
			for (const m of cls.members) {
				const source = memberSource(m);
				spilled ||= /[{}]/.test(source);
				if (spilled) deferred.push(`  ${name} : ${source}`);
				else body.push(source);
			}
			if (body.length === 0) {
				lines.push(decl);
				return;
			}
			lines.push(`${decl} {`);
			for (const line of body) lines.push(`${indent}  ${line}`);
			lines.push(`${indent}}`);
		};
		const noteLine = (note: ClassNote) =>
			note.target === undefined
				? `note "${encodeText(note.text)}"`
				: `note for ${nameSource(note.target)} "${encodeText(note.text)}"`;
		/** A namespace's own name: its id without its parent's. */
		const ownName = (ns: ClassNamespace) => {
			const parent = parentOf(ns);
			return parent ? ns.id.slice(parent.id.length + 1) : ns.id;
		};
		const namespaceHead = (ns: ClassNamespace) => {
			const name = ownName(ns);
			const label = ns.label === name ? "" : `["${encodeText(ns.label)}"]`;
			return `namespace ${nameSource(name)}${label} {`;
		};
		/** Lines inside a namespace, with a block for it and for each
		 * namespace it is in around them. */
		const inNamespace = (
			ns: ClassNamespace,
			emit: (indent: string) => void,
		) => {
			const path: ClassNamespace[] = [];
			for (
				let at: ClassNamespace | undefined = ns;
				at && !path.includes(at);
				at = parentOf(at)
			) {
				path.unshift(at);
			}
			for (const [depth, part] of path.entries()) {
				lines.push(`${"  ".repeat(depth + 1)}${namespaceHead(part)}`);
			}
			emit("  ".repeat(path.length + 1));
			for (let depth = path.length; depth > 0; depth--) {
				lines.push(`${"  ".repeat(depth)}}`);
			}
		};

		const nested = (parent: ClassNamespace | undefined): ClassNamespace[] =>
			childrenOf(parent).flatMap((ns) => [ns, ...nested(ns)]);
		const tree = nested(undefined);
		// Namespaces opened in the order nesting gives are written nested.
		const nestable =
			tree.length === ast.namespaces.length &&
			tree.every((ns, i) => ns === ast.namespaces[i]);
		const notesIn = (ns: ClassNamespace) =>
			ast.notes.filter((note) => note.namespace === ns.id);
		const rootNotes = ast.notes.filter(
			(note) =>
				note.namespace === undefined || !namespaceById.has(note.namespace),
		);
		// Notes go inside their namespace when that keeps their order.
		const notesInside =
			nestable &&
			[...tree.flatMap(notesIn), ...rootNotes].every(
				(note, i) => note === ast.notes[i],
			);
		const classesOf = (ns: ClassNamespace) =>
			ns.classes.flatMap((id) => classById.get(id) ?? []);
		const firstOwnClass = (ns: ClassNamespace) =>
			Math.min(
				Number.POSITIVE_INFINITY,
				...ns.classes.map(
					(id) => classIndex.get(id) ?? Number.POSITIVE_INFINITY,
				),
			);
		const firstClass = (ns: ClassNamespace): number =>
			Math.min(firstOwnClass(ns), ...childrenOf(ns).map(firstClass));
		const hasContent = (ns: ClassNamespace): boolean =>
			ns.classes.length > 0 ||
			(notesInside && notesIn(ns).length > 0) ||
			childrenOf(ns).some(hasContent);
		/** Classes and namespace blocks, each namespace after the classes
		 * named before any of its own. */
		const emitScope = (
			classes: ClassNode[],
			namespaces: ClassNamespace[],
			indent: string,
			first: (ns: ClassNamespace) => number,
			emitNamespace: (ns: ClassNamespace, indent: string) => void,
		) => {
			let next = 0;
			for (const ns of namespaces) {
				const before = first(ns);
				while (
					next < classes.length &&
					(classIndex.get((classes[next] as ClassNode).id) ?? 0) < before
				) {
					emitClass(classes[next++] as ClassNode, indent);
				}
				emitNamespace(ns, indent);
			}
			while (next < classes.length) {
				emitClass(classes[next++] as ClassNode, indent);
			}
		};
		const rootClasses = ast.classes.filter((c) => !owned.has(c.id));

		if (nestable) {
			const emitNamespace = (ns: ClassNamespace, indent: string) => {
				if (!hasContent(ns)) return;
				lines.push(`${indent}${namespaceHead(ns)}`);
				const inner = `${indent}  `;
				emitScope(
					classesOf(ns),
					childrenOf(ns),
					inner,
					firstClass,
					emitNamespace,
				);
				if (notesInside) {
					for (const note of notesIn(ns))
						lines.push(`${inner}${noteLine(note)}`);
				}
				lines.push(`${indent}}`);
				if (!parentOf(ns)) flush();
			};
			emitScope(
				rootClasses,
				childrenOf(undefined),
				"  ",
				firstClass,
				emitNamespace,
			);
		} else {
			// Otherwise each namespace with classes is opened on its own,
			// inside the ones it is in, in the order they were first opened.
			const emitNamespace = (ns: ClassNamespace) => {
				if (ns.classes.length === 0) return;
				inNamespace(ns, (indent) => {
					for (const cls of classesOf(ns)) emitClass(cls, indent);
				});
				flush();
			};
			emitScope(
				rootClasses,
				ast.namespaces,
				"  ",
				firstOwnClass,
				emitNamespace,
			);
		}
		flush();

		// Classes first named in a relationship, or in a namespace further
		// down than their turn, are named up front to keep their order.
		const inOrder =
			declared.length === ast.classes.length &&
			declared.every((id, i) => id === ast.classes[i]?.id);
		const preamble = inOrder
			? []
			: ast.classes.map((c) => `  class ${nameSource(c.id)}`);

		for (const r of ast.relationships) {
			lines.push(`  ${relationshipSource(ast, r)}`);
		}
		for (const note of ast.notes) {
			const ns =
				note.namespace === undefined
					? undefined
					: namespaceById.get(note.namespace);
			if (!ns) {
				lines.push(`  ${noteLine(note)}`);
			} else if (!notesInside) {
				inNamespace(ns, (indent) => lines.push(`${indent}${noteLine(note)}`));
			}
		}

		const styleList = (styles: string[]) =>
			styles.map((style) => style.replace(/,/g, "\\,")).join(",");
		for (const [name, styles] of Object.entries(ast.classDefs)) {
			lines.push(`  classDef ${name} ${styleList(styles)}`);
		}
		for (const cls of ast.classes) {
			const name = nameSource(cls.id);
			for (const styleClass of (cls.classes ?? []).slice(1)) {
				lines.push(`  cssClass "${cls.id}" ${styleClass}`);
			}
			if (cls.styles?.length) {
				lines.push(`  style ${name} ${styleList(cls.styles)}`);
			}
			const click = cls.click;
			if (!click) continue;
			// The tooltip is written once, on the first of the two.
			const tooltip = click.tooltip ? ` "${encodeText(click.tooltip)}"` : "";
			if (click.href !== undefined) {
				lines.push(
					`  link ${name} "${encodeText(click.href)}"${tooltip}${click.target ? ` ${click.target}` : ""}`,
				);
			}
			const tip = click.href === undefined ? tooltip : "";
			if (click.callback !== undefined && click.callbackArgs !== undefined) {
				lines.push(
					`  click ${name} call ${click.callback}(${click.callbackArgs})${tip}`,
				);
			} else if (click.callback !== undefined) {
				lines.push(`  callback ${name} "${encodeText(click.callback)}"${tip}`);
			}
		}
		return [...head, ...preamble, ...lines].join("\n");
	}

	// ─── Recursive scope layout ──────────────────────────────────────────────

	/** Lay out one scope: its classes, its interfaces, and each namespace in
	 * it as a box already laid out. The pipeline lays ranks out down the
	 * page; a diagram that flows sideways is laid out with its boxes on
	 * their sides, and the result is turned onto the screen at the end. */
	private layoutScope(scopeId: string): LayoutResult {
		const layoutNodes: LayoutNode[] = [];
		const dir = this.ast.direction;
		const horizontal = isHorizontal(dir);

		const wires = [...this.wires.values()];
		for (const c of this.ast.classes) {
			if ((this.containing.get(c.id) ?? ROOT_SCOPE) !== scopeId) continue;
			layoutNodes.push({
				id: c.id,
				kind: "class",
				width: classWidth(c),
				height: classHeight(c, this.paints.get(c)?.filled === true),
				class: c,
			});
		}

		// A lollipop's interface: a circle and a name, placed like a class.
		for (const { interface: face } of wires) {
			if (!face) continue;
			if ((this.containing.get(face.key) ?? ROOT_SCOPE) !== scopeId) continue;
			const label = genericText(face.label);
			const labelW = Math.ceil(estimateTextWidth(label, FONT_SIZE_LABEL));
			// The name goes under or over the circle, or beside it when
			// the diagram flows sideways.
			layoutNodes.push({
				id: face.key,
				kind: "interface",
				width: horizontal
					? LOLLIPOP_RADIUS * 2 + 6 + labelW
					: Math.max(INTERFACE_MIN_WIDTH, labelW + 8),
				height: horizontal ? INTERFACE_SIDEWAYS_HEIGHT : INTERFACE_HEIGHT,
				label,
				above: face.above,
			});
		}

		for (const ns of this.ast.namespaces) {
			const key = namespaceKey(ns.id);
			if ((this.containing.get(key) ?? ROOT_SCOPE) !== scopeId) continue;
			const innerLayout = this.layoutScope(key);
			const labelText = oneLine(ns.label);
			const labelW =
				Math.ceil(estimateTextWidth(labelText)) + COMPOUND_SIDE_PAD * 2;
			const innerW = Math.max(innerLayout.width, labelW);
			const compoundW = innerW + COMPOUND_SIDE_PAD * 2;
			const compoundH =
				innerLayout.height +
				COMPOUND_HEADER +
				COMPOUND_TOP_INNER_PAD +
				COMPOUND_BOTTOM_PAD;
			layoutNodes.push({
				id: key,
				kind: "namespace",
				width: compoundW,
				height: compoundH,
				innerLayout,
				label: labelText,
			});
		}

		if (horizontal) {
			for (const n of layoutNodes) {
				[n.width, n.height] = [n.height, n.width];
			}
		}
		for (const n of layoutNodes) {
			if (n.kind !== "class") continue;
			// Wide enough across the flow that every edge sharing a side
			// gets a lane of its own (see `computeFanLanes`).
			const degree = Math.max(
				wires.filter((w) => w.to === n.id).length,
				wires.filter((w) => w.from === n.id).length,
			);
			n.width = Math.max(n.width, (degree - 1) * 18 + 12 * 2 + 8);
		}

		// An edge runs from the class written first to the one written
		// second, whichever way its arrow points: that is the order Mermaid
		// ranks them in.
		const scopeRels = this.edgesByScope.get(scopeId) ?? [];
		const internalEdges: InternalEdge[] = scopeRels.map((r) => ({
			from: this.wire(r).from,
			to: this.wire(r).to,
			isBack: false,
			original: r,
		}));
		for (const ph of this.phantomsByScope.get(scopeId) ?? []) {
			internalEdges.push({
				from: ph.from,
				to: ph.to,
				isBack: false,
				original: ph.original,
				phantom: true,
			});
		}

		const back = classifyBackEdges(layoutNodes, internalEdges);
		for (const e of internalEdges) {
			if (back.has(e) || e.from === e.to) e.isBack = true;
			this.scopeOf.set(e.original, scopeId);
			if (e.isBack && !this.isSelf(e.original)) this.backRels.add(e.original);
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

		reorderRanksByMedian(groups, sortedRanks, segmentEdges, () => 0);

		// Sideways, an edge's label and cardinalities lie along the gap
		// between two ranks, so the gap is at least as long as the longest
		// of them, end to end.
		const along = (text: string | undefined) =>
			text ? blockWidth(text) + 8 : 0;
		const longestLabel = Math.max(
			0,
			...scopeRels.map(
				(r) =>
					along(r.label) + along(r.fromCardinality) + along(r.toCardinality),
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
		// Lone ranks may have moved past the column width.
		let contentAcross = width;
		for (const p of placements.values()) {
			if (p.node.kind === "virtual") continue;
			contentAcross = Math.max(contentAcross, p.x + p.node.width);
		}

		// Back edges climb channels right of the boxes, with their labels
		// beside them; self loops reach out from a node's right.
		const backCount = internalEdges.filter(
			(e) => e.isBack && e.from !== e.to,
		).length;
		this.channelCount.set(scopeId, backCount);
		const selfCount = internalEdges.filter((e) => e.from === e.to).length;
		const reserve = Math.max(
			backCount > 0
				? EDGE_CLEARANCE + backCount * CHANNEL_STEP + CHANNEL_LABEL_ROOM
				: 0,
			selfCount > 0 ? SELF_REACH + CHANNEL_LABEL_ROOM : 0,
		);
		const result: LayoutResult = {
			placements,
			edges: internalEdges,
			contentAcross,
			width: contentAcross + reserve,
			height,
		};
		if (dir !== "TB") this.orient(result);
		return result;
	}

	/** Turn a scope laid out down the page onto the direction the diagram
	 * flows: its boxes go where they belong on the screen, the right way
	 * up again. */
	private orient(result: LayoutResult): void {
		const horizontal = isHorizontal(this.ast.direction);
		const width = horizontal ? result.height : result.width;
		const height = horizontal ? result.width : result.height;
		const frame = frameOf(this.ast.direction, width, height);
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
		result.width = width;
		result.height = height;
	}

	/** Where something is in flow space, by layout key: the space edges are
	 * routed in, with ranks running down the page. */
	private placed(
		id: string,
	):
		| { node: LayoutNode; x: number; y: number; cx: number; cy: number }
		| undefined {
		const p = this.findPlacement(this.layout, id, 0, 0);
		if (!p || this.frame.dir === "TB") return p;
		const box = this.frame.toFlow({
			x: p.x,
			y: p.y,
			width: p.node.width,
			height: p.node.height,
		});
		return {
			node: { ...p.node, width: box.width, height: box.height },
			x: box.x,
			y: box.y,
			cx: box.x + box.width / 2,
			cy: box.y + box.height / 2,
		};
	}

	private isSelf(r: ClassRelationship): boolean {
		const w = this.wire(r);
		return w.from === w.to;
	}

	/** How far a scope's boxes reach across the flow, in flow space: back
	 * edges climb channels past it. */
	private contentRight(scopeId: string): number {
		if (scopeId === ROOT_SCOPE) return this.layout.contentAcross;
		const p = this.placed(scopeId);
		const inner = p?.node.innerLayout;
		if (!p || !inner) return this.layout.contentAcross;
		// A namespace's contents start below its header on the screen,
		// which is across the flow when the diagram runs sideways.
		const inset = isHorizontal(this.ast.direction)
			? COMPOUND_HEADER + COMPOUND_TOP_INNER_PAD
			: COMPOUND_SIDE_PAD;
		return p.x + inset + inner.contentAcross;
	}

	/** Recursive placement lookup. Walks compound `innerLayout`s and returns
	 * the placement in root coordinates, accounting for each compound's
	 * header + padding offset. */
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
			if (p.node.kind === "namespace" && p.node.innerLayout) {
				const childOX = p.x + offsetX + COMPOUND_SIDE_PAD;
				const childOY =
					p.y + offsetY + COMPOUND_HEADER + COMPOUND_TOP_INNER_PAD;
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

	// ─── Rendering passes ────────────────────────────────────────────────────

	private renderCompoundBackgrounds(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
		out: string[],
	): void {
		for (const p of layout.placements.values()) {
			if (p.node.kind !== "namespace") continue;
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
					y + COMPOUND_HEADER + COMPOUND_TOP_INNER_PAD,
					out,
				);
			}
		}
	}

	private renderClassBoxesRecursive(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
		out: string[],
	): void {
		for (const p of layout.placements.values()) {
			if (p.node.kind === "class" && p.node.class) {
				this.renderClassBox(
					{
						node: p.node,
						x: p.x + offsetX,
						y: p.y + offsetY,
						cx: p.cx + offsetX,
						cy: p.cy + offsetY,
					},
					p.node.class,
					out,
				);
			} else if (p.node.kind === "interface") {
				this.renderInterface(p.node, p.x + offsetX, p.y + offsetY, out);
			} else if (p.node.kind === "namespace" && p.node.innerLayout) {
				this.renderClassBoxesRecursive(
					p.node.innerLayout,
					p.x + offsetX + COMPOUND_SIDE_PAD,
					p.y + offsetY + COMPOUND_HEADER + COMPOUND_TOP_INNER_PAD,
					out,
				);
			}
		}
	}

	/** Every class box and namespace label in `layout`, in root
	 * coordinates. Namespace frames themselves are not obstacles: an edge
	 * into a namespace has to cross its border somewhere. */
	private collectObstacles(
		layout: LayoutResult,
		offsetX: number,
		offsetY: number,
	): Obstacle[] {
		const out: Obstacle[] = [];
		for (const p of layout.placements.values()) {
			const x = p.x + offsetX;
			const y = p.y + offsetY;
			if (p.node.kind === "class" || p.node.kind === "interface") {
				out.push({
					id: p.node.id,
					rect: { x, y, w: p.node.width, h: p.node.height },
				});
			} else if (p.node.kind === "namespace" && p.node.innerLayout) {
				const label = p.node.label ?? p.node.id;
				const labelW = Math.ceil(estimateTextWidth(label)) + 8;
				out.push({
					id: `${p.node.id}#label`,
					rect: {
						x: x + p.node.width / 2 - labelW / 2,
						y,
						w: labelW,
						h: COMPOUND_HEADER,
					},
				});
				// The frame itself: in the way of an edge that connects
				// nothing inside it (see `blockers`).
				out.push({
					id: `${p.node.id}#frame`,
					rect: { x, y, w: p.node.width, h: p.node.height },
				});
				out.push(
					...this.collectObstacles(
						p.node.innerLayout,
						x + COMPOUND_SIDE_PAD,
						y + COMPOUND_HEADER + COMPOUND_TOP_INNER_PAD,
					),
				);
			}
		}
		return out;
	}

	/** The path of every relationship: same-scope edges first, inner scopes
	 * before outer, then cross-scope edges. A path leaves the source's
	 * bottom at its fan-out lane, jogs across, and enters the target's top
	 * at its fan-in lane; where a vertical would cut through a class or a
	 * namespace label, it detours beside it. */
	private computeEdgeGeometry(): Map<ClassRelationship, EdgePath> {
		const forward = new Map<ClassRelationship, Pt[]>();
		this.scopeEdgeGeometry(this.layout, forward);
		this.crossScopeEdgeGeometry(forward);
		// Forward edges first, so back edges and self loops paint over them
		// and their labels give way.
		const out = new Map<ClassRelationship, EdgePath>();
		const later: ClassRelationship[] = [];
		for (const [r, pts] of forward) {
			if (this.isSelf(r) || this.backRels.has(r)) later.push(r);
			else out.set(r, { kind: "forward", pts });
		}
		for (const r of later) {
			const path = this.isSelf(r) ? this.selfLoop(r) : this.backEdge(r);
			if (path) out.set(r, path);
		}
		return out;
	}

	/** A loop on the node's side: out, down a little, back in. On the
	 * right when the loop and its label have room there, else the left. */
	private selfLoop(r: ClassRelationship): EdgePath | undefined {
		const self = this.wire(r).from;
		const p = this.placed(self);
		if (!p) return undefined;
		const need = SELF_REACH + 6 + (r.label ? blockWidth(r.label) : 0);
		const right = p.x + p.node.width;
		const room = (x: number, w: number) =>
			!this.obstacles.some(
				(o) =>
					o.id !== self &&
					!o.id.endsWith("#frame") &&
					rectsOverlap(o.rect, { x, y: p.cy - 8, w, h: 24 }),
			);
		// The loop goes right when it fits there, else left when that is on
		// the canvas; the label finds its own place around it.
		const onRight =
			room(right, SELF_REACH + 6) ||
			p.x - SELF_REACH - need < 0 ||
			!room(p.x - SELF_REACH - need, SELF_REACH + need);
		const edge = onRight ? right : p.x;
		const reach = onRight ? right + SELF_REACH : p.x - SELF_REACH;
		return {
			kind: "self",
			pts: [
				{ x: edge, y: p.cy - 8 },
				{ x: reach, y: p.cy - 8 },
				{ x: reach, y: p.cy + 8 },
				{ x: edge, y: p.cy + 8 },
			],
		};
	}

	/** Up a channel right of the scope's boxes. The edge leaves the
	 * source's right side and enters the target's right side when nothing
	 * stands between them and the channel; otherwise it drops into the gap
	 * below the box first, or comes in from below the target. */
	private backEdge(r: ClassRelationship): EdgePath | undefined {
		const w = this.wire(r);
		const from = this.placed(w.from);
		const to = this.placed(w.to);
		if (!from || !to) return undefined;
		const scope = this.scopeOf.get(r) ?? ROOT_SCOPE;
		const k = this.channels.get(scope) ?? 0;
		this.channels.set(scope, k + 1);
		const channelX =
			this.contentRight(scope) + EDGE_CLEARANCE + k * CHANNEL_STEP;
		const pts: Pt[] = [];

		const fromRight = { x: from.x + from.node.width, y: from.cy };
		if (this.blockers(fromRight, { x: channelX, y: from.cy }, r).length === 0) {
			pts.push(fromRight);
		} else {
			const sx = this.fanOutX.get(r) ?? from.cx;
			const gapY = from.y + from.node.height + DETOUR_JOG + k * 6;
			pts.push({ x: sx, y: from.y + from.node.height }, { x: sx, y: gapY });
		}
		pts.push({ x: channelX, y: (pts[pts.length - 1] as Pt).y });

		// Each channel enters the target at its own point, so two back
		// edges into one box do not land their arrowheads together.
		const count = this.channelCount.get(scope) ?? 1;
		const entryY = Math.max(
			to.y + 8,
			Math.min(to.cy + (k - (count - 1) / 2) * 8, to.y + to.node.height - 8),
		);
		const toRight = { x: to.x + to.node.width, y: entryY };
		if (this.blockers({ x: channelX, y: entryY }, toRight, r).length === 0) {
			pts.push({ x: channelX, y: entryY }, toRight);
		} else {
			const gapY = to.y + to.node.height + DETOUR_JOG + k * 6;
			const ex = to.x + to.node.width - 14 - k * 10;
			pts.push(
				{ x: channelX, y: gapY },
				{ x: ex, y: gapY },
				{ x: ex, y: to.y + to.node.height },
			);
		}
		return {
			kind: "back",
			pts,
			channelX,
			labelX:
				this.contentRight(scope) +
				EDGE_CLEARANCE +
				((this.channelCount.get(scope) ?? 1) - 1) * CHANNEL_STEP,
		};
	}

	private scopeEdgeGeometry(
		layout: LayoutResult,
		out: Map<ClassRelationship, Pt[]>,
	): void {
		// Recurse into compound children first so the inner edges paint
		// before their containing scope's edges.
		for (const p of layout.placements.values()) {
			if (p.node.kind === "namespace" && p.node.innerLayout) {
				this.scopeEdgeGeometry(p.node.innerLayout, out);
			}
		}

		// Edges in this scope, in flow space. Phantoms are rank-only and
		// skipped. Fan-out/fan-in X's come from the top-level precomputed
		// lane maps so they're consistent with the cross-scope paths.
		for (const e of layout.edges) {
			if (e.phantom) continue;
			if (out.has(e.original)) continue;
			const fromP = this.placed(e.from);
			const toP = this.placed(e.to);
			if (!fromP || !toP) continue;
			const sx = this.fanOutX.get(e.original) ?? fromP.cx;
			const sy = fromP.y + fromP.node.height;
			const ex = this.fanInX.get(e.original) ?? toP.cx;
			const ey = toP.y;
			out.set(
				e.original,
				this.routeAround(
					lPath(sx, sy, ex, ey, (sy + ey) / 2),
					e.original,
					(sy + ey) / 2,
				),
			);
		}
	}

	private crossScopeEdgeGeometry(out: Map<ClassRelationship, Pt[]>): void {
		for (const r of this.crossScopeEdges) {
			const w = this.wire(r);
			const fromP = this.placed(w.from);
			const toP = this.placed(w.to);
			if (!fromP || !toP) continue;
			const sx = this.fanOutX.get(r) ?? fromP.cx;
			const sy = fromP.y + fromP.node.height;
			const ex = this.fanInX.get(r) ?? toP.cx;
			const ey = toP.y;
			// Clamp the horizontal jog into the gap between the bottom of
			// the namespaces the source sits in and the top of those the
			// target sits in — so the cross-namespace line never grazes (or
			// routes through) an unrelated class.
			let minJogY = sy + 16;
			const sourceScope = this.outerScope(w.from, w.to);
			if (sourceScope) {
				const compoundP = this.placed(sourceScope);
				if (compoundP) {
					minJogY = Math.max(
						minJogY,
						compoundP.y + compoundP.node.height + EDGE_CLEARANCE,
					);
				}
			}
			// Reserve `LABEL_RESERVE` px below the jog for the edge label
			// (`jogY + 16` baseline + a bit of breathing room) so labels never
			// land on the destination namespace's dark header strip.
			const LABEL_RESERVE = 20;
			let maxJogY = ey - 16;
			const targetScope = this.outerScope(w.to, w.from);
			if (targetScope) {
				const compoundP = this.placed(targetScope);
				if (compoundP) {
					maxJogY = Math.min(
						maxJogY,
						compoundP.y - EDGE_CLEARANCE - (r.label ? LABEL_RESERVE : 0),
					);
				}
			}
			const preferredJogY = ey - 28;
			const jogY = Math.max(minJogY, Math.min(maxJogY, preferredJogY));
			const route = (x: number, y: number) =>
				this.routeAround(lPath(sx, sy, x, ey, y), r, y);
			let path = route(ex, jogY);

			// Two edges through one gap can run into each other: a jog on
			// top of another, or a descent in line with one that ends just
			// above it, which reads as a single edge. When this one does,
			// try its jog at other heights and its entry further along the
			// target's top.
			const routed = [...out.values()];
			let crowded = crowding(path, routed);
			if (crowded > 0) {
				const jogs = [jogY];
				for (let step = 6; step <= 60; step += 6) {
					if (jogY + step <= maxJogY) jogs.push(jogY + step);
					if (jogY - step >= minJogY) jogs.push(jogY - step);
				}
				const toward = sx >= ex ? 1 : -1;
				const entries = [ex, ex + toward * 16, ex - toward * 16].filter(
					(x) => x >= toP.x + 10 && x <= toP.x + toP.node.width - 10,
				);
				for (const x of entries) {
					for (const y of jogs) {
						const candidate = route(x, y);
						const score = crowding(candidate, routed);
						if (score < crowded) {
							crowded = score;
							path = candidate;
						}
					}
				}
			}
			out.set(r, path);
		}
	}

	/** The outermost namespace `id` sits in that `other` does not: the one
	 * an edge between them has to leave, or enter. */
	private outerScope(id: string, other: string): string | undefined {
		const shared = new Set<string>();
		let scope = this.containing.get(other);
		for (let depth = 0; scope && scope !== ROOT_SCOPE && depth < 64; depth++) {
			shared.add(scope);
			scope = this.containing.get(scope);
		}
		let outer: string | undefined;
		scope = this.containing.get(id);
		for (let depth = 0; scope && scope !== ROOT_SCOPE && depth < 64; depth++) {
			if (shared.has(scope)) break;
			outer = scope;
			scope = this.containing.get(scope);
		}
		return outer;
	}

	/** Boxes a segment cuts through, other than the edge's own ends and
	 * the namespaces they sit in. */
	private blockers(a: Pt, b: Pt, r: ClassRelationship): Obstacle[] {
		const w = this.wire(r);
		return this.obstacles.filter(
			(o) =>
				o.id !== w.from &&
				o.id !== w.to &&
				!(o.id.endsWith("#frame") && this.enclosesAnEnd(o.id, r)) &&
				segmentIntersectsRect(a, b, inflate(o.rect, 3)),
		);
	}

	/** Does the namespace behind a `#frame` obstacle contain either end of
	 * the relationship, at any depth? */
	private enclosesAnEnd(frameId: string, r: ClassRelationship): boolean {
		const ns = frameId.slice(0, -"#frame".length);
		const inside = (id: string) => {
			let scope = this.containing.get(id);
			while (scope && scope !== ROOT_SCOPE) {
				if (scope === ns) return true;
				scope = this.containing.get(scope);
			}
			return false;
		};
		const w = this.wire(r);
		return inside(w.from) || inside(w.to);
	}

	/** Detour a path's first and last verticals around whatever they would
	 * cut through: the descent into a target inside a namespace may cross a
	 * class ranked above it, or the namespace's label. The vertical moves to
	 * a corridor beside the obstacle, the nearest clear one; when the
	 * corridor is within the end box's width the edge lands there, otherwise
	 * a second jog just above the target (or below the source) brings it
	 * back to its lane. A path nothing blocks comes back unchanged. */
	private routeAround(pts: Pt[], r: ClassRelationship, jogY: number): Pt[] {
		let p = pts;
		const first = p[0] as Pt;
		const last = p[p.length - 1] as Pt;
		if (p.length === 2 && this.blockers(first, last, r).length > 0) {
			p = lPath(first.x, first.y, last.x, last.y, jogY, true);
		}
		if (p.length < 4) return p;

		// Target side: the final descent.
		{
			const n = p.length;
			const a = p[n - 2] as Pt;
			const b = p[n - 1] as Pt;
			const hit = this.blockers(a, b, r);
			const target = this.placed(this.wire(r).to);
			if (hit.length > 0 && target) {
				for (const cx of corridorCandidates(hit, a.x)) {
					// Land where the target is nearest the corridor, so the
					// way back in is as short as it can be.
					const landX = clamp(
						cx,
						target.x + 10,
						target.x + target.node.width - 10,
					);
					const inside = landX === cx;
					const y2 = inside ? b.y : b.y - DETOUR_JOG;
					if (this.blockers({ x: cx, y: a.y }, { x: cx, y: y2 }, r).length)
						continue;
					if (this.blockers(p[n - 3] as Pt, { x: cx, y: a.y }, r).length)
						continue;
					if (
						!inside &&
						this.blockers({ x: cx, y: y2 }, { x: landX, y: y2 }, r).length
					)
						continue;
					p = inside
						? [...p.slice(0, n - 2), { x: cx, y: a.y }, { x: cx, y: b.y }]
						: [
								...p.slice(0, n - 2),
								{ x: cx, y: a.y },
								{ x: cx, y: y2 },
								{ x: landX, y: y2 },
								{ x: landX, y: b.y },
							];
					break;
				}
			}
		}

		// Source side: the first descent.
		{
			const a = p[0] as Pt;
			const b = p[1] as Pt;
			const hit = this.blockers(a, b, r);
			const source = this.placed(this.wire(r).from);
			if (hit.length > 0 && source) {
				for (const cx of corridorCandidates(hit, b.x)) {
					const leaveX = clamp(
						cx,
						source.x + 10,
						source.x + source.node.width - 10,
					);
					const inside = leaveX === cx;
					const y1 = inside ? a.y : a.y + DETOUR_JOG;
					if (this.blockers({ x: cx, y: y1 }, { x: cx, y: b.y }, r).length)
						continue;
					if (this.blockers({ x: cx, y: b.y }, p[2] as Pt, r).length) continue;
					if (
						!inside &&
						this.blockers({ x: leaveX, y: y1 }, { x: cx, y: y1 }, r).length
					)
						continue;
					p = inside
						? [{ x: cx, y: a.y }, { x: cx, y: b.y }, ...p.slice(2)]
						: [
								{ x: leaveX, y: a.y },
								{ x: leaveX, y: y1 },
								{ x: cx, y: y1 },
								{ x: cx, y: b.y },
								...p.slice(2),
							];
					break;
				}
			}
		}
		return p;
	}

	// ─── Class-box rendering ─────────────────────────────────────────────────

	/** A class: its outline, the strip with its annotation and name, then
	 * its attributes and its methods, each in a compartment of their own.
	 * A `link` or `click` wraps it in a link with a tooltip; a callback is
	 * carried as data for the page to act on. */
	private renderClassBox(p: Placement, cls: ClassNode, out: string[]): void {
		const { x, y } = p;
		const w = p.node.width;
		const h = p.node.height;
		const { look, titleFill } = this.paints.get(cls) ?? paintOf(this.ast, cls);
		const annotation = cls.annotations[0];
		const stereotypeH = annotation ? CLASS_STEREOTYPE_HEIGHT : 0;
		const headerH = classHeaderHeight(cls);
		const parts: string[] = [];
		// Outer rect.
		parts.push(
			`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" ry="6" fill="${look.fill}" stroke="${look.stroke}" stroke-width="${look.strokeWidth}"${look.extra}/>`,
		);
		// Header strip (rounded top, straight bottom).
		parts.push(
			`<path d="M ${x} ${y + 6} a 6 6 0 0 1 6 -6 h ${w - 12} a 6 6 0 0 1 6 6 v ${headerH - 6} h -${w} z" fill="${look.stroke}"/>`,
		);
		if (annotation) {
			parts.push(
				`<text x="${x + w / 2}" y="${y + CLASS_STEREOTYPE_HEIGHT - 2}" text-anchor="middle" font-size="${FONT_SIZE_LABEL}" fill="${titleFill}" opacity="0.75">${svgEsc(`«${annotation}»`)}</text>`,
			);
		}
		let titleY = y + stereotypeH + CLASS_HEADER_HEIGHT / 2 + 4;
		for (const line of classTitleLines(cls)) {
			parts.push(
				`<text x="${x + w / 2}" y="${titleY}" text-anchor="middle" font-weight="600" fill="${titleFill}">${svgEsc(line)}</text>`,
			);
			titleY += CLASS_TITLE_LINE;
		}

		let rowY = y + headerH;
		const compartment = (members: ClassMember[]) => {
			rowY += CLASS_DIVIDER_PAD;
			for (const m of members) {
				// A style's text declarations apply to every member; the
				// member's own classifier wins over them.
				const attrs = mergeAttributes(
					` font-size="${FONT_SIZE_LABEL}" fill="${COLOR_NODE_STROKE}"`,
					look.text,
					m.classifier === "abstract" ? ' font-style="italic"' : "",
					m.classifier === "static" ? ' text-decoration="underline"' : "",
				);
				parts.push(
					`<text x="${x + CLASS_SIDE_PAD}" y="${rowY + CLASS_ROW_HEIGHT - 4}"${attrs}>${svgEsc(memberDisplay(m))}</text>`,
				);
				rowY += CLASS_ROW_HEIGHT + CLASS_ROW_GAP;
			}
			rowY += CLASS_DIVIDER_PAD;
		};
		const attributes = cls.members.filter((m) => m.kind === "attribute");
		const methods = cls.members.filter((m) => m.kind === "method");
		if (attributes.length > 0) compartment(attributes);
		if (attributes.length > 0 && methods.length > 0) {
			parts.push(
				`<line x1="${x}" y1="${rowY}" x2="${x + w}" y2="${rowY}" stroke="${look.stroke}" stroke-width="1"/>`,
			);
		}
		if (methods.length > 0) compartment(methods);

		// A link, a tooltip, and a callback wrap the whole box.
		if (cls.click) out.push(wrapClick(cls.click, parts));
		else out.push(...parts);
	}

	/** A lollipop interface's name. Its circle is drawn with the edge that
	 * ends on it, at the end of the line: on the side of the interface that
	 * faces its class. The name goes on the far side of the circle. */
	private renderInterface(
		node: LayoutNode,
		x: number,
		y: number,
		out: string[],
	): void {
		const circle = LOLLIPOP_RADIUS * 2;
		// The class is after the interface in the flow when the interface
		// was written first, and before it otherwise.
		const facing = {
			TB: ["top", "bottom"],
			BT: ["bottom", "top"],
			LR: ["left", "right"],
			RL: ["right", "left"],
		}[this.ast.direction][node.above ? 1 : 0];
		const at =
			facing === "top"
				? { x: x + node.width / 2, y: y + circle + 13, anchor: "middle" }
				: facing === "bottom"
					? { x: x + node.width / 2, y: y + 11, anchor: "middle" }
					: facing === "left"
						? { x: x + circle + 6, y: y + node.height / 2 + 4, anchor: "start" }
						: {
								x: x + node.width - circle - 6,
								y: y + node.height / 2 + 4,
								anchor: "end",
							};
		out.push(
			`<text x="${at.x}" y="${at.y}" text-anchor="${at.anchor}" font-size="${FONT_SIZE_LABEL}" fill="${COLOR_LABEL}">${svgEsc(node.label ?? "")}</text>`,
		);
	}

	// ─── Edge drawing primitive ──────────────────────────────────────────────

	/** A relationship's line, with the marker each end was written with:
	 * the path runs from the class written first to the one written second,
	 * so the first marker is at its start. A lollipop is a circle past the
	 * end of the line: inside its interface, or against a class. */
	private renderEdge(
		orig: ClassRelationship,
		path: EdgePath,
		out: string[],
	): void {
		const w = this.wire(orig);
		const pts = path.pts.map((pt) => ({ ...pt }));
		if (pts.length < 2) return;
		const circles: Pt[] = [];
		const lollipop = (end: "from" | "to") => {
			const at = end === "from" ? 0 : pts.length - 1;
			const tip = pts[at] as Pt;
			const inner = pts[end === "from" ? 1 : pts.length - 2] as Pt;
			const length = Math.hypot(tip.x - inner.x, tip.y - inner.y) || 1;
			// The way the line is heading as it reaches this end.
			const ux = (tip.x - inner.x) / length;
			const uy = (tip.y - inner.y) / length;
			const r = LOLLIPOP_RADIUS;
			if (w.interface && w.interface.above === (end === "from")) {
				circles.push({ x: tip.x + ux * r, y: tip.y + uy * r });
				return;
			}
			// Against a class, the line stops short to make room.
			if (length > r * 2) {
				pts[at] = { x: tip.x - ux * r * 2, y: tip.y - uy * r * 2 };
			}
			circles.push({ x: tip.x - ux * r, y: tip.y - uy * r });
		};
		if (orig.fromMarker === "lollipop") lollipop("from");
		if (orig.toMarker === "lollipop") lollipop("to");

		const first = pts[0] as Pt;
		const last = pts[pts.length - 1] as Pt;
		const dashAttr = orig.line === "dashed" ? ' stroke-dasharray="4,3"' : "";
		const startId = markerId(orig.fromMarker);
		const endId = markerId(orig.toMarker);
		const markerAttr = `${startId ? ` marker-start="url(#${startId})"` : ""}${endId ? ` marker-end="url(#${endId})"` : ""}`;
		const stroke = COLOR_EDGE;

		if (pts.length === 2) {
			out.push(
				`<line x1="${first.x}" y1="${first.y}" x2="${last.x}" y2="${last.y}" stroke="${stroke}" stroke-width="1.2"${dashAttr}${markerAttr}/>`,
			);
		} else {
			out.push(
				`<path d="${roundedPath(pts, 6)}" fill="none" stroke="${stroke}" stroke-width="1.2"${dashAttr}${markerAttr}/>`,
			);
		}
		for (const c of circles) {
			out.push(
				`<circle cx="${c.x}" cy="${c.y}" r="${LOLLIPOP_RADIUS}" fill="${COLOR_NODE_FILL}" stroke="${stroke}" stroke-width="1.2"/>`,
			);
		}

		for (const d of this.decorations.get(orig) ?? []) {
			for (const [i, line] of d.text.split("\n").entries()) {
				out.push(edgeLabel(d.x, d.y + i * LABEL_LINE_HEIGHT, line, d.anchor));
			}
		}
	}

	/** Where every edge's label and cardinalities go. Each has a list of
	 * places it could sit, best first; the first that lands on no box, no
	 * placed text, and no other edge's line wins, and the first candidate
	 * is the fallback. Cardinalities go first, since they have the least
	 * room to move. */
	private placeDecorations(): Map<ClassRelationship, EdgeDecoration[]> {
		const out = new Map<ClassRelationship, EdgeDecoration[]>();
		const placed: Rect[] = [];
		const free = (rect: Rect, own: ClassRelationship): boolean => {
			const r = inflate(rect, 2);
			// A box is in the way, and so is the strip a namespace's name is
			// on: text there would be dark on dark.
			if (
				this.screenObstacles.some((o) =>
					rectsOverlap(
						r,
						o.id.endsWith("#frame")
							? { ...o.rect, h: COMPOUND_HEADER }
							: o.rect,
					),
				)
			)
				return false;
			if (placed.some((p) => rectsOverlap(r, p))) return false;
			for (const [other, path] of this.edgeGeoms) {
				if (other === own) continue;
				for (let i = 1; i < path.pts.length; i++) {
					if (
						segmentIntersectsRect(path.pts[i - 1] as Pt, path.pts[i] as Pt, r)
					)
						return false;
				}
			}
			return true;
		};
		const choose = (
			own: ClassRelationship,
			candidates: EdgeDecoration[],
		): EdgeDecoration | undefined => {
			const first = candidates[0];
			if (!first) return undefined;
			const pick = candidates.find((c) => free(blockRect(c), own)) ?? first;
			placed.push(blockRect(pick));
			return pick;
		};
		const around = (text: string, p: Pt, below: boolean): EdgeDecoration[] => {
			const near = below ? 14 : -6;
			const far = below ? -6 : 14;
			return [
				{ x: p.x + 8, y: p.y + near, text, anchor: "start" },
				{ x: p.x - 8, y: p.y + near, text, anchor: "end" },
				{ x: p.x + 8, y: p.y + far, text, anchor: "start" },
				{ x: p.x - 8, y: p.y + far, text, anchor: "end" },
			];
		};
		const down = this.ast.direction === "TB";
		/** Beside the end of a line that leaves `tip` towards `inner`,
		 * whichever way that is on the screen. */
		const beside = (text: string, tip: Pt, inner: Pt): EdgeDecoration[] => {
			if (Math.abs(tip.x - inner.x) < 0.5) {
				return around(text, tip, inner.y > tip.y);
			}
			const right = inner.x > tip.x;
			const x = right ? tip.x + 8 : tip.x - 8;
			const anchor = right ? "start" : "end";
			return [
				{ x, y: tip.y - 8, text, anchor },
				{ x, y: tip.y + 16, text, anchor },
			];
		};
		for (const [r, path] of this.edgeGeoms) {
			const list: EdgeDecoration[] = [];
			const pts = path.pts;
			const first = pts[0] as Pt;
			const last = pts[pts.length - 1] as Pt;
			// A cardinality stays by the class it was written beside.
			if (r.fromCardinality) {
				const text = oneLine(r.fromCardinality);
				const d = choose(
					r,
					down ? around(text, first, true) : beside(text, first, pts[1] as Pt),
				);
				if (d) list.push(d);
			}
			if (r.toCardinality) {
				const text = oneLine(r.toCardinality);
				const d = choose(
					r,
					down
						? around(text, last, false)
						: beside(text, last, pts[pts.length - 2] as Pt),
				);
				if (d) list.push(d);
			}
			if (r.label) {
				const d = choose(
					r,
					down
						? this.labelCandidates(r.label, path)
						: labelCandidatesAlong(r.label, pts),
				);
				if (d) list.push(d);
			}
			out.set(r, list);
		}
		return out;
	}

	/** Where a label could sit, best first. On a forward edge: beside the
	 * descent after the first turn on the side facing the source, as in
	 * the flowchart, then the other side, lower, beside the final descent,
	 * and over the first horizontal run. On a straight drop: beside the
	 * midpoint. On a back edge: beside the channel at a few heights. On a
	 * self loop: right of the loop. */
	private labelCandidates(text: string, path: EdgePath): EdgeDecoration[] {
		const pts = path.pts;
		const out: EdgeDecoration[] = [];
		const beside = (x: number, y: number, side: 1 | -1) =>
			out.push(
				side > 0
					? { x: x + 6, y, text, anchor: "start" }
					: { x: x - 6, y, text, anchor: "end" },
			);
		if (path.kind === "self") {
			const edge = pts[0] as Pt;
			const reach = pts[1] as Pt;
			const side: 1 | -1 = reach.x > edge.x ? 1 : -1;
			beside(reach.x, reach.y + 12, side);
			// Below the loop, then above it, hugging the node.
			beside(edge.x - side * 4, reach.y + 16 + 14, side);
			beside(edge.x - side * 4, reach.y - 6, side);
			return out;
		}
		if (path.kind === "back" && path.channelX !== undefined) {
			const ys = pts.filter((p) => p.x === path.channelX).map((p) => p.y);
			const top = Math.min(...ys);
			const bottom = Math.max(...ys);
			const lx = path.labelX ?? path.channelX;
			for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
				beside(lx, top + (bottom - top) * t + 4, 1);
			}
			return out;
		}
		if (pts.length === 2) {
			const a = pts[0] as Pt;
			const b = pts[1] as Pt;
			const midY = (a.y + b.y) / 2 + 4;
			beside(a.x, midY, 1);
			beside(a.x, midY, -1);
			beside(a.x, midY - 20, 1);
			beside(a.x, midY + 20, 1);
			return out;
		}
		const turn = pts[2] as Pt;
		const across = turn.x - (pts[1] as Pt).x;
		const descentEnd = pts[3] as Pt;
		const facing: 1 | -1 = across > 0 ? -1 : 1;
		const other: 1 | -1 = facing > 0 ? -1 : 1;
		const y1 = Math.min(turn.y + 16, descentEnd.y - 6);
		beside(turn.x, y1, facing);
		beside(turn.x, y1, other);
		if (descentEnd.y - turn.y > 44) {
			beside(turn.x, turn.y + 30, facing);
			beside(turn.x, turn.y + 30, other);
		}
		const n = pts.length;
		if (n > 4) {
			const d = pts[n - 2] as Pt;
			const e = pts[n - 1] as Pt;
			const y = Math.min(d.y + 16, e.y - 6);
			beside(d.x, y, facing);
			beside(d.x, y, other);
		}
		const start = pts[0] as Pt;
		if ((pts[1] as Pt).y - start.y > 24) {
			beside(start.x, start.y + 16, facing);
			beside(start.x, start.y + 16, other);
		}
		const run = pts[1] as Pt;
		if (Math.abs(across) > blockWidth(text) + 12) {
			out.push({
				x: (run.x + turn.x) / 2,
				y: run.y - 4,
				text,
				anchor: "middle",
			});
		}
		return out;
	}

	/** The drawing as geometry, for the overlap check. */
	diagnostics(): RenderDiagnostics {
		const key = (r: ClassRelationship) => `${r.from} ${arrowSource(r)} ${r.to}`;
		const d: RenderDiagnostics = {
			boxes: [],
			segments: [],
			labels: [],
			markers: [],
		};
		for (const o of this.screenObstacles)
			d.boxes.push({
				id: o.id,
				rect: o.rect,
				solid: !o.id.endsWith("#frame"),
			});
		for (const [i, np] of this.notePlacements.entries()) {
			d.boxes.push({
				id: `note ${i + 1}`,
				rect: { x: np.x, y: np.y, w: np.width, h: np.height },
				solid: true,
			});
		}
		for (const [r, { pts }] of this.edgeGeoms) {
			const k = key(r);
			const w = this.wire(r);
			for (let i = 1; i < pts.length; i++) {
				d.segments.push({
					edge: k,
					ends: [w.from, w.to],
					a: pts[i - 1] as Pt,
					b: pts[i] as Pt,
				});
			}
			for (const dec of this.decorations.get(r) ?? []) {
				d.labels.push({
					text: dec.text,
					rect: blockRect(dec),
					edge: k,
				});
			}
			const start = pts[0];
			const end = pts[pts.length - 1];
			if (start && markerId(r.fromMarker)) {
				d.markers.push({ edge: k, x: start.x, y: start.y });
			}
			if (end && markerId(r.toMarker)) {
				d.markers.push({ edge: k, x: end.x, y: end.y });
			}
		}
		return d;
	}

	// ─── Note rendering ──────────────────────────────────────────────────────

	private renderNotes(out: string[]): void {
		// Collect occupied rectangles once so we can route the leader so it
		// doesn't cross any class or namespace box. Each note adds its own
		// rect so subsequent leaders also avoid earlier notes.
		const boxes: Rect[] = [];
		for (const p of this.layout.placements.values()) {
			if (p.node.kind === "virtual") continue;
			boxes.push({
				x: p.x,
				y: p.y,
				w: p.node.width,
				h: p.node.height,
			});
		}
		for (const np of this.notePlacements) {
			out.push(
				renderStickyNote({
					x: np.x,
					y: np.y,
					width: np.width,
					height: np.height,
					text: "",
				}),
			);
			let lineY = np.y + NOTE_PADDING + NOTE_LINE_HEIGHT - 4;
			if (np.note.target) {
				const target = np.note.target;
				const cls = this.ast.classes.find((c) => c.id === target);
				const caption = cls ? classTitleLines(cls).join(" ") : target;
				out.push(
					`<text x="${np.x + NOTE_PADDING}" y="${lineY}" font-size="${FONT_SIZE_LABEL}" font-weight="600" fill="${COLOR_EDGE}">${svgEsc(caption)}</text>`,
				);
				lineY += NOTE_LINE_HEIGHT;
			}
			for (const ln of np.bodyLines) {
				// A blank line in the note's text keeps its height.
				if (ln) {
					out.push(
						`<text x="${np.x + NOTE_PADDING}" y="${lineY}" font-size="${FONT_SIZE_LABEL}" fill="${COLOR_EDGE}">${svgEsc(ln)}</text>`,
					);
				}
				lineY += NOTE_LINE_HEIGHT;
			}
			if (np.note.target) {
				this.renderNoteLeader(np, boxes, out);
			}
			boxes.push({ x: np.x, y: np.y, w: np.width, h: np.height });
		}
	}

	/** Dashed leader from the note to its target class. The leader is drawn
	 * as a straight line between the nearest edges; if that segment would
	 * cross any box (other than the target itself), it's skipped — the note
	 * still renders, just without the connecting line, rather than visually
	 * cutting through unrelated classes. */
	private renderNoteLeader(
		np: NotePlacement,
		boxes: ReadonlyArray<Rect>,
		out: string[],
	): void {
		const target = np.note.target;
		if (!target) return;
		const targetP = this.findPlacement(this.layout, target, 0, 0);
		if (!targetP) return;
		const targetRect: Rect = {
			x: targetP.x,
			y: targetP.y,
			w: targetP.node.width,
			h: targetP.node.height,
		};
		const ends = nearestEdges(
			{ x: np.x, y: np.y, w: np.width, h: np.height },
			targetRect,
		);
		// Skip if the leader segment would pass through any box other than
		// the target and the namespace around it. Note rects themselves are
		// already in `boxes`.
		const scopeRect = this.outerBoxFor(target);
		for (const b of boxes) {
			if (rectsAreSame(b, targetRect)) continue;
			if (scopeRect && rectsAreSame(b, scopeRect)) continue;
			if (segmentIntersectsRect(ends.start, ends.end, b)) return;
		}
		out.push(
			`<line x1="${ends.start.x}" y1="${ends.start.y}" x2="${ends.end.x}" y2="${ends.end.y}" stroke="${COLOR_EDGE}" stroke-width="1" stroke-dasharray="2,3"/>`,
		);
	}
}

// ─── Standalone helpers ──────────────────────────────────────────────────────

/** How a class box is painted. */
interface ClassPaint {
	look: ShapeLook;
	/** True when a style gives the box a fill of its own. */
	filled: boolean;
	/** The colour of the name: white, or dark on a strip too light for it.
	 * The name sits on the strip, which takes the outline's colour, so a
	 * style's `color` is for the members and not for it. */
	titleFill: string;
}

/** A class's look from the `default` class, its own style classes, and its
 * `style` statements. */
function paintOf(ast: ClassDiagramAST, cls: ClassNode): ClassPaint {
	const styles = stylesOf(ast.classDefs, cls);
	const map = declarations(styles);
	return {
		look: shapeLook(styles),
		filled: (map.get("fill") ?? map.get("background") ?? "none") !== "none",
		titleFill: isLight(map.get("stroke")) ? COLOR_TEXT : "white",
	};
}

/** True for a hex colour light enough that white text on it is hard to
 * read. Any other way of writing a colour is taken as dark. */
function isLight(color: string | undefined): boolean {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color?.trim() ?? "")?.[1];
	if (!hex) return false;
	const pairs =
		hex.length === 3
			? hex.split("").map((digit) => digit + digit)
			: (hex.match(/../g) ?? []);
	const [r = 0, g = 0, b = 0] = pairs.map((pair) => Number.parseInt(pair, 16));
	return (r * 299 + g * 587 + b * 114) / 1000 > 170;
}

/** A class's name as drawn: its label if it has one, a line to each line
 * of it, with its type parameter in angle brackets. */
function classTitleLines(cls: ClassNode): string[] {
	const lines = (cls.label ?? cls.id)
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	if (lines.length === 0) lines.push(cls.id);
	if (cls.typeParam) {
		lines[lines.length - 1] += `<${genericText(cls.typeParam)}>`;
	}
	return lines;
}

function classHeaderHeight(cls: ClassNode): number {
	return (
		CLASS_HEADER_HEIGHT +
		(cls.annotations.length > 0 ? CLASS_STEREOTYPE_HEIGHT : 0) +
		(classTitleLines(cls).length - 1) * CLASS_TITLE_LINE
	);
}

function classWidth(cls: ClassNode): number {
	let titleW = 0;
	for (const line of classTitleLines(cls)) {
		titleW = Math.max(titleW, Math.ceil(estimateTextWidth(line)));
	}
	const annotation = cls.annotations[0];
	const stereotypeW = annotation
		? Math.ceil(estimateTextWidth(`«${annotation}»`, FONT_SIZE_LABEL))
		: 0;
	let memberW = 0;
	for (const m of cls.members) {
		const w = Math.ceil(estimateTextWidth(memberDisplay(m), FONT_SIZE_LABEL));
		if (w > memberW) memberW = w;
	}
	return Math.max(
		CLASS_MIN_WIDTH,
		titleW + CLASS_SIDE_PAD * 2,
		stereotypeW + CLASS_SIDE_PAD * 2,
		memberW + CLASS_SIDE_PAD * 2,
	);
}

/** The header, then a compartment for the attributes and one for the
 * methods, each only when it has rows. A class with no members is its
 * header alone, unless a style fills it: then it has a body to show the
 * fill in. */
function classHeight(cls: ClassNode, filled: boolean): number {
	const headerH = classHeaderHeight(cls);
	if (cls.members.length === 0) {
		return headerH + (filled ? CLASS_EMPTY_BODY : 4);
	}
	const methods = cls.members.filter((m) => m.kind === "method").length;
	const compartment = (rows: number) =>
		rows === 0
			? 0
			: CLASS_DIVIDER_PAD * 2 + rows * (CLASS_ROW_HEIGHT + CLASS_ROW_GAP);
	return (
		headerH + compartment(cls.members.length - methods) + compartment(methods)
	);
}

/** A note's text as lines no wider than the note: its own line breaks
 * kept, and long lines wrapped at spaces. */
function wrapNoteText(text: string, maxWidth: number): string[] {
	const lines: string[] = [];
	for (const paragraph of text.split("\n")) {
		let current = "";
		for (const word of paragraph.split(/\s+/).filter(Boolean)) {
			const next = current ? `${current} ${word}` : word;
			if (estimateTextWidth(next, FONT_SIZE_LABEL) <= maxWidth) {
				current = next;
			} else {
				if (current) lines.push(current);
				current = word;
			}
		}
		lines.push(current);
	}
	return lines;
}

/** Where a label could sit beside a path that runs any way on the screen,
 * best first: over, then under, each level stretch it fits along, longest
 * stretch first, and beside each upright one. */
function labelCandidatesAlong(text: string, pts: Pt[]): EdgeDecoration[] {
	const width = blockWidth(text);
	const below = (text.split("\n").length - 1) * LABEL_LINE_HEIGHT;
	const stretches: Array<{ a: Pt; b: Pt; length: number }> = [];
	for (let i = 1; i < pts.length; i++) {
		const a = pts[i - 1] as Pt;
		const b = pts[i] as Pt;
		stretches.push({ a, b, length: Math.hypot(b.x - a.x, b.y - a.y) });
	}
	stretches.sort((s, t) => t.length - s.length);
	const out: EdgeDecoration[] = [];
	for (const { a, b, length } of stretches) {
		const x = (a.x + b.x) / 2;
		const y = (a.y + b.y) / 2;
		if (Math.abs(a.y - b.y) < 0.5) {
			if (length < width + 8) continue;
			out.push({ x, y: y - 5 - below, text, anchor: "middle" });
			out.push({ x, y: y + 13, text, anchor: "middle" });
		} else if (Math.abs(a.x - b.x) < 0.5) {
			// Beside the middle of the stretch, then nearer each end.
			for (const t of [0.5, 0.25, 0.75]) {
				const at = a.y + (b.y - a.y) * t + 4 - below / 2;
				out.push({ x: x + 6, y: at, text, anchor: "start" });
				out.push({ x: x - 6, y: at, text, anchor: "end" });
			}
		}
	}
	// Then over or under a level stretch it is longer than, from its start.
	for (const { a, b } of stretches) {
		if (Math.abs(a.y - b.y) >= 0.5) continue;
		const anchor = b.x > a.x ? "start" : "end";
		const x = b.x > a.x ? a.x + 6 : a.x - 6;
		out.push({ x, y: a.y - 5 - below, text, anchor });
		out.push({ x, y: a.y + 13, text, anchor });
	}
	if (out.length === 0) {
		const a = pts[0] as Pt;
		const b = pts[pts.length - 1] as Pt;
		out.push({
			x: (a.x + b.x) / 2,
			y: (a.y + b.y) / 2 - 5 - below,
			text,
			anchor: "middle",
		});
	}
	return out;
}

/** Text that is drawn on one line whatever breaks it was written with. */
function oneLine(text: string): string {
	return text.replace(/\s*\n\s*/g, " ");
}

/** The width of a label that may run to several lines. */
function blockWidth(text: string): number {
	let width = 0;
	for (const line of text.split("\n")) {
		width = Math.max(width, estimateTextWidth(line, FONT_SIZE_LABEL));
	}
	return width;
}

/** The box a label occupies: its first line at the baseline, the rest
 * below it. */
function blockRect(d: EdgeDecoration): Rect {
	const lines = d.text.split("\n");
	const widest = lines.reduce((a, b) => (b.length > a.length ? b : a), "");
	const rect = labelRect(widest, d.x, d.y, d.anchor);
	return { ...rect, h: rect.h + (lines.length - 1) * LABEL_LINE_HEIGHT };
}

/** The `<marker>` an end is drawn with. A lollipop is a circle of its own
 * (see `renderEdge`), and `none` is nothing. */
function markerId(marker: ClassMarker): string | undefined {
	switch (marker) {
		case "arrow":
			return MARKER_IDS.arrow;
		case "triangle":
			return MARKER_IDS.triangle;
		case "diamond-filled":
			return MARKER_IDS.diamondFilled;
		case "diamond-hollow":
			return MARKER_IDS.diamondHollow;
		case "lollipop":
		case "none":
			return undefined;
	}
}

// Each marker is drawn for the end of a line, its tip on the last point,
// and turns round by itself at a start: one definition serves both ends.

function markerArrow(id: string): string {
	return `<marker id="${id}" markerWidth="10" markerHeight="10" refX="10" refY="5" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="M 0 0 L 10 5 L 0 10 z" fill="${COLOR_EDGE}"/></marker>`;
}

function markerTriangle(id: string): string {
	return `<marker id="${id}" markerWidth="14" markerHeight="14" refX="14" refY="7" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="M 0 0 L 14 7 L 0 14 z" fill="white" stroke="${COLOR_EDGE}" stroke-width="1.2"/></marker>`;
}

function markerDiamond(id: string, fill: string): string {
	return `<marker id="${id}" markerWidth="16" markerHeight="10" refX="16" refY="5" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="M 0 5 L 8 0 L 16 5 L 8 10 z" fill="${fill}" stroke="${COLOR_EDGE}" stroke-width="1.2"/></marker>`;
}

/** Source bottom to target top: a straight drop when they share an x,
 * otherwise down, across at `jogY`, down. `forceJog` makes the four-point
 * form even for a shared x, so a detour has a horizontal to extend. */
function lPath(
	sx: number,
	sy: number,
	ex: number,
	ey: number,
	jogY: number,
	forceJog = false,
): Pt[] {
	if (!forceJog && Math.abs(sx - ex) < 1) {
		return [
			{ x: sx, y: sy },
			{ x: ex, y: ey },
		];
	}
	return [
		{ x: sx, y: sy },
		{ x: sx, y: jogY },
		{ x: ex, y: jogY },
		{ x: ex, y: ey },
	];
}

/** How many times a path runs into paths already laid: a horizontal run
 * within a few pixels of another over a shared stretch, or a vertical in
 * line with another that it overlaps or all but touches. Paths that cross
 * at right angles do not count. */
function crowding(path: Pt[], routed: Pt[][]): number {
	let count = 0;
	for (const other of routed) {
		for (let i = 1; i < path.length; i++) {
			for (let j = 1; j < other.length; j++) {
				if (
					segmentsCrowd(
						path[i - 1] as Pt,
						path[i] as Pt,
						other[j - 1] as Pt,
						other[j] as Pt,
					)
				)
					count += 1;
			}
		}
	}
	return count;
}

function segmentsCrowd(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
	const horizontal = (p: Pt, q: Pt) => p.y === q.y && p.x !== q.x;
	const vertical = (p: Pt, q: Pt) => p.x === q.x && p.y !== q.y;
	/** The distance between two ranges; negative when they overlap. */
	const apart = (a0: number, a1: number, b0: number, b1: number) =>
		Math.max(Math.min(a0, a1), Math.min(b0, b1)) -
		Math.min(Math.max(a0, a1), Math.max(b0, b1));
	if (horizontal(a, b) && horizontal(c, d)) {
		return Math.abs(a.y - c.y) < 10 && apart(a.x, b.x, c.x, d.x) < -4;
	}
	if (vertical(a, b) && vertical(c, d)) {
		// Two verticals in line with a class between them are that far
		// apart at least; closer, and nothing separates them.
		return Math.abs(a.x - c.x) < 8 && apart(a.y, b.y, c.y, d.y) < 28;
	}
	return false;
}

/** Corridor x positions beside each obstacle, nearest to `x` first; a tie
 * goes left. */
function corridorCandidates(hit: Obstacle[], x: number): number[] {
	const out: number[] = [];
	for (const o of hit) {
		out.push(o.rect.x - EDGE_CLEARANCE, o.rect.x + o.rect.w + EDGE_CLEARANCE);
	}
	return out.sort((a, b) => Math.abs(a - x) - Math.abs(b - x) || a - b);
}

// ─── Geometry helpers ────────────────────────────────────────────────────────

function rectsAreSame(a: Rect, b: Rect): boolean {
	return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

function rangesOverlap(
	a0: number,
	a1: number,
	b0: number,
	b1: number,
): boolean {
	return a0 < b1 && b0 < a1;
}

function overlapsAny(rect: Rect, others: ReadonlyArray<Rect>): boolean {
	for (const o of others) {
		if (
			rect.x < o.x + o.w &&
			rect.x + rect.w > o.x &&
			rect.y < o.y + o.h &&
			rect.y + rect.h > o.y
		) {
			return true;
		}
	}
	return false;
}

/** Nearest-edge connection points between two non-overlapping rects. The
 * returned `start`/`end` sit on the rect borders, picked along the axis
 * with the largest separation so the connecting line is mostly straight. */
function nearestEdges(
	a: Rect,
	b: Rect,
): { start: { x: number; y: number }; end: { x: number; y: number } } {
	const aRight = a.x + a.w;
	const aBottom = a.y + a.h;
	const bRight = b.x + b.w;
	const bBottom = b.y + b.h;
	const aCx = a.x + a.w / 2;
	const aCy = a.y + a.h / 2;
	const bCx = b.x + b.w / 2;
	const bCy = b.y + b.h / 2;
	const dx = bCx - aCx;
	const dy = bCy - aCy;
	if (Math.abs(dx) >= Math.abs(dy)) {
		// Connect on left/right edges.
		if (dx > 0) {
			return {
				start: { x: aRight, y: clamp(bCy, a.y, aBottom) },
				end: { x: b.x, y: clamp(aCy, b.y, bBottom) },
			};
		}
		return {
			start: { x: a.x, y: clamp(bCy, a.y, aBottom) },
			end: { x: bRight, y: clamp(aCy, b.y, bBottom) },
		};
	}
	// Connect on top/bottom edges.
	if (dy > 0) {
		return {
			start: { x: clamp(bCx, a.x, aRight), y: aBottom },
			end: { x: clamp(aCx, b.x, bRight), y: b.y },
		};
	}
	return {
		start: { x: clamp(bCx, a.x, aRight), y: a.y },
		end: { x: clamp(aCx, b.x, bRight), y: bBottom },
	};
}

function clamp(v: number, lo: number, hi: number): number {
	return Math.max(lo, Math.min(hi, v));
}
