/**
 * The "expanded node shapes" of Mermaid 12.4.0 flowcharts: the shapes a node
 * takes through `id@{ shape: name }`.
 *
 * The table of names and aliases is the "Complete List of New Shapes" table of
 * Mermaid's flowchart syntax docs. Fourteen of its shapes also have a bracket
 * form (`[text]`, `{text}`, …), and the ellipse `(-text-)` has a bracket form
 * and no name. This module sizes and draws every one of them as plain SVG
 * element strings.
 *
 * Geometry is a function of the node's box alone, so `renderShape` and
 * `shapeLabelCenter` agree for any box, and every coordinate (curve control
 * points included) lies inside the box.
 */

import { svgEsc } from "../../svg.ts";

// ─── Names ───────────────────────────────────────────────────────────────────

/** Canonical short name of every Mermaid 12.4.0 shape (the "Short Name"
 * column). */
export type MermaidShape =
	| "bang"
	| "browser"
	| "bucket"
	| "notch-rect"
	| "cloud"
	| "hourglass"
	| "bolt"
	| "brace"
	| "brace-r"
	| "braces"
	| "console"
	| "lean-r"
	| "lean-l"
	| "datastore"
	| "cyl"
	| "diam"
	| "delay"
	| "h-cyl"
	| "lin-cyl"
	| "curv-trap"
	| "div-rect"
	| "doc"
	| "rounded"
	| "tri"
	| "folder"
	| "fork"
	| "win-pane"
	| "f-circ"
	| "lin-doc"
	| "lin-rect"
	| "notch-pent"
	| "flip-tri"
	| "sl-rect"
	| "trap-t"
	| "docs"
	| "st-rect"
	| "odd"
	| "flag"
	| "person"
	| "hex"
	| "trap-b"
	| "rect"
	| "circle"
	| "sm-circ"
	| "dbl-circ"
	| "fr-circ"
	| "bow-rect"
	| "fr-rect"
	| "cross-circ"
	| "tag-doc"
	| "tag-rect"
	| "stadium"
	| "text";

/** Short name to its aliases (the "Alias Supported" column), in the table's
 * row order. An alias equal to its own short name is left out. */
const SHAPE_ALIASES: Record<MermaidShape, readonly string[]> = {
	bang: [],
	browser: [],
	bucket: [],
	"notch-rect": ["card", "notched-rectangle"],
	cloud: [],
	hourglass: ["collate"],
	bolt: ["com-link", "lightning-bolt"],
	brace: ["brace-l", "comment"],
	"brace-r": [],
	braces: [],
	console: [],
	"lean-r": ["in-out", "lean-right"],
	"lean-l": ["lean-left", "out-in"],
	datastore: ["data-store"],
	cyl: ["cylinder", "database", "db"],
	diam: ["decision", "diamond", "question"],
	delay: ["half-rounded-rectangle"],
	"h-cyl": ["das", "horizontal-cylinder"],
	"lin-cyl": ["disk", "lined-cylinder"],
	"curv-trap": ["curved-trapezoid", "display"],
	"div-rect": ["div-proc", "divided-process", "divided-rectangle"],
	doc: ["document"],
	rounded: ["event"],
	tri: ["extract", "triangle"],
	folder: ["directory"],
	fork: ["join"],
	"win-pane": ["internal-storage", "window-pane"],
	"f-circ": ["filled-circle", "junction"],
	"lin-doc": ["lined-document"],
	"lin-rect": [
		"lin-proc",
		"lined-process",
		"lined-rectangle",
		"shaded-process",
	],
	"notch-pent": ["loop-limit", "notched-pentagon"],
	"flip-tri": ["flipped-triangle", "manual-file"],
	"sl-rect": ["manual-input", "sloped-rectangle"],
	"trap-t": ["inv-trapezoid", "manual", "trapezoid-top"],
	docs: ["documents", "st-doc", "stacked-document"],
	"st-rect": ["processes", "procs", "stacked-rectangle"],
	odd: [],
	flag: ["paper-tape"],
	person: [],
	hex: ["hexagon", "prepare"],
	"trap-b": ["priority", "trapezoid", "trapezoid-bottom"],
	rect: ["proc", "process", "rectangle"],
	circle: ["circ"],
	"sm-circ": ["small-circle", "start"],
	"dbl-circ": ["double-circle"],
	"fr-circ": ["framed-circle", "stop"],
	"bow-rect": ["bow-tie-rectangle", "stored-data"],
	"fr-rect": ["framed-rectangle", "subproc", "subprocess", "subroutine"],
	"cross-circ": ["crossed-circle", "summary"],
	"tag-doc": ["tagged-document"],
	"tag-rect": ["tag-proc", "tagged-process", "tagged-rectangle"],
	stadium: ["pill", "terminal"],
	text: [],
};

/** Every short name. */
export const MERMAID_SHAPES: readonly MermaidShape[] = Object.freeze(
	Object.keys(SHAPE_ALIASES) as MermaidShape[],
);

const SHAPE_BY_NAME: ReadonlyMap<string, MermaidShape> = new Map(
	MERMAID_SHAPES.flatMap((shape) => [
		[shape, shape] as const,
		...SHAPE_ALIASES[shape].map((alias) => [alias, shape] as const),
	]),
);

/** Resolve any name the `@{ shape: … }` syntax accepts — short name, or any
 * alias from the table, case-insensitive — to its canonical short name.
 * Undefined for an unknown name. */
export function canonicalShape(name: string): MermaidShape | undefined {
	return SHAPE_BY_NAME.get(name.trim().toLowerCase());
}

/** Every shape a flowchart node can take: Mermaid's named shapes, and the
 * ellipse, which only its bracket form `(-text-)` gives. */
export type NodeShape = MermaidShape | "ellipse";

