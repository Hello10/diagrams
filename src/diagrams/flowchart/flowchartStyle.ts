import {
	COLOR_EDGE,
	COLOR_EDGE_THICK,
	COLOR_NODE_FILL,
	COLOR_NODE_STROKE,
} from "../../style.ts";
import { svgEsc } from "../../svg.ts";
import type {
	FlowchartAST,
	FlowEdge,
	FlowNode,
	FlowSubgraph,
} from "./flowchartTypes.ts";

/**
 * Mermaid styling for flowcharts: `style`, `classDef` with `class` and
 * `:::`, the `default` class, and `linkStyle`. Each resolves to the
 * declarations that apply to one node or edge, later ones winning.
 */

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

export interface EdgeLook {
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

function classStyles(
	ast: FlowchartAST,
	classes: string[] | undefined,
): string[] {
	const out: string[] = [];
	for (const name of classes ?? []) out.push(...(ast.classDefs?.[name] ?? []));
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

/** How a node or subgraph is painted: the `default` class, then its own
 * classes in order, then its `style` statements. */
export function shapeLook(
	ast: FlowchartAST,
	target: FlowNode | FlowSubgraph,
	base: { fill: string; stroke: string; strokeWidth: number } = {
		fill: COLOR_NODE_FILL,
		stroke: COLOR_NODE_STROKE,
		strokeWidth: NODE_STROKE_WIDTH,
	},
): ShapeLook {
	const map = declarations([
		...(ast.classDefs?.default ?? []),
		...classStyles(ast, target.classes),
		...(target.styles ?? []),
	]);
	const color = map.get("color");
	return {
		fill: svgEsc(map.get("fill") ?? map.get("background") ?? base.fill),
		stroke: svgEsc(map.get("stroke") ?? base.stroke),
		strokeWidth: width(map.get("stroke-width"), base.strokeWidth),
		extra: passthrough(map, SHAPE_PASSTHROUGH),
		text: `${color ? ` fill="${svgEsc(color)}"` : ""}${passthrough(map, TEXT_PASSTHROUGH)}`,
	};
}

/** True when anything styles this node or subgraph. */
export function isStyled(
	ast: FlowchartAST,
	target: FlowNode | FlowSubgraph,
): boolean {
	return Boolean(
		ast.classDefs?.default?.length ||
		classStyles(ast, target.classes).length ||
		target.styles?.length,
	);
}

/** How an edge is painted: `linkStyle default`, then its classes, then its
 * own `linkStyle` and `style` statements. */
export function edgeLook(ast: FlowchartAST, edge: FlowEdge): EdgeLook {
	const map = declarations([
		...(ast.defaultLinkStyle ?? []),
		...classStyles(ast, edge.classes),
		...(edge.styles ?? []),
	]);
	const thick = edge.kind === "thick";
	return {
		stroke: svgEsc(
			map.get("stroke") ?? (thick ? COLOR_EDGE_THICK : COLOR_EDGE),
		),
		strokeWidth: width(map.get("stroke-width"), thick ? 2 : 1),
		extra: passthrough(map, SHAPE_PASSTHROUGH),
		labelFill: map.get("color")
			? svgEsc(map.get("color") as string)
			: undefined,
		dashed: map.has("stroke-dasharray"),
	};
}
