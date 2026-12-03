import {
	COLOR_EDGE,
	COLOR_NODE_FILL,
	COLOR_NODE_STROKE,
	COLOR_TEXT,
	COLOR_TEXT_ON_DARK,
} from "./style.ts";
import { svgEsc } from "./svg.ts";

/**
 * Mermaid styling, for every diagram: `style`, `classDef` with `class` and
 * `:::`, the `default` class, and `linkStyle`; and the link a `click`
 * statement gives a node. Each resolves to the declarations that apply to
 * one thing, later ones winning.
 */

/** Something `class` and `style` statements can name. */
export interface Styled {
	classes?: string[];
	styles?: string[];
}

/** `classDef` definitions: class name to its declarations. */
export type ClassDefs = Record<string, string[]>;

/** Give `target` a class, once. */
export function addClass(target: Styled, name: string): void {
	if (!target.classes) target.classes = [];
	if (!target.classes.includes(name)) target.classes.push(name);
}

/** Stroke width of a node outline with no style of its own. */
const NODE_STROKE_WIDTH = 1.2;

/** Declarations that go onto a shape as they are. */
const SHAPE_PASSTHROUGH = [
	"stroke-dasharray",
	"stroke-dashoffset",
	"stroke-linecap",
	"stroke-linejoin",
	"stroke-opacity",
	"fill-opacity",
	"opacity",
];

/** Declarations that go onto a label as they are. */
const TEXT_PASSTHROUGH = [
	"font-size",
	"font-weight",
	"font-style",
	"font-family",
	"text-decoration",
];

export interface ShapeLook {
	fill: string;
	stroke: string;
	strokeWidth: number;
	/** Further attributes for the outline, each with a leading space. */
	extra: string;
	/** Attributes for the label, each with a leading space. */
	text: string;
}

export interface LineLook {
	stroke: string;
	strokeWidth: number;
	/** Further attributes for the line, each with a leading space. */
	extra: string;
	/** The label's colour, when a style sets one. */
	labelFill?: string;
	/** True when a style sets its own dashes. */
	dashed: boolean;
}

/** `["fill:#f9f", "stroke: #333"]` as a map, later entries winning. */
export function declarations(styles: string[]): Map<string, string> {
	const map = new Map<string, string>();
	for (const style of styles) {
		const colon = style.indexOf(":");
		if (colon === -1) continue;
		const property = style.slice(0, colon).trim().toLowerCase();
		const value = style
			.slice(colon + 1)
			.trim()
			.replace(/\s*!important$/, "");
		if (property && value) map.set(property, value);
	}
	return map;
}

/** The declarations that apply to `target`: the `default` class when
 * `withDefault`, then its own classes in order, then its `style`
 * statements. */
export function stylesOf(
	classDefs: ClassDefs | undefined,
	target: Styled,
	withDefault = true,
): string[] {
	const out: string[] = withDefault ? [...(classDefs?.default ?? [])] : [];
	for (const name of target.classes ?? [])
		out.push(...(classDefs?.[name] ?? []));
	out.push(...(target.styles ?? []));
	return out;
}

function passthrough(map: Map<string, string>, names: string[]): string {
	let attrs = "";
	for (const name of names) {
		const value = map.get(name);
		if (value !== undefined) attrs += ` ${name}="${svgEsc(value)}"`;
	}
	return attrs;
}