/** The shapes with a bracket form. They are sized as plain nodes. */
const BRACKET_SHAPES = [
	"rect",
	"rounded",
	"stadium",
	"fr-rect",
	"cyl",
	"circle",
	"dbl-circ",
	"diam",
	"hex",
	"lean-r",
	"lean-l",
	"trap-b",
	"trap-t",
	"odd",
	"ellipse",
] as const satisfies readonly NodeShape[];

type BracketShape = (typeof BRACKET_SHAPES)[number];

function isBracket(shape: NodeShape): shape is BracketShape {
	return (BRACKET_SHAPES as readonly string[]).includes(shape);
}

// ─── Public geometry types ───────────────────────────────────────────────────

export interface ShapeBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface ShapePaint {
	fill: string;
	stroke: string;
	strokeWidth: number;
	/** Extra SVG attributes for the outline, e.g. ` stroke-dasharray="5 5"`;
	 * may be "". */
	extra: string;
}

// ─── Metrics ─────────────────────────────────────────────────────────────────

/** Plain node metrics. */
const PAD_X = 18;
const PAD_Y = 12;
const MIN_WIDTH = 60;
const MIN_HEIGHT = 40;
/** Height one line of label text takes. */
const LINE_HEIGHT = 15;
/** A cylinder is taller than a plain node, so its caps read clearly, and
 * this is half the height of each cap. */
const CYLINDER_HEIGHT = 64;
export const CYLINDER_CAP_RY = 10;

/** Width of a curly brace, tip to ends. */
const BRACE_WIDTH = 10;
/** Gap between a curly brace and the comment text. */
const BRACE_GAP = 8;
/** Inset of the inner line of a lined / window-pane shape. */
const LINE_INSET = 8;
/** Size of the corner cut of a notched shape and of a tag's corner. */
const CORNER = 10;
/** Offset between the copies of a stacked shape. */
const STACK_OFFSET = 4;
/** Height of a browser / console window's top band. */
const WINDOW_BAR = 14;
/** Corner radius of a browser / console window. */
const WINDOW_RADIUS = 6;
/** Height of a folder's tab. */
const FOLDER_TAB = 6;
/** Radius of a person's head. */
const HEAD_RADIUS = 12;
/** Share of a triangle's height, measured from the apex, above its label. */
const TRIANGLE_CLEAR = 0.6;
/** Gap between a triangle's label and its base. */
const TRIANGLE_BASE_GAP = 8;

function clamp(value: number, low: number, high: number): number {
	return Math.max(low, Math.min(high, value));
}

/** Amplitude of a document's wavy bottom edge; the wave spans twice this. */
function docAmplitude(h: number): number {
	return clamp(h * 0.09, 0, 5);
}

/** Amplitude of a flag's wavy top and bottom edges. */
function flagAmplitude(h: number): number {
	return clamp(h * 0.07, 0, 3);
}

function stackOffset(w: number, h: number): number {
	return Math.min(STACK_OFFSET, w / 10, h / 10);
}

function windowBar(h: number): number {
	return Math.min(WINDOW_BAR, h / 3);
}

function folderTab(h: number): number {
	return Math.min(FOLDER_TAB, h / 5);
}

function braceWidth(w: number): number {
	return Math.min(BRACE_WIDTH, w / 4);
}

function lineInset(w: number, h: number): number {
	return Math.min(LINE_INSET, w / 4, h / 4);
}

function dividerInset(h: number): number {
	return Math.min(LINE_INSET, h / 4);
}

function slope(h: number): number {
	return Math.min(8, h * 0.2);
}

/** Depth of a bow-tie rectangle's curved sides. */
function bowDepth(w: number, h: number): number {
	return Math.min(6, h * 0.15, w / 4);
}

/** Half-height of a bucket's elliptical rim. */
function bucketRim(w: number, h: number): number {
	return Math.min(clamp(w * 0.06, 4, 8), h / 5);
}

/** Half-height of a lined cylinder's end ellipses. */
function cylinderCap(w: number, h: number): number {
	return Math.min(clamp(w * 0.08, 5, 10), h / 5);
}

/** Gap between a lined cylinder's rim and its extra ring. */
function cylinderRingGap(h: number): number {
	return Math.min(5, h / 10);
}

/** Half-width of a horizontal cylinder's end ellipses. */
function horizontalCylinderCap(w: number, h: number): number {
	return Math.min(clamp(h * 0.18, 4, 10), w / 4);
}

/** Height a person's head adds above the body (the head overlaps the body by
 * a third of its radius). */
function personHead(w: number, h: number): { radius: number; rise: number } {
	const radius = Math.min(HEAD_RADIUS, h / 5, w / 4);
	return { radius, rise: (radius * 5) / 3 };
}

/** Size of the node's bounding box for a label of the given size. Label-less
 * shapes return their fixed size and ignore the label; a fork/join bar is
 * sized for a top-to-bottom flow (wide and flat). */
