/**
 * Shared design tokens for all diagram renderers.
 *
 * Renderers import semantic tokens (COLOR_EDGE, FONT_SIZE_BODY, etc.) rather
 * than hard-coding values. Tokens are documented by purpose, not appearance —
 * "edge stroke" not "dark gray" — so palette adjustments here propagate
 * predictably across diagram types.
 *
 * The faces and colours are a theme. `DEFAULT_THEME` is what they are
 * unless a drawing is given another: `withTheme` sets them for as long as
 * one drawing takes. A renderer reads a token when it draws, never when
 * its module loads, so it draws in the theme it is given.
 */

// ─── Theme ───────────────────────────────────────────────────────────────────

export type Theme = {
	/** The face text is set in. */
	fontSans: string;
	/** The face code and identifiers are set in. */
	fontMono: string;
	/** The page a drawing sits on: what lifts a label or a mark off the
	 * lines behind it. */
	paper: string;
	/** Primary text + standard edges. */
	text: string;
	/** Text on a dark fill (a header strip, a badge, a dark node). */
	textOnDark: string;
	/** Edge labels and tertiary text. */
	label: string;
	/** Subdued markers (group headers, note authors, etc.). */
	subdued: string;
	/** Subdued auxiliary text (note placement hints). */
	textDim: string;
	/** Standard edge stroke (matches `text` — two tokens because the role
	 * differs even if today the value is the same). */
	edge: string;
	/** Thick / emphasized edges and dark-fill node headers. */
	edgeThick: string;
	/** Dashed auxiliary lines (lifelines, group separators). */
	edgeDashed: string;
	/** Default node fill, and the paper a ui frame is drawn on. */
	nodeFill: string;
	/** Default node stroke. */
	nodeStroke: string;
	/** Compound / cluster header fill (state diagram compound, etc.). */
	compoundHeaderFill: string;
	/** Cluster / group rect border (mid-weight chrome). */
	chromeMid: string;
	/** Chrome borders (panels, dividers, subdued separators). */
	chromeLight: string;
	/** Sticky note body. */
	noteFill: string;
	/** Sticky note folded-corner triangle. */
	noteFold: string;
	/** Sticky note border. */
	noteBorder: string;
	/** Subgraph rectangle fill (flowchart cluster), and any tinted surface. */
	subgraphFill: string;
	/** Subgraph rectangle border. */
	subgraphBorder: string;
	/** Subgraph header text. */
	subgraphLabel: string;
	/** Sequence-diagram activation bar fill. */
	activationFill: string;
	/** Sequence-diagram activation bar border. */
	activationStroke: string;
	/** Behind a sequence-diagram `rect` region that names no colour. */
	regionFill: string;
	/** A ui diagram's own colour, unless its document sets `ink`: frame
	 * borders, buttons, headings. */
	uiInk: string;
	/** A ui diagram's accent, unless its document sets `accent`. */
	uiAccent: string;
	/** A ui diagram's secondary text. */
	uiInkSoft: string;
	/** A ui diagram's placeholders and quiet marks. */
	uiMuted: string;
	/** A ui diagram's rules and the borders of what is not ink. */
	uiLine: string;
	/** What a ui diagram dims a screen with behind an overlay. */
	uiScrim: string;
	/** The shadow a ui diagram's overlay casts. */
	uiShadow: string;
	/** What tells series, branches, actors and flows apart, in a fixed order:
	 * neighbours in it stay distinct to color-blind readers. Four of the
	 * default ones are too light to read as text on white, so a name is
	 * written beside its color, never in it. */
	series: readonly string[];
};

