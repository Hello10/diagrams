/**
 * Shared SVG rendering primitives used by every diagram renderer.
 *
 * Everything in here is a pure function — no `this`, no AST coupling. Subclass
 * methods that need to compose these primitives import them directly.
 */

import {
	COLOR_PRIMARY,
	COLOR_LINE,
	COLOR_LABEL,
	COLOR_MAIN_BKG,
	COLOR_NOTE_BORDER,
	COLOR_NOTE_BKG,
	COLOR_NOTE_FOLD,
	COLOR_NOTE_TEXT,
	COLOR_TEXT,
	COLOR_PRIMARY_TEXT,
	FONT_FAMILY,
	FONT_SIZE_BODY,
	FONT_SIZE_LABEL,
	FONT_SIZE_TITLE,
	RADIUS_COMPOUND,
	STROKE_EMPHASIZED,
} from "./style.ts";

/** Escape characters that have special meaning in SVG text/attribute values. */
export function svgEsc(str: string): string {
	return str
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

/** Approximate the rendered width of a text run. Conservative enough for
 * layout decisions but not pixel-exact. */
export function estimateTextWidth(
	text: string,
	fontSize: number = FONT_SIZE_BODY,
): number {
	return text.length * fontSize * 0.6;
}

/** The width of words set in the sans face, closer than
 * `estimateTextWidth`: for a line that places something after its text. */
export function proseWidth(
	text: string,
	fontSize: number = FONT_SIZE_BODY,
): number {
	let em = 0;
	for (const c of text) {
		if (/[iljtfrI.,;:'|!()[\] ]/.test(c)) em += 0.29;
		else if (/[mwMW@%]/.test(c)) em += 0.8;
		else if (/[A-Z0-9#&]/.test(c)) em += 0.62;
		else em += 0.5;
	}
	return em * fontSize;
}

// ─── End markers ─────────────────────────────────────────────────────────────

/** The shape on the end of a line, drawn pointing right in a box `width`
 * by `height`. `tip` is the x of the point that sits on the line's end. */
export interface MarkerHead {
	width: number;
	height: number;
	tip: number;
	/** The element drawn. */
	shape: string;
	/** True for a shape that looks the same turned round. */
	symmetric?: boolean;
}

function pathHead(
	width: number,
	height: number,
	tip: number,
	d: string,
	paint: string,
): MarkerHead {
	return { width, height, tip, shape: `<path d="${d}" ${paint}/>` };
}

function outlined(color: string): string {
	return `fill="none" stroke="${color}" stroke-width="1.2"`;
}

/** Every head the diagrams put on the end of a line. */
export const markerHeads = {
	/** A filled arrowhead. */
	arrow: (color: string = COLOR_LINE) =>
		pathHead(10, 10, 10, "M 0 0 L 10 5 L 0 10 z", `fill="${color}"`),
	/** The half of an arrowhead above the line, and the half below it. */
	halfTop: (color: string = COLOR_LINE) =>
		pathHead(10, 10, 10, "M 0 0 L 10 5 L 0 5 z", `fill="${color}"`),
	halfBottom: (color: string = COLOR_LINE) =>
		pathHead(10, 10, 10, "M 0 5 L 10 5 L 0 10 z", `fill="${color}"`),
	/** An open arrowhead, and the one stroke of it above or below the line. */
	open: (color: string = COLOR_LINE) =>
		pathHead(12, 12, 11, "M 2 1.5 L 11 6 L 2 10.5", outlined(color)),
	stickTop: (color: string = COLOR_LINE) =>
		pathHead(12, 12, 11, "M 2 1 L 11 6", outlined(color)),
	stickBottom: (color: string = COLOR_LINE) =>
		pathHead(12, 12, 11, "M 2 11 L 11 6", outlined(color)),
	/** A cross over the end of the line. */
	cross: (color: string = COLOR_LINE) =>
		pathHead(12, 12, 11, "M 3 2 L 11 10 M 11 2 L 3 10", outlined(color)),
	/** A dot, and a heavier cross, that sit just inside the end of the
	 * line. */
	dot: (color: string = COLOR_LINE): MarkerHead => ({
		width: 10,
		height: 10,
		tip: 9,
		shape: `<circle cx="5" cy="5" r="4" fill="${color}"/>`,
		symmetric: true,
	}),
	heavyCross: (color: string = COLOR_LINE): MarkerHead => ({
		...pathHead(
			10,
			10,
			9,
			"M 1.5 1.5 L 8.5 8.5 M 8.5 1.5 L 1.5 8.5",
			`stroke="${color}" stroke-width="1.5" fill="none"`,
		),
		symmetric: true,
	}),
	/** A hollow triangle. */
	triangle: () =>
		pathHead(
			14,
			14,
			14,
			"M 0 0 L 14 7 L 0 14 z",
			`fill="${COLOR_MAIN_BKG}" stroke="${COLOR_LINE}" stroke-width="1.2"`,
		),
	/** A diamond, filled with `fill`. */
	diamond: (fill: string) =>
		pathHead(
			16,
			10,
			16,
			"M 0 5 L 8 0 L 16 5 L 8 10 z",
			`fill="${fill}" stroke="${COLOR_LINE}" stroke-width="1.2"`,
		),
};

/** A `<marker>` definition for one head. For the `end` of a line it is
 * drawn as it is; for the `start` it is drawn mirrored, which works where
 * `auto-start-reverse` does not; for `either`, one definition turns round
 * by itself at a start. */
export function endMarker(
	id: string,
	head: MarkerHead,
	at: "end" | "start" | "either" = "end",
): string {
	const start = at === "start";
	const shape =
		start && !head.symmetric
			? head.shape.replace(
					/ d="([^"]*)"/,
					(_, d: string) => ` d="${mirrorPath(d, head.width)}"`,
				)
			: head.shape;
	const refX = start ? head.width - head.tip : head.tip;
	const orient = at === "either" ? "auto-start-reverse" : "auto";
	return `<marker id="${id}" markerWidth="${head.width}" markerHeight="${head.height}" refX="${refX}" refY="${head.height / 2}" orient="${orient}" markerUnits="strokeWidth">${shape}</marker>`;
}

/** Path data flipped left to right within a box `width` wide. */
function mirrorPath(d: string, width: number): string {
	return d.replace(/([ML]) ([\d.]+) /g, (_, cmd: string, x: string) => {
		return `${cmd} ${width - Number(x)} `;
	});
}

/** A `<marker>` definition for a plain arrowhead. */
export function arrowMarker(id: string, fill: string = COLOR_LINE): string {
	return endMarker(id, markerHeads.arrow(fill));
}

// ─── SVG envelope ────────────────────────────────────────────────────────────

export interface SvgRootOptions {
	width: number;
	height: number;
	/** The SVG body content (everything inside `<svg>...</svg>` except the
	 * shared `<style>` block and optional `<defs>`). */
	body: string;
	/** Optional `<defs>` contents (arrow markers, gradients, etc). */
	defs?: string;
	/** Additional CSS declarations appended to the default `text` rule.
	 * E.g. `"fill: #000; cursor: default;"` for diagrams that need their own
	 * text styling on top of the shared defaults. */
	extraTextStyles?: string;
	/** Accessible name, written as the SVG's `<title>`. */
	accTitle?: string;
	/** Accessible description, written as the SVG's `<desc>`. */
	accDescr?: string;
}

/** Build the standard SVG document envelope. Every renderer uses the same
 * `<style>` defaults (FONT_FAMILY, FONT_SIZE_BODY), and the same fill for
 * what names none: text is in the theme's text colour unless it says
 * otherwise. Pass `extraTextStyles` to
 * append additional CSS to the `text` rule. Diagram-type-specific defs
 * (e.g. arrow markers) go in `defs`. */
export function svgRoot(opts: SvgRootOptions): string {
	const { width, height, body, defs, extraTextStyles, accTitle, accDescr } =
		opts;
	const textRule = `text { font-family: ${FONT_FAMILY}; font-size: ${FONT_SIZE_BODY}px;${extraTextStyles ? ` ${extraTextStyles}` : ""} }`;
	const defsBlock = defs ? `<defs>${defs}</defs>` : "";
	const described = accTitle || accDescr ? ' role="img"' : "";
	const access = `${accTitle ? `<title>${svgEsc(accTitle)}</title>` : ""}${accDescr ? `<desc>${svgEsc(accDescr)}</desc>` : ""}`;
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="${COLOR_TEXT}"${described}>${access}`,
		`<style>${textRule}</style>`,
		defsBlock,
		body,
		`</svg>`,
	].join("\n");
}

// ─── Text helpers ────────────────────────────────────────────────────────────

export type TextAnchor = "start" | "middle" | "end";

/** Render an edge label — small text in the label color. Used wherever a
 * diagram annotates an edge or arrow with a string. */
export function edgeLabel(
	x: number,
	y: number,
	text: string,
	anchor: TextAnchor = "start",
	fill: string = COLOR_LABEL,
): string {
	const anchorAttr = anchor === "start" ? "" : ` text-anchor="${anchor}"`;
	return `<text x="${x}" y="${y}"${anchorAttr} font-size="${FONT_SIZE_LABEL}" fill="${fill}">${svgEsc(text)}</text>`;
}

/** Render a centered diagram title above the canvas. Returns an empty string
 * when `text` is undefined / empty so callers can splice unconditionally. */
export function renderTitle(
	text: string | undefined,
	centerX: number,
	y: number,
): string {
	if (!text) return "";
	return `<text x="${centerX}" y="${y}" text-anchor="middle" font-weight="bold" font-size="${FONT_SIZE_TITLE}" fill="${COLOR_TEXT}">${svgEsc(text)}</text>`;
}

// ─── Compound container frame ───────────────────────────────────────────────

export interface CompoundFrameOptions {
	x: number;
	y: number;
	width: number;
	height: number;
	/** Height of the dark header strip at the top. */
	headerHeight: number;
	/** Label shown in the header strip. */
	label: string;
	/** Corner radius for both the outer body and the header strip's top
	 * corners. Defaults to `RADIUS_COMPOUND`. */
	radius?: number;
	/** Body fill. Defaults to white. */
	fill?: string;
	/** Border and header colour. Defaults to `COLOR_PRIMARY`. */
	stroke?: string;
	/** Border width. Defaults to `STROKE_EMPHASIZED`. */
	strokeWidth?: number;
	/** Further attributes for the body, each with a leading space. */
	extra?: string;
	/** Further attributes for the label, each with a leading space; a
	 * `fill` here replaces the white. */
	labelAttrs?: string;
}

/** Render the "card" frame for a compound container (state-diagram substate,
 * flowchart subgraph, etc.): a white rounded body with a dark header strip
 * at the top carrying a centered white label. Used by every renderer that
 * draws nested scopes so the visual language stays consistent. */
export function renderCompoundFrame(opts: CompoundFrameOptions): string {
	const { x, y, width, height, headerHeight, label } = opts;
	const radius = opts.radius ?? RADIUS_COMPOUND;
	const header = [
		`M ${x} ${y + radius}`,
		`a ${radius} ${radius} 0 0 1 ${radius} -${radius}`,
		`h ${width - radius * 2}`,
		`a ${radius} ${radius} 0 0 1 ${radius} ${radius}`,
		`v ${headerHeight - radius}`,
		`h -${width}`,
		`z`,
	].join(" ");
	const stroke = opts.stroke ?? COLOR_PRIMARY;
	const labelAttrs = opts.labelAttrs ?? "";
	const labelFill = labelAttrs.includes(" fill=")
		? ""
		: ` fill="${COLOR_PRIMARY_TEXT}"`;
	return [
		`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" ry="${radius}" fill="${opts.fill ?? COLOR_MAIN_BKG}" stroke="${stroke}" stroke-width="${opts.strokeWidth ?? STROKE_EMPHASIZED}"${opts.extra ?? ""}/>`,
		`<path d="${header}" fill="${stroke}"/>`,
		`<text x="${x + width / 2}" y="${y + headerHeight / 2 + 4}" text-anchor="middle"${labelFill} font-weight="600"${labelAttrs}>${svgEsc(label)}</text>`,
	].join("");
}

// ─── Sticky note ─────────────────────────────────────────────────────────────

/** Width of the folded-corner triangle. Fixed for visual consistency — every
 * sticky note in every diagram type uses the same fold. */
const NOTE_FOLD = 8;

export interface StickyNoteOptions {
	x: number;
	y: number;
	width: number;
	height: number;
	/** The note's text. Line breaks (`\n`) give one line each, centred in
	 * the note together. */
	text: string;
	/** Distance between the baselines of two lines. Defaults to 15. */
	lineHeight?: number;
}

/** Render a sticky-note shape (rounded rectangle body with a folded bottom-right
 * corner) plus its label text. Used by state-diagram notes and
 * sequence-diagram notes — same visual treatment in both. */
export function renderStickyNote(opts: StickyNoteOptions): string {
	const { x, y, width: w, height: h, text, lineHeight = 15 } = opts;
	const lines = text.split("\n");
	const first = y + h / 2 + 4 - ((lines.length - 1) * lineHeight) / 2;
	const content =
		lines.length === 1
			? svgEsc(text)
			: lines
					.map(
						(line, i) =>
							`<tspan x="${x + w / 2}" y="${first + i * lineHeight}">${svgEsc(line)}</tspan>`,
					)
					.join("");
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
		`<path d="${body}" fill="${COLOR_NOTE_BKG}" stroke="${COLOR_NOTE_BORDER}" stroke-width="1"/>`,
		`<path d="${foldTri}" fill="${COLOR_NOTE_FOLD}" stroke="${COLOR_NOTE_BORDER}" stroke-width="1"/>`,
		`<text x="${x + w / 2}" y="${first}" text-anchor="middle" font-size="${FONT_SIZE_LABEL}" fill="${COLOR_NOTE_TEXT}">${content}</text>`,
	].join("");
}