export function shapeSize(
	shape: NodeShape,
	labelWidth: number,
	labelHeight: number,
): { width: number; height: number } {
	const lw = Number.isFinite(labelWidth)
		? Math.max(0, Math.ceil(labelWidth))
		: 0;
	const lh = Number.isFinite(labelHeight)
		? Math.max(0, Math.ceil(labelHeight))
		: 0;
	const bw = Math.max(MIN_WIDTH, lw + PAD_X * 2);
	const bh = Math.max(MIN_HEIGHT, lh + PAD_Y * 2);
	const size = (width: number, height: number) => ({
		width: Math.ceil(width),
		height: Math.ceil(height),
	});
	if (isBracket(shape)) {
		// One line of text fits the plain height; each further line adds
		// its own height.
		const extra = Math.max(0, lh - LINE_HEIGHT);
		const width = Math.max(
			shape === "circle" ? MIN_HEIGHT + 8 : MIN_WIDTH,
			lw + PAD_X * 2,
		);
		switch (shape) {
			case "diam":
				// Near square, so the outline reads as a diamond.
				return size(width, clamp(width * 0.55, 64, 120) + extra);
			case "cyl":
				return size(width, CYLINDER_HEIGHT + extra);
			case "circle":
			case "dbl-circ":
				return size(width, width + extra);
			default:
				return size(width, MIN_HEIGHT + extra);
		}
	}
	switch (shape) {
		case "sm-circ":
		case "f-circ":
			return size(14, 14);
		case "fr-circ":
			return size(18, 18);
		case "cross-circ":
			return size(40, 40);
		case "fork":
			return size(70, 10);
		case "hourglass":
			return size(32, 36);
		case "bolt":
			return size(32, 60);
		case "text":
			return size(Math.max(24, lw + 16), Math.max(24, lh + 12));
		case "brace":
		case "brace-r":
			return size(Math.max(40, lw + BRACE_WIDTH + BRACE_GAP * 2), bh);
		case "braces":
			return size(Math.max(MIN_WIDTH, lw + (BRACE_WIDTH + BRACE_GAP) * 2), bh);
		case "notch-rect":
		case "notch-pent":
		case "datastore":
			return size(bw, bh);
		case "lin-rect":
			return size(bw + LINE_INSET, bh);
		case "div-rect":
			return size(bw, bh + 6);
		case "win-pane":
			return size(bw + LINE_INSET, bh + LINE_INSET);
		case "tag-rect":
			return size(bw + 6, bh);
		case "st-rect":
			return size(bw + STACK_OFFSET * 2, bh + STACK_OFFSET * 2);
		case "sl-rect":
			return size(bw, bh + 8);
		case "doc":
			return size(bw, bh + 8);
		case "lin-doc":
			return size(bw + LINE_INSET, bh + 8);
		case "tag-doc":
			return size(bw + 6, bh + 8);
		case "docs":
			return size(bw + STACK_OFFSET * 2, bh + 8 + STACK_OFFSET * 2);
		case "flag":
			return size(bw, bh + 6);
		case "delay":
			return size(bw + bh / 4, bh);
		case "curv-trap":
			return size(bw + bh / 2, bh);
		case "bow-rect":
			return size(bw + 12, bh);
		case "h-cyl":
			return size(
				Math.max(MIN_WIDTH, lw + 20 + 3 * horizontalCylinderCap(bw, bh)),
				bh,
			);
		case "lin-cyl": {
			const cap = clamp(bw * 0.08, 5, 10);
			return size(bw, Math.max(64, lh + cap * 2 + 5 + 22));
		}
		case "bucket": {
			const width = Math.max(70, bw + 16);
			return size(width, bh + 2 * clamp(width * 0.06, 4, 8));
		}
		case "tri":
		case "flip-tri":
			return size(
				Math.max(MIN_WIDTH, (lw + 12) / TRIANGLE_CLEAR),
				Math.max(52, (lh + TRIANGLE_BASE_GAP) / (1 - TRIANGLE_CLEAR)),
			);
		case "browser":
		case "console":
			return size(Math.max(90, bw), bh + WINDOW_BAR);
		case "folder":
			return size(Math.max(70, bw), bh + FOLDER_TAB);
		case "person":
			return size(Math.max(70, bw), bh + (HEAD_RADIUS * 5) / 3);
		case "cloud":
			return size(bw + 28, bh + 24);
		case "bang":
			return size(bw + 24, bh + 20);
		default:
			return unreachable(shape);
	}
}

/** Centre of where the label goes inside `box`: the box centre, moved for the
 * shapes whose decorations take room on one side (a wavy bottom, a title bar,
 * a brace, a head, a stack of copies…). */
export function shapeLabelCenter(
	shape: NodeShape,
	box: ShapeBox,
): { cx: number; cy: number } {
	const { x, y, width: w, height: h } = box;
	const cx = x + w / 2;
	const cy = y + h / 2;
	const at = (px: number, py: number) => ({ cx: round(px), cy: round(py) });
	// A cylinder's label sits below its top cap.
	if (shape === "cyl") return at(cx, cy + CYLINDER_CAP_RY * 0.6);
	if (isBracket(shape)) return at(cx, cy);
	switch (shape) {
		case "browser":
		case "console":
			return at(cx, cy + windowBar(h) / 2);
		case "folder":
			return at(cx, cy + folderTab(h) / 2);
		case "person":
			return at(cx, cy + personHead(w, h).rise / 2);
		case "bucket":
			return at(cx, cy + bucketRim(w, h));
		case "lin-cyl":
			return at(cx, cy + cylinderCap(w, h) + cylinderRingGap(h) / 2);
		case "h-cyl":
			return at(cx - horizontalCylinderCap(w, h) / 2, cy);
		case "bow-rect":
			return at(cx - bowDepth(w, h) / 2, cy);
		case "brace":
			return at(cx + braceWidth(w) / 2, cy);
		case "brace-r":
			return at(cx - braceWidth(w) / 2, cy);
		case "div-rect":
			return at(cx, cy + dividerInset(h) / 2);
		case "lin-rect":
			return at(cx + lineInset(w, h) / 2, cy);
		case "win-pane": {
			const inset = lineInset(w, h);
			return at(cx + inset / 2, cy + inset / 2);
		}
		case "sl-rect":
			return at(cx, cy + slope(h) / 2);
		case "doc":
		case "tag-doc":
			return at(cx, cy - docAmplitude(h));
		case "lin-doc":
			return at(cx + lineInset(w, h) / 2, cy - docAmplitude(h));
		case "docs": {
			const o = stackOffset(w, h);
			return at(cx - o, cy + o - docAmplitude(h - 2 * o));
		}
		case "st-rect": {
			const o = stackOffset(w, h);
			return at(cx - o, cy + o);
		}
		case "tri":
			return at(cx, y + (h * (1 + TRIANGLE_CLEAR)) / 2 - TRIANGLE_BASE_GAP / 2);
		case "flip-tri":
			return at(cx, y + (h * (1 - TRIANGLE_CLEAR)) / 2 + TRIANGLE_BASE_GAP / 2);
		case "bang":
		case "cloud":
		case "hourglass":
		case "bolt":
		case "braces":
		case "datastore":
		case "delay":
		case "curv-trap":
		case "fork":
		case "f-circ":
		case "sm-circ":
		case "fr-circ":
		case "cross-circ":
		case "notch-rect":
		case "notch-pent":
		case "flag":
		case "tag-rect":
		case "text":
			return at(cx, cy);
		default:
			return unreachable(shape);
	}
}

