/**
 * Shared design tokens for all diagram renderers.
 *
 * Renderers import semantic tokens (COLOR_LINE, FONT_SIZE_BODY, etc.) rather
 * than hard-coding values.
 *
 * The faces and colours are the theme variables. One has Mermaid's name
 * wherever Mermaid's `themeVariables` name the same thing, and a name of
 * ours only where Mermaid has none. `DEFAULT_THEME_VARIABLES` is what they
 * are unless a drawing is given others: `withThemeVariables` sets them for
 * as long as one drawing takes. A renderer reads a token when it draws,
 * never when its module loads, so it draws in the variables it is given.
 */

// ─── Theme variables ─────────────────────────────────────────────────────────

export type ThemeVariables = {
	/** The face text is set in. */
	fontFamily: string;
	/** The face code and identifiers are set in. */
	fontMono: string;
	/** The page a drawing sits on: what lifts a label or a mark off the
	 * lines behind it. A drawing paints no background of its own. */
	background: string;
	/** Text, and what a drawing gives anything that names no colour. */
	textColor: string;
	/** The fill of what stands out: a participant, a state, the header
	 * strip of a class or a group, a badge. */
	primaryColor: string;
	/** Text on `primaryColor`. */
	primaryTextColor: string;
	/** Edge labels and tertiary text. */
	label: string;
	/** Subdued markers (group headers, note authors, etc.). */
	subdued: string;
	/** Subdued auxiliary text (note placement hints). */
	textDim: string;
	/** Edges and their arrowheads. */
	lineColor: string;
	/** Thick / emphasized edges. */
	edgeThick: string;
	/** Dashed auxiliary lines (lifelines, group separators). */
	edgeDashed: string;
	/** The fill of a node, and the paper a ui frame is drawn on. */
	mainBkg: string;
	/** The border of a node. */
	nodeBorder: string;
	/** Cluster / group rect border (mid-weight chrome). */
	chromeMid: string;
	/** Chrome borders (panels, dividers, subdued separators). */
	chromeLight: string;
	/** Sticky note body. */
	noteBkgColor: string;
	/** Sticky note folded-corner triangle. */
	noteFold: string;
	/** Sticky note border. */
	noteBorderColor: string;
	/** Text on a sticky note. */
	noteTextColor: string;
	/** The fill of a subgraph, and of any tinted surface. */
	clusterBkg: string;
	/** The border of a subgraph. */
	clusterBorder: string;
	/** The label of a subgraph. */
	titleColor: string;
	/** Sequence-diagram activation bar fill. */
	activationBkgColor: string;
	/** Sequence-diagram activation bar border. */
	activationBorderColor: string;
	/** Behind a sequence-diagram `rect` region that names no colour. */
	rectBkgColor: string;
	/** A ui diagram's own colour: frame borders, buttons, headings. */
	uiInk: string;
	/** A ui diagram's callout badges. */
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

export const DEFAULT_THEME_VARIABLES: ThemeVariables = {
	fontFamily: "ui-sans-serif, system-ui, sans-serif",
	fontMono: "ui-monospace, SFMono-Regular, monospace",
	background: "#ffffff",
	textColor: "#333",
	primaryColor: "#1f2937",
	primaryTextColor: "#ffffff",
	label: "#444",
	subdued: "#777",
	textDim: "#888",
	lineColor: "#333",
	edgeThick: "#1f2937",
	edgeDashed: "#999",
	mainBkg: "#ffffff",
	nodeBorder: "#1f2937",
	chromeMid: "#666",
	chromeLight: "#ddd",
	noteBkgColor: "#fef3a3",
	noteFold: "#e2cf6a",
	noteBorderColor: "#c9a93a",
	noteTextColor: "#333",
	clusterBkg: "#f3f4f6",
	clusterBorder: "#9ca3af",
	titleColor: "#374151",
	activationBkgColor: "#dde9f5",
	activationBorderColor: "#3a78b5",
	rectBkgColor: "rgba(220, 235, 250, 0.5)",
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

// The variables in force, one token to a name. They are `let` so that
// every module that imports one reads those of the drawing under way.

export let FONT_FAMILY = DEFAULT_THEME_VARIABLES.fontFamily;
export let FONT_MONO = DEFAULT_THEME_VARIABLES.fontMono;
export let COLOR_BACKGROUND = DEFAULT_THEME_VARIABLES.background;
export let COLOR_TEXT = DEFAULT_THEME_VARIABLES.textColor;
export let COLOR_PRIMARY = DEFAULT_THEME_VARIABLES.primaryColor;
export let COLOR_PRIMARY_TEXT = DEFAULT_THEME_VARIABLES.primaryTextColor;
export let COLOR_LABEL = DEFAULT_THEME_VARIABLES.label;
export let COLOR_SUBDUED = DEFAULT_THEME_VARIABLES.subdued;
export let COLOR_TEXT_DIM = DEFAULT_THEME_VARIABLES.textDim;
export let COLOR_LINE = DEFAULT_THEME_VARIABLES.lineColor;
export let COLOR_EDGE_THICK = DEFAULT_THEME_VARIABLES.edgeThick;
export let COLOR_EDGE_DASHED = DEFAULT_THEME_VARIABLES.edgeDashed;
export let COLOR_MAIN_BKG = DEFAULT_THEME_VARIABLES.mainBkg;
export let COLOR_NODE_BORDER = DEFAULT_THEME_VARIABLES.nodeBorder;
export let COLOR_CHROME_MID = DEFAULT_THEME_VARIABLES.chromeMid;
export let COLOR_CHROME_LIGHT = DEFAULT_THEME_VARIABLES.chromeLight;
export let COLOR_NOTE_BKG = DEFAULT_THEME_VARIABLES.noteBkgColor;
export let COLOR_NOTE_FOLD = DEFAULT_THEME_VARIABLES.noteFold;
export let COLOR_NOTE_BORDER = DEFAULT_THEME_VARIABLES.noteBorderColor;
export let COLOR_NOTE_TEXT = DEFAULT_THEME_VARIABLES.noteTextColor;
export let COLOR_CLUSTER_BKG = DEFAULT_THEME_VARIABLES.clusterBkg;
export let COLOR_CLUSTER_BORDER = DEFAULT_THEME_VARIABLES.clusterBorder;
export let COLOR_TITLE = DEFAULT_THEME_VARIABLES.titleColor;
export let COLOR_ACTIVATION_BKG = DEFAULT_THEME_VARIABLES.activationBkgColor;
export let COLOR_ACTIVATION_BORDER =
	DEFAULT_THEME_VARIABLES.activationBorderColor;
export let COLOR_RECT_BKG = DEFAULT_THEME_VARIABLES.rectBkgColor;
export let COLOR_UI_INK = DEFAULT_THEME_VARIABLES.uiInk;
export let COLOR_UI_ACCENT = DEFAULT_THEME_VARIABLES.uiAccent;
export let COLOR_UI_INK_SOFT = DEFAULT_THEME_VARIABLES.uiInkSoft;
export let COLOR_UI_MUTED = DEFAULT_THEME_VARIABLES.uiMuted;
export let COLOR_UI_LINE = DEFAULT_THEME_VARIABLES.uiLine;
export let COLOR_UI_SCRIM = DEFAULT_THEME_VARIABLES.uiScrim;
export let COLOR_UI_SHADOW = DEFAULT_THEME_VARIABLES.uiShadow;
export let COLOR_SERIES = DEFAULT_THEME_VARIABLES.series;

let current = DEFAULT_THEME_VARIABLES;

function apply(variables: ThemeVariables): void {
	current = variables;
	FONT_FAMILY = variables.fontFamily;
	FONT_MONO = variables.fontMono;
	COLOR_BACKGROUND = variables.background;
	COLOR_TEXT = variables.textColor;
	COLOR_PRIMARY = variables.primaryColor;
	COLOR_PRIMARY_TEXT = variables.primaryTextColor;
	COLOR_LABEL = variables.label;
	COLOR_SUBDUED = variables.subdued;
	COLOR_TEXT_DIM = variables.textDim;
	COLOR_LINE = variables.lineColor;
	COLOR_EDGE_THICK = variables.edgeThick;
	COLOR_EDGE_DASHED = variables.edgeDashed;
	COLOR_MAIN_BKG = variables.mainBkg;
	COLOR_NODE_BORDER = variables.nodeBorder;
	COLOR_CHROME_MID = variables.chromeMid;
	COLOR_CHROME_LIGHT = variables.chromeLight;
	COLOR_NOTE_BKG = variables.noteBkgColor;
	COLOR_NOTE_FOLD = variables.noteFold;
	COLOR_NOTE_BORDER = variables.noteBorderColor;
	COLOR_NOTE_TEXT = variables.noteTextColor;
	COLOR_CLUSTER_BKG = variables.clusterBkg;
	COLOR_CLUSTER_BORDER = variables.clusterBorder;
	COLOR_TITLE = variables.titleColor;
	COLOR_ACTIVATION_BKG = variables.activationBkgColor;
	COLOR_ACTIVATION_BORDER = variables.activationBorderColor;
	COLOR_RECT_BKG = variables.rectBkgColor;
	COLOR_UI_INK = variables.uiInk;
	COLOR_UI_ACCENT = variables.uiAccent;
	COLOR_UI_INK_SOFT = variables.uiInkSoft;
	COLOR_UI_MUTED = variables.uiMuted;
	COLOR_UI_LINE = variables.uiLine;
	COLOR_UI_SCRIM = variables.uiScrim;
	COLOR_UI_SHADOW = variables.uiShadow;
	COLOR_SERIES = variables.series;
}

/** Draw with each of `layers` laid over those in force, a later one over
 * an earlier, and put those in force back after. A layer names only what
 * it changes. Drawing is synchronous, so no other drawing sees the change. */
export function withThemeVariables<Drawn>(
	layers: ReadonlyArray<Partial<ThemeVariables> | undefined>,
	draw: () => Drawn,
): Drawn {
	const before = current;
	const variables: Record<string, unknown> = { ...before };
	for (const layer of layers) {
		for (const [key, value] of Object.entries(layer ?? {})) {
			if (value !== undefined && Object.hasOwn(before, key)) {
				variables[key] = value;
			}
		}
	}
	apply(variables as ThemeVariables);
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