function width(value: string | undefined, fallback: number): number {
	const n = Number.parseFloat(value ?? "");
	return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** How a filled shape is painted by `styles`, over `base`. */
export function shapeLook(
	styles: string[],
	base: { fill: string; stroke: string; strokeWidth: number } = {
		fill: COLOR_NODE_FILL,
		stroke: COLOR_NODE_STROKE,
		strokeWidth: NODE_STROKE_WIDTH,
	},
): ShapeLook {
	const map = declarations(styles);
	const color = map.get("color");
	return {
		fill: svgEsc(map.get("fill") ?? map.get("background") ?? base.fill),
		stroke: svgEsc(map.get("stroke") ?? base.stroke),
		strokeWidth: width(map.get("stroke-width"), base.strokeWidth),
		extra: passthrough(map, SHAPE_PASSTHROUGH),
		text: `${color ? ` fill="${svgEsc(color)}"` : ""}${passthrough(map, TEXT_PASSTHROUGH)}`,
	};
}

/** How a line is painted by `styles`, over `base`. */
export function lineLook(
	styles: string[],
	base: { stroke: string; strokeWidth: number } = {
		stroke: COLOR_EDGE,
		strokeWidth: 1,
	},
): LineLook {
	const map = declarations(styles);
	const color = map.get("color");
	return {
		stroke: svgEsc(map.get("stroke") ?? base.stroke),
		strokeWidth: width(map.get("stroke-width"), base.strokeWidth),
		extra: passthrough(map, SHAPE_PASSTHROUGH),
		labelFill: color ? svgEsc(color) : undefined,
		dashed: map.has("stroke-dasharray"),
	};
}

// ─── Links ───────────────────────────────────────────────────────────────────

/** What a `click` statement gives a node. */
export interface Click {
	href?: string;
	target?: "_self" | "_blank" | "_parent" | "_top";
	tooltip?: string;
	callback?: string;
	callbackArgs?: string;
}

/** A link or image address, unless it would run script. */
export function safeUrl(url: string): string {
	return /^\s*(javascript|vbscript|data:text\/html)/i.test(url) ? "#" : url;
}

/** Elements inside the link, tooltip, and callback a `click` gives them.
 * A callback cannot run in a static SVG, so it is carried as data. */
export function wrapClick(click: Click, parts: string[]): string {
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

/** Declarations as source: the inverse of `splitStyles`. A comma inside a
 * value is escaped. */
export function joinStyles(styles: string[]): string {
	return styles.map((style) => style.replace(/,/g, "\\,")).join(",");
}

/** `fill:#f9f,stroke-dasharray: 5 5` as its declarations. A comma inside
 * a value may be written `\\,`; written bare, as in `stroke-dasharray: 9,5`,
 * the part after it has no property of its own and stays with the value. */
export function splitStyles(text: string): string[] {
	const out: string[] = [];
	for (const raw of text
		.trim()
		.replace(/;$/, "")
		.split(/(?<!\\),/)) {
		const part = raw.replace(/\\,/g, ",").trim();
		if (!part) continue;
		if (!part.includes(":") && out.length > 0) {
			out[out.length - 1] = `${out[out.length - 1]},${part}`;
		} else {
			out.push(part);
		}
	}
	return out;
}

// ─── Colours ─────────────────────────────────────────────────────────────────

/** The CSS named colours, with `transparent` and `currentcolor`. */
const COLOR_NAMES = new Set(
	(
		"aliceblue antiquewhite aqua aquamarine azure beige bisque black " +
		"blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse " +
		"chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
		"darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta " +
		"darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
		"darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
		"deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite " +
		"forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green " +
		"greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender " +
		"lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
		"lightgoldenrodyellow lightgray lightgreen lightgrey lightpink " +
		"lightsalmon lightseagreen lightskyblue lightslategray lightslategrey " +
		"lightsteelblue lightyellow lime limegreen linen magenta maroon " +
		"mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
		"mediumslateblue mediumspringgreen mediumturquoise mediumvioletred " +
		"midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive " +
		"olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise " +
		"palevioletred papayawhip peachpuff peru pink plum powderblue purple " +
		"rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
		"seagreen seashell sienna silver skyblue slateblue slategray slategrey " +
		"snow springgreen steelblue tan teal thistle tomato turquoise violet " +
		"wheat white whitesmoke yellow yellowgreen transparent currentcolor"
	).split(" "),
);

/** Whether `value` is a CSS colour: a named colour, a hex colour, or an
 * `rgb()`, `rgba()`, `hsl()`, or `hsla()` call. Mermaid asks the browser
 * (`CSS.supports`) where a word may be a colour or the start of a label;
 * this answers the same question without one. */
export function isCssColor(value: string): boolean {
	const v = value.trim();
	return (
		/^(rgba?|hsla?)\(\s*[-\d.%,/\s a-z]*\)$/i.test(v) ||
		/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ||
		COLOR_NAMES.has(v.toLowerCase())
	);
}

/** Attribute lists (each ` name="value"`, as the looks above carry them)
 * as one list, a later value replacing an earlier one of the same name. */
export function mergeAttributes(...lists: string[]): string {
	const merged = new Map<string, string>();
	for (const list of lists) {
		for (const m of list.matchAll(/ ([\w:-]+)="([^"]*)"/g)) {
			merged.set(m[1] as string, m[2] as string);
		}
	}
	return [...merged].map(([name, value]) => ` ${name}="${value}"`).join("");
}

/** Colour names dark enough to need white text on them. */
const DARK_NAMES = new Set([
	"black",
	"navy",
	"blue",
	"darkblue",
	"green",
	"darkgreen",
	"teal",
	"maroon",
	"darkred",
	"purple",
	"indigo",
	"brown",
	"olive",
	"gray",
	"grey",
	"dimgray",
	"red",
	"crimson",
]);

/** A text colour that shows on `fill`: white on a dark fill, the usual
 * dark text on a light one or on a colour this cannot read. For a shape
 * that is dark unless styled, whose style sets a fill and no `color`. */
export function readableOn(fill: string): string {
	const value = fill.trim().toLowerCase();
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
	const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value);
	let channels: number[] | undefined;
	if (hex) {
		const step = hex.length / 3;
		channels = [0, 1, 2].map((i) => {
			const part = hex.slice(i * step, (i + 1) * step);
			return Number.parseInt(step === 1 ? part + part : part, 16);
		});
	} else if (rgb) {
		channels = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
	}
	if (!channels) return DARK_NAMES.has(value) ? COLOR_TEXT_ON_DARK : COLOR_TEXT;
	const [r = 0, g = 0, b = 0] = channels;
	return 0.299 * r + 0.587 * g + 0.114 * b < 128
		? COLOR_TEXT_ON_DARK
		: COLOR_TEXT;
}
