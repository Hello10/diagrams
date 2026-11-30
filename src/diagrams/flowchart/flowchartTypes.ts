import type { DiagramAST } from "../../types.ts";
import type { MermaidShape } from "./flowchartShapes.ts";

export type FlowchartAST = DiagramAST & {
	type: "flowchart";
	direction: FlowDirection;
	nodes: FlowNode[];
	edges: FlowEdge[];
	subgraphs: FlowSubgraph[];
	/** `classDef` definitions: class name to its style declarations, each
	 * `property:value`. The class named `default` applies to every node
	 * that has no class of its own. */
	classDefs?: Record<string, string[]>;
	/** `linkStyle default …`: declarations for every edge. */
	defaultLinkStyle?: string[];
	/** `linkStyle default interpolate …`: the curve for every edge. */
	defaultInterpolate?: string;
};

/** Layout direction. Mermaid `TD` is an alias for `TB` — we normalize to `TB`. */
export type FlowDirection = "TB" | "BT" | "LR" | "RL";

/** How a label was written. Markdown labels (`` "`…`" ``) carry `**bold**`,
 * `*italic*`, and line breaks. */
export type FlowLabelType = "markdown";

export type FlowNode = {
	id: string;
	/** Display text. A line break is `\n`. */
	label?: string;
	labelType?: FlowLabelType;
	shape: FlowShape;
	/** Classes from `:::name` and `class` statements, in order. */
	classes?: string[];
	/** Declarations from `style` statements, each `property:value`. */
	styles?: string[];
	/** `@{ icon: … }`: an icon node. */
	icon?: FlowIcon;
	/** `@{ img: … }`: an image node. */
	image?: FlowImage;
	/** `click` statement. */
	click?: FlowClick;
};

export type FlowIcon = {
	name: string;
	form?: "square" | "circle" | "rounded";
	/** Label above (`t`) or below (`b`, the default). */
	pos?: "t" | "b";
	h?: number;
};

export type FlowImage = {
	src: string;
	pos?: "t" | "b";
	w?: number;
	h?: number;
	constraint?: "on" | "off";
};

export type FlowClick = {
	href?: string;
	target?: "_self" | "_blank" | "_parent" | "_top";
	tooltip?: string;
	callback?: string;
	callbackArgs?: string;
};

/** The bracket shapes, plus every shape `@{ shape: … }` names that has no
 * bracket form (by Mermaid's short name). */
export type FlowShape = FlowBracketShape | Exclude<MermaidShape, LegacyAlias>;

export type FlowBracketShape =
	| "rect" // [...]
	| "round" // (...)
	| "stadium" // ([...])
	| "subroutine" // [[...]]
	| "cylinder" // [(...)]
	| "circle" // ((...))
	| "double-circle" // (((...)))
	| "diamond" // {...}
	| "hexagon" // {{...}}
	| "parallelogram" // [/.../]
	| "parallelogram-alt" // [\...\]
	| "trapezoid" // [/...\]
	| "trapezoid-alt" // [\.../]
	| "asymmetric" // >...]
	| "ellipse"; // (-...-)

/** Mermaid short names that are one of the bracket shapes. */
type LegacyAlias =
	| "rect"
	| "rounded"
	| "stadium"
	| "fr-rect"
	| "cyl"
	| "circle"
	| "dbl-circ"
	| "diam"
	| "hex"
	| "lean-r"
	| "lean-l"
	| "trap-b"
	| "trap-t"
	| "odd";

export type FlowMarker = "none" | "arrow" | "circle" | "cross";

export type FlowEdge = {
	from: string;
	to: string;
	/** Display text. A line break is `\n`. */
	label?: string;
	labelType?: FlowLabelType;
	kind: FlowEdgeKind;
	/** Marker at the target end. Absent means the kind's own: an arrowhead,
	 * or none for `line` and `invisible`. */
	endMarker?: FlowMarker;
	/** Marker at the source end. Absent means none. */
	startMarker?: FlowMarker;
	/** Ranks the edge asks to span, when more than one (`--->` is 2). */
	length?: number;
	/** Set on the edges one source sends to several targets in one
	 * statement (`A --> B & C`), the same number on each: they are drawn as
	 * one arrow that branches, with one label. */
	fork?: number;
	/** `id@-->`: the edge's id, for `id@{ … }`, `class`, and `style`. */
	id?: string;
	/** `@{ animate: true }` or `@{ animation: fast | slow }`. */
	animation?: "fast" | "slow";
	/** `@{ curve: … }`, or `linkStyle … interpolate …`. */
	curve?: string;
	/** `@{ step: n }`: its place in a step-by-step flow. */
	step?: number;
	classes?: string[];
	/** Declarations from `linkStyle` and `style`, each `property:value`. */
	styles?: string[];
};

export type FlowEdgeKind =
	| "arrow" // -->
	| "line" // ---
	| "thick" // ==>
	| "dotted" // -.->
	| "invisible"; // ~~~

export type FlowSubgraph = {
	id: string;
	/** Display text. A line break is `\n`. */
	label?: string;
	labelType?: FlowLabelType;
	direction?: FlowDirection;
	/** IDs of nodes and nested subgraphs contained in this subgraph. */
	children: string[];
	/** `id@{ view: collapsed }`: drawn as one node. */
	collapsed?: boolean;
	classes?: string[];
	styles?: string[];
};