export const DEFAULT_THEME: Theme = {
	fontSans: "ui-sans-serif, system-ui, sans-serif",
	fontMono: "ui-monospace, SFMono-Regular, monospace",
	paper: "#ffffff",
	text: "#333",
	textOnDark: "#ffffff",
	label: "#444",
	subdued: "#777",
	textDim: "#888",
	edge: "#333",
	edgeThick: "#1f2937",
	edgeDashed: "#999",
	nodeFill: "#ffffff",
	nodeStroke: "#1f2937",
	compoundHeaderFill: "#1f2937",
	chromeMid: "#666",
	chromeLight: "#ddd",
	noteFill: "#fef3a3",
	noteFold: "#e2cf6a",
	noteBorder: "#c9a93a",
	subgraphFill: "#f3f4f6",
	subgraphBorder: "#9ca3af",
	subgraphLabel: "#374151",
	activationFill: "#dde9f5",
	activationStroke: "#3a78b5",
	regionFill: "rgba(220, 235, 250, 0.5)",
	uiInk: "#1f2937",
	uiAccent: "#3299f6",
	uiInkSoft: "#4b5563",
	uiMuted: "#9ca3af",
	uiLine: "#d1d5db",
	uiScrim: "rgba(17, 24, 39, 0.45)",
	uiShadow: "#111827",
	series: [
		"#257de0",
		"#f47230",
		"#00b894",
		"#f2a600",
		"#ee7fac",
		"#008a17",
		"#6a4ce2",
		"#ec4647",
	],
};

// The theme in force, one token to a name. They are `let` so that every
// module that imports one reads the theme of the drawing under way.

export let FONT_SANS = DEFAULT_THEME.fontSans;
export let FONT_MONO = DEFAULT_THEME.fontMono;
export let COLOR_PAPER = DEFAULT_THEME.paper;
export let COLOR_TEXT = DEFAULT_THEME.text;
export let COLOR_TEXT_ON_DARK = DEFAULT_THEME.textOnDark;
export let COLOR_LABEL = DEFAULT_THEME.label;
export let COLOR_SUBDUED = DEFAULT_THEME.subdued;
export let COLOR_TEXT_DIM = DEFAULT_THEME.textDim;
export let COLOR_EDGE = DEFAULT_THEME.edge;
export let COLOR_EDGE_THICK = DEFAULT_THEME.edgeThick;
export let COLOR_EDGE_DASHED = DEFAULT_THEME.edgeDashed;
export let COLOR_NODE_FILL = DEFAULT_THEME.nodeFill;
export let COLOR_NODE_STROKE = DEFAULT_THEME.nodeStroke;
export let COLOR_COMPOUND_HEADER_FILL = DEFAULT_THEME.compoundHeaderFill;
export let COLOR_CHROME_MID = DEFAULT_THEME.chromeMid;
export let COLOR_CHROME_LIGHT = DEFAULT_THEME.chromeLight;
export let COLOR_NOTE_FILL = DEFAULT_THEME.noteFill;
export let COLOR_NOTE_FOLD = DEFAULT_THEME.noteFold;
export let COLOR_NOTE_BORDER = DEFAULT_THEME.noteBorder;
export let COLOR_SUBGRAPH_FILL = DEFAULT_THEME.subgraphFill;
export let COLOR_SUBGRAPH_BORDER = DEFAULT_THEME.subgraphBorder;
export let COLOR_SUBGRAPH_LABEL = DEFAULT_THEME.subgraphLabel;
export let COLOR_ACTIVATION_FILL = DEFAULT_THEME.activationFill;
export let COLOR_ACTIVATION_STROKE = DEFAULT_THEME.activationStroke;
export let COLOR_REGION_FILL = DEFAULT_THEME.regionFill;
export let COLOR_UI_INK = DEFAULT_THEME.uiInk;
export let COLOR_UI_ACCENT = DEFAULT_THEME.uiAccent;
export let COLOR_UI_INK_SOFT = DEFAULT_THEME.uiInkSoft;
export let COLOR_UI_MUTED = DEFAULT_THEME.uiMuted;
export let COLOR_UI_LINE = DEFAULT_THEME.uiLine;
export let COLOR_UI_SCRIM = DEFAULT_THEME.uiScrim;
export let COLOR_UI_SHADOW = DEFAULT_THEME.uiShadow;
export let COLOR_SERIES = DEFAULT_THEME.series;