/** True for shapes that show no label inside them: the small, filled, framed
 * and crossed circles, the fork/join bar, the hourglass and the lightning
 * bolt. */
export function shapeHidesLabel(shape: NodeShape): boolean {
	switch (shape) {
		case "sm-circ":
		case "f-circ":
		case "fr-circ":
		case "cross-circ":
		case "fork":
		case "hourglass":
		case "bolt":
			return true;
		default:
			return false;
	}
}

// ─── SVG primitives ──────────────────────────────────────────────────────────

type Pt = readonly [number, number];
/** A cubic Bézier: start, two control points, end. */
type Cubic = readonly [Pt, Pt, Pt, Pt];
/** A document's bottom edge, left to right: three cubics end to end. */
type Wave = readonly [Cubic, Cubic, Cubic];

/** Control-point distance that makes a cubic Bézier trace a quarter ellipse. */
const KAPPA = 0.5523;

function round(value: number): number {
	const rounded = Math.round(value * 100) / 100;
	return rounded === 0 ? 0 : rounded;
}

function num(value: number): string {
	return String(round(value));
}

function pt(p: Pt): string {
	return `${num(p[0])} ${num(p[1])}`;
}

function moveTo(p: Pt): string {
	return `M ${pt(p)}`;
}

function lineTo(p: Pt): string {
	return `L ${pt(p)}`;
}

function cubicTo(c1: Pt, c2: Pt, p: Pt): string {
	return `C ${pt(c1)}, ${pt(c2)}, ${pt(p)}`;
}

function quadTo(c: Pt, p: Pt): string {
	return `Q ${pt(c)}, ${pt(p)}`;
}

