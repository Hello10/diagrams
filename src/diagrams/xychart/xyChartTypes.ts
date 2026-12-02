import type { DiagramAST } from "../../types.ts";

/** Which way the chart runs: `vertical` puts the x-axis along the bottom,
 * `horizontal` puts it down the left side. */
export type XyOrientation = "vertical" | "horizontal";

/** `min --> max`, as written. */
export type XyRange = { min: number; max: number };

/** The x-axis: categories, a numeric range, or neither. With neither, the
 * points are numbered from 1. */
export type XyXAxis = {
	title?: string;
	categories?: string[];
	range?: XyRange;
};

/** The y-axis. Without a range it covers the data. */
export type XyYAxis = { title?: string; range?: XyRange };

/** One value of a series, with the label written after it. */
export type XyPoint = { value: number; label?: string };

/** A `bar` or `line` statement. */
export type XySeries = {
	kind: "bar" | "line";
	title?: string;
	points: XyPoint[];
};

export type XyChartAST = DiagramAST & {
	type: "xychart";
	orientation: XyOrientation;
	xAxis: XyXAxis;
	yAxis: XyYAxis;
	series: XySeries[];
};