let current = DEFAULT_THEME;

function apply(theme: Theme): void {
	current = theme;
	FONT_SANS = theme.fontSans;
	FONT_MONO = theme.fontMono;
	COLOR_PAPER = theme.paper;
	COLOR_TEXT = theme.text;
	COLOR_TEXT_ON_DARK = theme.textOnDark;
	COLOR_LABEL = theme.label;
	COLOR_SUBDUED = theme.subdued;
	COLOR_TEXT_DIM = theme.textDim;
	COLOR_EDGE = theme.edge;
	COLOR_EDGE_THICK = theme.edgeThick;
	COLOR_EDGE_DASHED = theme.edgeDashed;
	COLOR_NODE_FILL = theme.nodeFill;
	COLOR_NODE_STROKE = theme.nodeStroke;
	COLOR_COMPOUND_HEADER_FILL = theme.compoundHeaderFill;
	COLOR_CHROME_MID = theme.chromeMid;
	COLOR_CHROME_LIGHT = theme.chromeLight;
	COLOR_NOTE_FILL = theme.noteFill;
	COLOR_NOTE_FOLD = theme.noteFold;
	COLOR_NOTE_BORDER = theme.noteBorder;
	COLOR_SUBGRAPH_FILL = theme.subgraphFill;
	COLOR_SUBGRAPH_BORDER = theme.subgraphBorder;
	COLOR_SUBGRAPH_LABEL = theme.subgraphLabel;
	COLOR_ACTIVATION_FILL = theme.activationFill;
	COLOR_ACTIVATION_STROKE = theme.activationStroke;
	COLOR_REGION_FILL = theme.regionFill;
	COLOR_UI_INK = theme.uiInk;
	COLOR_UI_ACCENT = theme.uiAccent;
	COLOR_UI_INK_SOFT = theme.uiInkSoft;
	COLOR_UI_MUTED = theme.uiMuted;
	COLOR_UI_LINE = theme.uiLine;
	COLOR_UI_SCRIM = theme.uiScrim;
	COLOR_UI_SHADOW = theme.uiShadow;
	COLOR_SERIES = theme.series;
}

/** Draw with `theme` laid over the theme in force, and put that one back
 * after. Drawing is synchronous, so no other drawing sees the change. */
export function withTheme<Drawn>(
	theme: Partial<Theme> | undefined,
	draw: () => Drawn,
): Drawn {
	if (!theme) return draw();
	const before = current;
	apply({ ...before, ...theme });
	try {
		return draw();
	} finally {
		apply(before);
	}
}

/** The color of the series at `index`, counting from 0. Past the last
 * color the order starts again, as Mermaid's does. */
export function seriesColor(index: number): string {
	return COLOR_SERIES[index % COLOR_SERIES.length] as string;
}

// ─── Type sizes ──────────────────────────────────────────────────────────────

export const FONT_SIZE_BODY = 12;
export const FONT_SIZE_LABEL = 11;
export const FONT_SIZE_TITLE = 14;

// ─── Stroke widths ───────────────────────────────────────────────────────────

export const STROKE_DEFAULT = 1;
export const STROKE_BOLD = 1.2;
export const STROKE_EMPHASIZED = 1.5;
export const STROKE_THICK = 2;

// ─── Radii ───────────────────────────────────────────────────────────────────

export const RADIUS_NODE = 4;
export const RADIUS_COMPOUND = 6;

// ─── Outer layout primitives ─────────────────────────────────────────────────

/** Vertical room reserved for the optional diagram title above the canvas. */
export const TITLE_HEIGHT = 30;
/** Outer canvas padding around the diagram body. */
export const PADDING_OUTER = 40;
