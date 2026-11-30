import {
	COLOR_NODE_FILL,
	COLOR_NODE_STROKE,
	COLOR_TEXT,
	STROKE_BOLD,
} from "../../style.ts";
import { svgEsc } from "../../svg.ts";
import { declarations } from "../flowchart/flowchartStyle.ts";
import type { ClassDiagramAST, ClassNode } from "./classTypes.ts";

/**
 * Mermaid styling for class diagrams: `style`, `classDef` with `:::` and
 * `cssClass`, and the `default` class. They resolve to how one class box is
 * painted, later declarations winning.
 */

/** Declarations that go onto the box outline as they are. */
const BOX_PASSTHROUGH = [
	"stroke-dasharray",
	"stroke-dashoffset",
	"stroke-linejoin",
	"stroke-opacity",
	"fill-opacity",
	"opacity",
];

export interface ClassLook {
	/** The body of the box. */
	fill: string;
	/** The outline, and the strip the name sits on. */
	stroke: string;
	strokeWidth: number;
	/** Further attributes for the outline, each with a leading space. */
	extra: string;
	/** The colour of the name: white, or dark on a strip too light for it.
	 * The name sits on the strip, so a `color` is not for it. */
	titleFill: string;
	/** The colour of the members, which sit on the fill: a style's `color`. */
	textFill: string;
	/** A `font-family` attribute for every text in the box, with a leading
	 * space, when a style sets one. */
	font: string;
	/** A `font-weight` attribute for the members, likewise. */
	weight: string;
	/** `font-style` and `text-decoration` for every member, when a style
	 * sets them; a member's own classifier wins. */
	fontStyle?: string;
	textDecoration?: string;
	/** True when a style gives the box a fill of its own. */
	filled: boolean;
}

/** How a class is painted: the `default` class, then its own classes in
 * order, then its `style` statements. */
export function classLook(ast: ClassDiagramAST, node: ClassNode): ClassLook {
	const styles = [...(ast.classDefs.default ?? [])];
	for (const name of node.cssClasses) {
		styles.push(...(ast.classDefs[name] ?? []));
	}
	styles.push(...node.styles);
	const map = declarations(styles);

	const passthrough = (names: string[]) => {
		let attrs = "";
		for (const name of names) {
			const value = map.get(name);
			if (value !== undefined) attrs += ` ${name}="${svgEsc(value)}"`;
		}
		return attrs;
	};
	const fill = map.get("fill") ?? map.get("background");
	const color = map.get("color");
	const width = Number.parseFloat(map.get("stroke-width") ?? "");
	const look: ClassLook = {
		fill: svgEsc(fill ?? COLOR_NODE_FILL),
		stroke: svgEsc(map.get("stroke") ?? COLOR_NODE_STROKE),
		strokeWidth: Number.isFinite(width) && width >= 0 ? width : STROKE_BOLD,
		extra: passthrough(BOX_PASSTHROUGH),
		titleFill: isLight(map.get("stroke")) ? COLOR_TEXT : "white",
		textFill: svgEsc(color ?? COLOR_NODE_STROKE),
		font: passthrough(["font-family"]),
		weight: passthrough(["font-weight"]),
		filled: fill !== undefined && fill !== "none",
	};
	const fontStyle = map.get("font-style");
	if (fontStyle) look.fontStyle = svgEsc(fontStyle);
	const decoration = map.get("text-decoration");
	if (decoration) look.textDecoration = svgEsc(decoration);
	return look;
}

/** True for a hex colour light enough that white text on it is hard to
 * read. Any other way of writing a colour is taken as dark. */
function isLight(color: string | undefined): boolean {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color?.trim() ?? "")?.[1];
	if (!hex) return false;
	const digits =
		hex.length === 3
			? hex.split("").map((digit) => digit + digit)
			: hex.match(/../g);
	const [r = 0, g = 0, b = 0] = (digits ?? []).map((pair) =>
		Number.parseInt(pair, 16),
	);
	return (r * 299 + g * 587 + b * 114) / 1000 > 170;
}

/** A link address, unless it would run script. */
export function safeUrl(url: string): string {
	return /^\s*(javascript|vbscript|data:text\/html)/i.test(url) ? "#" : url;
}