function lerp(a: Pt, b: Pt, t: number): Pt {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Quarter-ellipse curve from the current point `from` to `to`; `corner` is
 * the corner of the quarter's bounding box the curve bulges towards. */
function arcTo(from: Pt, to: Pt, corner: Pt): string {
	return cubicTo(lerp(from, corner, KAPPA), lerp(to, corner, KAPPA), to);
}

/** Each point of a closed outline paired with the point after it. */
function sides(points: readonly Pt[]): (readonly [Pt, Pt])[] {
	return points.map(
		(from, i) => [from, points[(i + 1) % points.length] ?? from] as const,
	);
}

function polygon(points: readonly Pt[]): string {
	return `${points.map((p, i) => (i === 0 ? moveTo(p) : lineTo(p))).join(" ")} Z`;
}

interface Attrs {
	/** Filled, stroked outline, carrying the paint's extra attributes. */
	outline: string;
	/** Stroked decoration with no fill. */
	line: string;
	/** Solid mark filled with the stroke colour. */
	solid: string;
	/** Stroked outline with no fill, carrying the paint's extra attributes. */
	open: string;
}

function attrsOf(paint: ShapePaint): Attrs {
	const fill = svgEsc(paint.fill);
	const stroke = svgEsc(paint.stroke);
	const width = num(paint.strokeWidth);
	const extra =
		paint.extra === "" || paint.extra.startsWith(" ")
			? paint.extra
			: ` ${paint.extra}`;
	const strokeAttrs = `stroke="${stroke}" stroke-width="${width}"`;
	return {
		outline: ` fill="${fill}" ${strokeAttrs}${extra}`,
		line: ` fill="none" ${strokeAttrs}`,
		solid: ` fill="${stroke}" ${strokeAttrs}${extra}`,
		open: ` fill="none" ${strokeAttrs}${extra}`,
	};
}

function pathEl(d: string, attrs: string): string {
	return `<path d="${d}"${attrs}/>`;
}

function rectEl(
	x: number,
	y: number,
	w: number,
	h: number,
	attrs: string,
	radius = 0,
): string {
	const corner = radius > 0 ? ` rx="${num(radius)}" ry="${num(radius)}"` : "";
	return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"${corner}${attrs}/>`;
}

function circleEl(cx: number, cy: number, r: number, attrs: string): string {
	return `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}"${attrs}/>`;
}

function lineEl(a: Pt, b: Pt, attrs: string): string {
	return `<line x1="${num(a[0])}" y1="${num(a[1])}" x2="${num(b[0])}" y2="${num(b[1])}"${attrs}/>`;
}

function unreachable(shape: never): never {
	throw new Error(`Unhandled flowchart shape: ${String(shape)}`);
}

// ─── Compound outlines ───────────────────────────────────────────────────────

/** A document: a rectangle whose bottom edge is a wave that dips on the left
 * and rises on the right. The wave's trough sits at the middle of the bottom
 * edge, so an edge arriving there meets the outline. */
function documentShape(
	left: number,
	top: number,
	right: number,
	bottom: number,
): { d: string; waveY: (x: number) => number; rightBottom: number } {
	const a = docAmplitude(bottom - top);
	const w = right - left;
	const at = (fx: number, dy: number): Pt => [left + w * fx, bottom - a * dy];
	const wave: Wave = [
		[at(0, 1), at(0.14, 0), at(0.28, 0), at(0.42, 0)],
		[at(0.42, 0), at(0.6, 0), at(0.7, 2), at(0.86, 2)],
		[at(0.86, 2), at(0.93, 2), at(0.97, 1.8), at(1, 1.5)],
	];
	const back = [...wave]
		.reverse()
		.map(([start, c1, c2]) => cubicTo(c2, c1, start));
	const d = [
		moveTo([left, top]),
		lineTo([right, top]),
		lineTo(at(1, 1.5)),
		...back,
		"Z",
	].join(" ");
	return {
		d,
		waveY: (x) => cubicY(wave, x),
		rightBottom: bottom - a * 1.5,
	};
}

/** The y of a wave at the given x. */
function cubicY(chain: Wave, x: number): number {
	const segment = chain.find((s) => x <= s[3][0]) ?? chain[2];
	const along = (t: number, axis: 0 | 1): number => {
		const u = 1 - t;
		return (
			u * u * u * segment[0][axis] +
			3 * u * u * t * segment[1][axis] +
			3 * u * t * t * segment[2][axis] +
			t * t * t * segment[3][axis]
		);
	};
	let low = 0;
	let high = 1;
	for (let i = 0; i < 24; i++) {
		const mid = (low + high) / 2;
		if (along(mid, 0) < x) low = mid;
		else high = mid;
	}
	return along((low + high) / 2, 1);
}

/** One full sine period from `(x0, mid)` to `(x1, mid)`, swinging by `swing`
 * first and by `-swing` second. */
function sineWave(x0: number, x1: number, mid: number, swing: number): string {
	const quarter = (x1 - x0) / 4;
	const parts: string[] = [];
	for (let i = 0; i < 4; i++) {
		const xa = x0 + quarter * i;
		const xb = xa + quarter;
		const peak = i < 2 ? mid + swing : mid - swing;
		const shoulder = mid + (peak - mid) * 0.5123;
		if (i % 2 === 0) {
			parts.push(
				cubicTo(
					[xa + quarter * 0.3261, shoulder],
					[xa + quarter * 0.6381, peak],
					[xb, peak],
				),
			);
		} else {
			parts.push(
				cubicTo(
					[xa + quarter * 0.3619, peak],
					[xa + quarter * 0.6739, shoulder],
					[xb, mid],
				),
			);
		}
	}
	return parts.join(" ");
}

/** How far a point can travel along a unit direction before leaving `box`. */
function room(p: Pt, dx: number, dy: number, box: ShapeBox): number {
	let limit = Number.POSITIVE_INFINITY;
	if (dx < 0) limit = Math.min(limit, (p[0] - box.x) / -dx);
	if (dx > 0) limit = Math.min(limit, (box.x + box.width - p[0]) / dx);
	if (dy < 0) limit = Math.min(limit, (p[1] - box.y) / -dy);
	if (dy > 0) limit = Math.min(limit, (box.y + box.height - p[1]) / dy);
	return Math.max(0, limit);
}

/** A cloud: bumps all around the box, more of them along the top and bottom
 * of a wider box. The bumps at the middle of each side reach the box edge, so
 * edges arriving there meet the outline. */
function cloudPath(box: ShapeBox): string {
	const { x, y, width: w, height: h } = box;
	const r = x + w;
	const b = y + h;
	const cx = x + w / 2;
	const ix = Math.min(w * 0.1, h * 0.25);
	const iy = Math.min(h * 0.22, w * 0.2);
	// An odd number of bumps across, so one sits at the middle.
	const across = clamp(Math.floor((w - ix * 2) / 88) * 2 + 1, 3, 11);
	const step = (w - ix * 2) / across;
	const columns = Array.from(
		{ length: across - 1 },
		(_, i) => x + ix + step * (i + 1),
	);
	// The dips between bumps, clockwise from the upper left.
	const valleys: Pt[] = [
		[x + ix, y + h * 0.28],
		...columns.map((vx): Pt => [vx, y + iy]),
		[r - ix, y + h * 0.28],
		[r - ix, y + h * 0.72],
		...columns.reverse().map((vx): Pt => [vx, b - iy]),
		[x + ix, y + h * 0.72],
	];
	const parts: string[] = [];
	for (const [from, to] of sides(valleys)) {
		if (parts.length === 0) parts.push(moveTo(from));
		const dx = to[0] - from[0];
		const dy = to[1] - from[1];
		const length = Math.hypot(dx, dy);
		if (length === 0) continue;
		// Outward normal of a clockwise outline.
		const nx = dy / length;
		const ny = -dx / length;
		const reach = Math.min(room(from, nx, ny, box), room(to, nx, ny, box));
		let rise: number;
		if (dx !== 0 && dy !== 0) {
			// A corner bump: a little flatter than a half circle.
			rise = Math.min(length * 0.45, reach);
		} else if (dy === 0 && Math.abs((from[0] + to[0]) / 2 - cx) > step / 4) {
			// A bump beside the middle one stays a little lower.
			rise = reach * 0.8;
		} else {
			rise = reach;
		}
		const fromCorner: Pt = [from[0] + nx * rise, from[1] + ny * rise];
		const toCorner: Pt = [to[0] + nx * rise, to[1] + ny * rise];
		const apex = lerp(fromCorner, toCorner, 0.5);
		parts.push(arcTo(from, apex, fromCorner), arcTo(apex, to, toCorner));
	}
	parts.push("Z");
	return parts.join(" ");
}

/** A bang: a burst of pointed cusps joined by curves that dip inwards, more
 * of them around a larger box. A cusp sits at the middle of each side, so
 * edges arriving there meet the outline. */
function bangPath(box: ShapeBox): string {
	const { x, y, width: w, height: h } = box;
	const dip = Math.min(6, w * 0.1, h * 0.1);
	// Even counts, so a cusp sits at the middle of each side.
	const across = Math.max(4, Math.round((w * 0.9) / 60) * 2);
	const down = Math.max(2, Math.round((h * 0.72) / 50) * 2);
	// Cusps as fractions of the box: the top row bows down towards its ends
	// and the right column bows in towards its ends.
	const top = Array.from({ length: across + 1 }, (_, i): Pt => {
		const t = i / across;
		return [0.05 + 0.9 * t, 0.14 * (2 * t - 1) ** 2];
	});
	const right = Array.from({ length: down - 1 }, (_, i): Pt => {
		const t = (i + 1) / down;
		return [1 - 0.05 * (2 * t - 1) ** 2, 0.14 + 0.72 * t];
	});
	const cusps = [
		...top,
		...right,
		...top.map(([fx, fy]): Pt => [1 - fx, 1 - fy]),
		...right.map(([fx, fy]): Pt => [1 - fx, 1 - fy]),
	].map(([fx, fy]): Pt => [x + w * fx, y + h * fy]);
	const parts: string[] = [];
	for (const [from, to] of sides(cusps)) {
		if (parts.length === 0) parts.push(moveTo(from));
		const dx = to[0] - from[0];
		const dy = to[1] - from[1];
		const length = Math.hypot(dx, dy) || 1;
		const mid = lerp(from, to, 0.5);
		// Inward normal of a clockwise outline; a quadratic curve dips
		// half as far as its control point.
		const control: Pt = [
			mid[0] + (-dy / length) * dip * 2,
			mid[1] + (dx / length) * dip * 2,
		];
		parts.push(quadTo(control, to));
	}
	parts.push("Z");
	return parts.join(" ");
}

/** A curly brace whose tip is at `tipX` and whose ends are at `endX`. */
function bracePath(
	tipX: number,
	endX: number,
	top: number,
	bottom: number,
): string {
	const spine = (tipX + endX) / 2;
	const cy = (top + bottom) / 2;
	const r = Math.min(6, (bottom - top) / 4);
	return [
		moveTo([endX, top]),
		quadTo([spine, top], [spine, top + r]),
		lineTo([spine, cy - r]),
		quadTo([spine, cy], [tipX, cy]),
		quadTo([spine, cy], [spine, cy + r]),
		lineTo([spine, bottom - r]),
		quadTo([spine, bottom], [endX, bottom]),
	].join(" ");
}

/** The front half of a horizontal ellipse: from its left end, down through
 * its lowest point, to its right end. */
function frontRim(left: number, right: number, y: number, ry: number): string {
	const cx = (left + right) / 2;
	return [
		moveTo([left, y]),
		arcTo([left, y], [cx, y + ry], [left, y + ry]),
		arcTo([cx, y + ry], [right, y], [right, y + ry]),
	].join(" ");
}

// ─── Rendering ───────────────────────────────────────────────────────────────

/** SVG elements (strings) drawing the shape's outline and decorations inside
 * `box`. No text. Everything stays within `box`. Empty for a text block and
 * for the shapes in `LEGACY_SHAPE`. */
export function renderShape(
	shape: NodeShape,
	box: ShapeBox,
	paint: ShapePaint,
): string[] {
	if (isBracket(shape)) return bracketShape(shape, box, paint);
	const { x, y, width: w, height: h } = box;
	const r = x + w;
	const b = y + h;
	const cx = x + w / 2;
	const cy = y + h / 2;
	const attrs = attrsOf(paint);
	const outline = (d: string) => pathEl(d, attrs.outline);
	const stroke = (d: string) => pathEl(d, attrs.line);
	const rect = () => rectEl(x, y, w, h, attrs.outline);

	switch (shape) {
		case "text":
			return [];

		// ── Rectangles with a cut, a line or a tag ──
		case "notch-rect": {
			const cut = Math.min(CORNER, h / 3, w / 3);
			return [
				outline(
					polygon([
						[x + cut, y],
						[r, y],
						[r, b],
						[x, b],
						[x, y + cut],
					]),
				),
			];
		}
		case "notch-pent": {
			const cut = Math.min(CORNER, h / 3, w / 4);
			return [
				outline(
					polygon([
						[x + cut, y],
						[r - cut, y],
						[r, y + cut],
						[r, b],
						[x, b],
						[x, y + cut],
					]),
				),
			];
		}
		case "sl-rect":
			return [
				outline(
					polygon([
						[x, y + slope(h)],
						[r, y],
						[r, b],
						[x, b],
					]),
				),
			];
		case "lin-rect": {
			const inset = lineInset(w, h);
			return [rect(), lineEl([x + inset, y], [x + inset, b], attrs.line)];
		}
		case "div-rect": {
			const inset = dividerInset(h);
			return [rect(), lineEl([x, y + inset], [r, y + inset], attrs.line)];
		}
		case "win-pane": {
			const inset = lineInset(w, h);
			return [
				rect(),
				lineEl([x + inset, y], [x + inset, b], attrs.line),
				lineEl([x, y + inset], [r, y + inset], attrs.line),
			];
		}
		case "tag-rect": {
			const tag = Math.min(CORNER, h / 4, w / 4);
			return [rect(), lineEl([r - tag, b], [r, b - tag], attrs.line)];
		}
		case "st-rect": {
			const o = stackOffset(w, h);
			return [2, 1, 0].map((i) =>
				rectEl(x + o * i, y + o * (2 - i), w - o * 2, h - o * 2, attrs.outline),
			);
		}
		case "datastore":
			return [
				rectEl(x, y, w, h, ` fill="${svgEsc(paint.fill)}" stroke="none"`),
				lineEl([x, y], [r, y], attrs.open),
				lineEl([x, b], [r, b], attrs.open),
			];
		case "fork":
			return [rectEl(x, y, w, h, attrs.solid)];

		// ── Documents and the flag ──
		case "doc":
			return [outline(documentShape(x, y, r, b).d)];
		case "lin-doc": {
			const doc = documentShape(x, y, r, b);
			const inset = lineInset(w, h);
			return [
				outline(doc.d),
				lineEl([x + inset, y], [x + inset, doc.waveY(x + inset)], attrs.line),
			];
		}
		case "tag-doc": {
			const doc = documentShape(x, y, r, b);
			const tag = Math.min(CORNER, h / 4, w / 4);
			return [
				outline(doc.d),
				lineEl(
					[r - tag, doc.waveY(r - tag)],
					[r, doc.rightBottom - tag],
					attrs.line,
				),
			];
		}
		case "docs": {
			const o = stackOffset(w, h);
			return [2, 1, 0].map((i) =>
				outline(
					documentShape(x + o * i, y + o * (2 - i), r - o * (2 - i), b - o * i)
						.d,
				),
			);
		}
		case "flag": {
			const a = flagAmplitude(h);
			return [
				outline(
					[
						moveTo([x, y + a]),
						sineWave(x, r, y + a, -a),
						lineTo([r, b - a]),
						sineWave(r, x, b - a, a),
						"Z",
					].join(" "),
				),
			];
		}

		// ── Shapes with curved sides ──
		case "delay": {
			const rx = Math.min(h / 2, w / 2);
			return [
				outline(
					[
						moveTo([x, y]),
						lineTo([r - rx, y]),
						arcTo([r - rx, y], [r, cy], [r, y]),
						arcTo([r, cy], [r - rx, b], [r, b]),
						lineTo([x, b]),
						"Z",
					].join(" "),
				),
			];
		}
		case "curv-trap": {
			const point = Math.min(h / 4, w / 4);
			const rx = Math.min(h / 2, w / 3);
			return [
				outline(
					[
						moveTo([x + point, y]),
						lineTo([r - rx, y]),
						arcTo([r - rx, y], [r, cy], [r, y]),
						arcTo([r, cy], [r - rx, b], [r, b]),
						lineTo([x + point, b]),
						lineTo([x, cy]),
						"Z",
					].join(" "),
				),
			];
		}
		case "bow-rect": {
			const d = bowDepth(w, h);
			return [
				outline(
					[
						moveTo([x + d, y]),
						lineTo([r, y]),
						arcTo([r, y], [r - d, cy], [r - d, y]),
						arcTo([r - d, cy], [r, b], [r - d, b]),
						lineTo([x + d, b]),
						arcTo([x + d, b], [x, cy], [x, b]),
						arcTo([x, cy], [x + d, y], [x, y]),
						"Z",
					].join(" "),
				),
			];
		}
		case "h-cyl": {
			const rx = horizontalCylinderCap(w, h);
			return [
				outline(
					[
						moveTo([x + rx, y]),
						lineTo([r - rx, y]),
						arcTo([r - rx, y], [r, cy], [r, y]),
						arcTo([r, cy], [r - rx, b], [r, b]),
						lineTo([x + rx, b]),
						arcTo([x + rx, b], [x, cy], [x, b]),
						arcTo([x, cy], [x + rx, y], [x, y]),
						"Z",
					].join(" "),
				),
				stroke(
					[
						moveTo([r - rx, y]),
						arcTo([r - rx, y], [r - rx * 2, cy], [r - rx * 2, y]),
						arcTo([r - rx * 2, cy], [r - rx, b], [r - rx * 2, b]),
					].join(" "),
				),
			];
		}
		case "lin-cyl": {
			const ry = cylinderCap(w, h);
			const gap = cylinderRingGap(h);
			return [
				outline(
					[
						moveTo([x, y + ry]),
						arcTo([x, y + ry], [cx, y], [x, y]),
						arcTo([cx, y], [r, y + ry], [r, y]),
						lineTo([r, b - ry]),
						arcTo([r, b - ry], [cx, b], [r, b]),
						arcTo([cx, b], [x, b - ry], [x, b]),
						"Z",
					].join(" "),
				),
				stroke(frontRim(x, r, y + ry, ry)),
				stroke(frontRim(x, r, y + ry + gap, ry)),
			];
		}
		case "bucket": {
			const rim = bucketRim(w, h);
			const taper = Math.min(8, w * 0.1);
			const base = rim * 0.75;
			return [
				outline(
					[
						moveTo([x, y + rim]),
						arcTo([x, y + rim], [cx, y], [x, y]),
						arcTo([cx, y], [r, y + rim], [r, y]),
						lineTo([r - taper, b - base]),
						arcTo([r - taper, b - base], [cx, b], [r - taper, b]),
						arcTo([cx, b], [x + taper, b - base], [x + taper, b]),
						"Z",
					].join(" "),
				),
				stroke(frontRim(x, r, y + rim, rim)),
			];
		}

		// ── Polygons ──
		case "tri":
			return [
				outline(
					polygon([
						[cx, y],
						[r, b],
						[x, b],
					]),
				),
			];
		case "flip-tri":
			return [
				outline(
					polygon([
						[x, y],
						[r, y],
						[cx, b],
					]),
				),
			];
		case "hourglass":
			return [
				outline(
					polygon([
						[x, y],
						[r, y],
						[x, b],
						[r, b],
					]),
				),
			];
		case "bolt":
			return [
				outline(
					polygon(BOLT_POINTS.map(([fx, fy]): Pt => [x + w * fx, y + h * fy])),
				),
			];
		case "folder": {
			const tab = folderTab(h);
			const flat = cx + Math.min(3, w / 8);
			const slant = Math.min(5, w / 8);
			return [
				outline(
					polygon([
						[x, y],
						[flat, y],
						[flat + slant, y + tab],
						[r, y + tab],
						[r, b],
						[x, b],
					]),
				),
			];
		}

		// ── Circles ──
		case "sm-circ":
		case "f-circ":
			return [circleEl(cx, cy, Math.min(w, h) / 2, attrs.solid)];
		case "fr-circ": {
			const radius = Math.min(w, h) / 2;
			return [
				circleEl(cx, cy, radius, attrs.outline),
				circleEl(cx, cy, radius * 0.55, attrs.solid),
			];
		}
		case "cross-circ": {
			const radius = Math.min(w, h) / 2;
			const reach = radius * Math.SQRT1_2;
			return [
				circleEl(cx, cy, radius, attrs.outline),
				lineEl([cx - reach, cy - reach], [cx + reach, cy + reach], attrs.line),
				lineEl([cx + reach, cy - reach], [cx - reach, cy + reach], attrs.line),
			];
		}

		// ── Braces ──
		case "brace":
			return [pathEl(bracePath(x, x + braceWidth(w), y, b), attrs.open)];
		case "brace-r":
			return [pathEl(bracePath(r, r - braceWidth(w), y, b), attrs.open)];
		case "braces":
			return [
				pathEl(bracePath(x, x + braceWidth(w), y, b), attrs.open),
				pathEl(bracePath(r, r - braceWidth(w), y, b), attrs.open),
			];

		// ── Pictograms ──
		case "cloud":
			return [outline(cloudPath(box))];
		case "bang":
			return [outline(bangPath(box))];
		case "person": {
			const head = personHead(w, h);
			const bodyHeight = h - head.rise;
			return [
				rectEl(
					x,
					y + head.rise,
					w,
					bodyHeight,
					attrs.outline,
					Math.min(12, bodyHeight * 0.4, w / 4),
				),
				circleEl(cx, y + head.radius, head.radius, attrs.outline),
			];
		}
		case "browser": {
			const bar = windowBar(h);
			const out = [
				rectEl(x, y, w, h, attrs.outline, windowRadius(w, h)),
				lineEl([x, y + bar], [r, y + bar], attrs.line),
			];
			const dot = bar / 7;
			if (w >= bar * 3) {
				for (let i = 0; i < 3; i++) {
					out.push(
						circleEl(
							x + bar * 0.65 + i * bar * 0.5,
							y + bar / 2,
							dot,
							` fill="${svgEsc(paint.stroke)}" stroke="none"`,
						),
					);
				}
			}
			const addressLeft = x + bar * 2.3;
			const addressRight = r - bar * 0.55;
			if (addressRight - addressLeft >= bar) {
				out.push(
					rectEl(
						addressLeft,
						y + bar * 0.25,
						addressRight - addressLeft,
						bar * 0.5,
						`${attrs.line} stroke-opacity="0.6"`,
						bar / 7,
					),
				);
			}
			return out;
		}
		case "console": {
			const bar = windowBar(h);
			const out = [rectEl(x, y, w, h, attrs.outline, windowRadius(w, h))];
			if (w >= bar * 2.5) {
				// Prompt glyph `>_` in the top-left corner.
				const u = bar / 14;
				out.push(
					stroke(
						[
							moveTo([x + 8 * u, y + 5 * u]),
							lineTo([x + 12 * u, y + 8.5 * u]),
							lineTo([x + 8 * u, y + 12 * u]),
							moveTo([x + 15 * u, y + 12 * u]),
							lineTo([x + 21 * u, y + 12 * u]),
						].join(" "),
					),
				);
			}
			return out;
		}
		default:
			return unreachable(shape);
	}
}

function windowRadius(w: number, h: number): number {
	return Math.min(WINDOW_RADIUS, w / 4, h / 4);
}

/** Corners of a lightning bolt, clockwise from the top tip, as fractions of
 * the box. The tips sit near the middle of the top and bottom edges. */
const BOLT_POINTS: readonly Pt[] = [
	[0.62, 0],
	[0, 0.56],
	[0.46, 0.56],
	[0.38, 1],
	[1, 0.44],
	[0.54, 0.44],
];

// ─── The bracket shapes ──────────────────────────────────────────────────────

function bracketShape(
	shape: BracketShape,
	box: ShapeBox,
	paint: ShapePaint,
): string[] {
	const { x, y, width: w, height: h } = box;
	const cx = x + w / 2;
	const cy = y + h / 2;
	const { fill, stroke, extra } = paint;
	const sw = paint.strokeWidth;
	const els: string[] = [];
	switch (shape) {
		case "rect":
			els.push(
				`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		case "rounded":
			els.push(
				`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" ry="8" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		case "stadium":
			els.push(
				`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		case "fr-rect":
			els.push(
				`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				`<line x1="${x + 6}" y1="${y}" x2="${x + 6}" y2="${y + h}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				`<line x1="${x + w - 6}" y1="${y}" x2="${x + w - 6}" y2="${y + h}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		case "cyl": {
			const ry = CYLINDER_CAP_RY;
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
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				`<path d="${horizon}" fill="none" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "circle": {
			const r = Math.max(w, h) / 2;
			els.push(
				`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "dbl-circ": {
			const r = Math.max(w, h) / 2;
			els.push(
				`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
				`<circle cx="${cx}" cy="${cy}" r="${r - 5}" fill="none" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "odd": {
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
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "diam": {
			const path = [
				`M ${cx} ${y}`,
				`L ${x + w} ${cy}`,
				`L ${cx} ${y + h}`,
				`L ${x} ${cy}`,
				`Z`,
			].join(" ");
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "hex": {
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
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "lean-r": {
			const skew = 12;
			const path = [
				`M ${x + skew} ${y}`,
				`L ${x + w} ${y}`,
				`L ${x + w - skew} ${y + h}`,
				`L ${x} ${y + h}`,
				`Z`,
			].join(" ");
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "lean-l": {
			const skew = 12;
			const path = [
				`M ${x} ${y}`,
				`L ${x + w - skew} ${y}`,
				`L ${x + w} ${y + h}`,
				`L ${x + skew} ${y + h}`,
				`Z`,
			].join(" ");
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "trap-b": {
			const skew = 12;
			const path = [
				`M ${x + skew} ${y}`,
				`L ${x + w - skew} ${y}`,
				`L ${x + w} ${y + h}`,
				`L ${x} ${y + h}`,
				`Z`,
			].join(" ");
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "trap-t": {
			const skew = 12;
			const path = [
				`M ${x} ${y}`,
				`L ${x + w} ${y}`,
				`L ${x + w - skew} ${y + h}`,
				`L ${x + skew} ${y + h}`,
				`Z`,
			].join(" ");
			els.push(
				`<path d="${path}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
		}
		case "ellipse":
			els.push(
				`<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"${extra}/>`,
			);
			break;
	}
	return els;
}
