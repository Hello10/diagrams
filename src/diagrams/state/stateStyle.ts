import { COLOR_NODE_STROKE, COLOR_TEXT, STROKE_BOLD } from "../../style.ts";
import { svgEsc } from "../../svg.ts";
import { declarations } from "../flowchart/flowchartStyle.ts";
import type { StateDiagramAST, StateNode } from "./stateTypes.ts";

/**
 * Mermaid styling for state diagrams: `classDef` with `class` and `:::`,
 * the `default` class, and `style`. Each resolves to the declarations that
 * apply to one state, later ones winning.
 */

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
	"font-style",
	"font-family",
	"text-decoration",
];

export interface StateLook {
	/** The shape's fill, when a style sets one. */
	fill?: string;
	/** Attributes for the outline, stroke included, each with a leading
	 * space. */
	outline: string;
	/** The same without the stroke, for shapes that draw their own. */
	extra: string;
	/** The label's colour: the style's, or one that shows on its fill. */
	textFill?: string;
	/** The label's weight, when a style sets one. */
	fontWeight?: string;
	/** Further attributes for the label, each with a leading space. */
	text: string;
	/** The outline's colour and width, for shapes that draw their own. */
	stroke?: string;
	strokeWidth?: number;
}

/** How a state is painted, or undefined when nothing styles it: the
 * `default` class, then its own classes in order, then its `style`. */
export function stateLook(
	ast: StateDiagramAST,
	state: StateNode,
): StateLook | undefined {
	const defs = ast.classDefs ?? {};
	const styles: string[] = [];
	for (const name of ["default", ...(state.classes ?? [])]) {
		if (Object.hasOwn(defs, name)) styles.push(...(defs[name] ?? []));
	}
	styles.push(...(state.styles ?? []));
	const map = declarations(styles);
	if (map.size === 0) return undefined;

	const fill =
		map.get("fill") ?? map.get("background") ?? map.get("background-color");
	const width = Number.parseFloat(map.get("stroke-width") ?? "");
	let strokeWidth = Number.isFinite(width) && width >= 0 ? width : undefined;
	// A state is a dark box with no outline. Given its own fill, or an
	// outline width, it gets the outline Mermaid's states have.
	let stroke = map.get("stroke");
	if (!stroke && (fill || strokeWidth !== undefined))
		stroke = COLOR_NODE_STROKE;
	if (stroke && strokeWidth === undefined) strokeWidth = STROKE_BOLD;
	const color = map.get("color") ?? (fill ? readableOn(fill) : undefined);

	const extra = passthrough(map, SHAPE_PASSTHROUGH);
	let outline = "";
	if (stroke) outline += ` stroke="${svgEsc(stroke)}"`;
	if (strokeWidth !== undefined) outline += ` stroke-width="${strokeWidth}"`;
	outline += extra;

	return {
		fill: fill ? svgEsc(fill) : undefined,
		outline,
		extra,
		textFill: color ? svgEsc(color) : undefined,
		fontWeight: map.has("font-weight")
			? svgEsc(map.get("font-weight") as string)
			: undefined,
		text: passthrough(map, TEXT_PASSTHROUGH),
		stroke: stroke ? svgEsc(stroke) : undefined,
		strokeWidth,
	};
}

function passthrough(map: Map<string, string>, names: string[]): string {
	let attrs = "";
	for (const name of names) {
		const value = map.get(name);
		if (value !== undefined) attrs += ` ${name}="${svgEsc(value)}"`;
	}
	return attrs;
}

const NAMED: Record<string, [number, number, number]> = {
	black: [0, 0, 0],
	navy: [0, 0, 128],
	blue: [0, 0, 255],
	darkblue: [0, 0, 139],
	green: [0, 128, 0],
	darkgreen: [0, 100, 0],
	teal: [0, 128, 128],
	maroon: [128, 0, 0],
	darkred: [139, 0, 0],
	purple: [128, 0, 128],
	indigo: [75, 0, 130],
	brown: [165, 42, 42],
	olive: [128, 128, 0],
	gray: [128, 128, 128],
	grey: [128, 128, 128],
	dimgray: [105, 105, 105],
	red: [255, 0, 0],
	crimson: [220, 20, 60],
};

/** White on a dark fill, the usual dark text on anything else: Mermaid's
 * states are light, so a `classDef` that sets only a fill expects dark
 * text. */
export function readableOn(fill: string): string {
	const rgb = parseColor(fill.trim().toLowerCase());
	if (!rgb) return COLOR_TEXT;
	const [r, g, b] = rgb;
	const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
	return luminance < 0.5 ? "white" : COLOR_TEXT;
}

function parseColor(value: string): [number, number, number] | undefined {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
	if (hex) {
		const full =
			hex.length === 3
				? hex
						.split("")
						.map((c) => c + c)
						.join("")
				: hex;
		return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [
			number,
			number,
			number,
		];
	}
	const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value);
	if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
	return Object.hasOwn(NAMED, value) ? NAMED[value] : undefined;
}
