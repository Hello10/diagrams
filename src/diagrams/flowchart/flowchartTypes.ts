import type { Click, ClassDefs, Styled } from "../../styling.ts";
import type { LabelType } from "../../text.ts";
import type { DiagramAST } from "../../types.ts";
import type { NodeShape } from "./flowchartShapes.ts";

export type FlowchartAST = DiagramAST & {
	type: "flowchart";
	direction: FlowDirection;
	nodes: FlowNode[];
	edges: FlowEdge[];
	subgraphs: FlowSubgraph[];
	/** `classDef` definitions. The class named `default` applies to every
	 * node. */
	classDefs: ClassDefs;
	/** `linkStyle default …`: declarations for every edge. */
	defaultLinkStyle?: string[];
	/** `linkStyle default interpolate …`: the curve for every edge. */
	defaultInterpolate?: string;
};

/** The way a flowchart, or a subgraph, flows. Mermaid's `TD` is `TB`. */
export type FlowDirection = "TB" | "BT" | "LR" | "RL";

/** Every shape a node can take, by Mermaid's short name; the ellipse, which
 * has only a bracket form, is `ellipse`. */
export type FlowShape = NodeShape;

/** Where its author put a node or a subgraph, in the cells of a grid:
 * the column and row of its top left corner, counted from 0, and how many
 * cells it covers. Each may be a fraction. */
export type FlowPlace = {
	col: number;
	row: number;
	width?: number;
	height?: number;
};

export type FlowNode = Styled & {
	id: string;
	/** `@{ at: column,row }`: where the node is put. With it nothing in the
	 * node's flowchart or subgraph is laid out: each thing there says where
	 * it is. */
	place?: FlowPlace;
	/** Display text; the id when absent. A line break is `\n`. */
	label?: string;
	labelType?: LabelType;
	shape: FlowShape;
	/** `@{ icon: … }`: an icon node. */
	icon?: FlowIcon;
	/** `@{ img: … }`: an image node. */
	image?: FlowImage;
	/** `click` statement. */
	click?: Click;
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

/** How an edge's line is drawn. An invisible edge shapes the layout and
 * draws nothing. */
export type FlowStroke = "normal" | "thick" | "dotted" | "invisible";

/** What sits at one end of an edge. */
export type FlowMarker = "none" | "arrow" | "circle" | "cross";

export type FlowEdge = Styled & {
	from: string;
	to: string;
	/** Display text. A line break is `\n`. */
	label?: string;
	labelType?: LabelType;
	stroke: FlowStroke;
	/** The marker at the source end. */
	start: FlowMarker;
	/** The marker at the target end. */
	end: FlowMarker;
	/** Ranks the edge asks to span: 1, or more for `--->` and longer. */
	length: number;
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
};

export type FlowSubgraph = Styled & {
	id: string;
	/** `id@{ at: column,row }`: where the subgraph is put, as for a node. */
	place?: FlowPlace;
	/** Display text; the id when absent. A line break is `\n`. */
	label?: string;
	labelType?: LabelType;
	direction?: FlowDirection;
	/** IDs of nodes and nested subgraphs contained in this subgraph. */
	children: string[];
	/** `id@{ view: collapsed }`: drawn as one node. */
	collapsed?: boolean;
};
