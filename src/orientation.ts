import { FONT_SIZE_LABEL } from "./style.ts";
import { estimateTextWidth } from "./svg.ts";

/**
 * Flow direction for layered layouts.
 *
 * The layout pipeline and the edge router work in "flow space": ranks run
 * down the y axis and nodes of a rank sit side by side along x. A diagram
 * that flows another way is laid out in flow space all the same, then turned
 * onto the screen. A `Frame` is that turn, both ways.
 */

export type FlowAxis = "TB" | "BT" | "LR" | "RL";

export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface Frame {
	dir: FlowAxis;
	/** Size of the area along the flow (flow-space height). */
	along: number;
	/** Size of the area across the flow (flow-space width). */
	across: number;
	/** A screen box as it lies in flow space. */
	toFlow(box: Box): Box;
	/** A flow-space box as it lies on the screen. */
	boxToScreen(box: Box): Box;
	/** A flow-space point on the screen. */
	toScreen(x: number, y: number): [number, number];
}

export function isHorizontal(dir: FlowAxis): boolean {
	return dir === "LR" || dir === "RL";
}

/** The frame for an area `width` by `height` on the screen that flows
 * `dir`. */
export function frameOf(dir: FlowAxis, width: number, height: number): Frame {
	switch (dir) {
		case "TB":
			return {
				dir,
				along: height,
				across: width,
				toFlow: (b) => b,
				boxToScreen: (b) => b,
				toScreen: (x, y) => [x, y],
			};
		case "BT":
			return {
				dir,
				along: height,
				across: width,
				toFlow: (b) => ({ ...b, y: height - (b.y + b.height) }),
				boxToScreen: (b) => ({ ...b, y: height - (b.y + b.height) }),
				toScreen: (x, y) => [x, height - y],
			};
		case "LR":
			return {
				dir,
				along: width,
				across: height,
				toFlow: (b) => ({ x: b.y, y: b.x, width: b.height, height: b.width }),
				boxToScreen: (b) => ({
					x: b.y,
					y: b.x,
					width: b.height,
					height: b.width,
				}),
				toScreen: (x, y) => [y, x],
			};
		case "RL":
			return {
				dir,
				along: width,
				across: height,
				toFlow: (b) => ({
					x: b.y,
					y: width - (b.x + b.width),
					width: b.height,
					height: b.width,
				}),
				boxToScreen: (b) => ({
					x: width - (b.y + b.height),
					y: b.x,
					width: b.height,
					height: b.width,
				}),
				toScreen: (x, y) => [width - y, x],
			};
	}
}

function fmt(v: number): string {
	return String(Math.round(v * 10) / 10);
}

/** Path data with every point passed through `map`. Handles the absolute
 * M, L, Q and C commands the router and renderers write. */
export function mapPath(
	d: string,
	map: (x: number, y: number) => [number, number],
): string {
	const tokens = d.trim().split(/[\s,]+/);
	const out: string[] = [];
	let i = 0;
	while (i < tokens.length) {
		const t = tokens[i] as string;
		if (/^[MLQCZz]$/.test(t)) {
			out.push(t);
			i += 1;
			continue;
		}
		const [x, y] = map(Number(t), Number(tokens[i + 1]));
		out.push(fmt(x), fmt(y));
		i += 2;
	}
	return out.join(" ");
}

/** The corners of a path written with M, L, Q and C: where it starts, each
 * point it turns at, and where it ends. */
export function pathVertices(d: string): Array<{ x: number; y: number }> {
	const tokens = d.trim().split(/[\s,]+/);
	const points: Array<{ x: number; y: number }> = [];
	let i = 0;
	let command = "M";
	const pair = () => {
		const point = { x: Number(tokens[i]), y: Number(tokens[i + 1]) };
		i += 2;
		return point;
	};
	while (i < tokens.length) {
		const t = tokens[i] as string;
		if (/^[MLQCZz]$/.test(t)) {
			command = t;
			i += 1;
			continue;
		}
		if (command === "Q") {
			// The control point of a rounded corner is the corner itself.
			points.push(pair());
			pair();
		} else if (command === "C") {
			pair();
			pair();
			points.push(pair());
		} else {
			points.push(pair());
		}
	}
	return points;
}

/** Where the text of an edge goes once its path is on the screen, for a
 * diagram that does not flow down the page: above the longest level stretch
 * of the path if it fits there, otherwise beside its longest upright
 * stretch, otherwise above its middle. */
export function labelAlong(
	d: string,
	text: string,
): { x: number; y: number; text: string; anchor: "start" | "middle" } {
	const points = pathVertices(d);
	const width = estimateTextWidth(text, FONT_SIZE_LABEL);
	let level: { x: number; y: number; length: number } | undefined;
	let upright: { x: number; y: number; length: number } | undefined;
	for (let i = 1; i < points.length; i++) {
		const a = points[i - 1] as { x: number; y: number };
		const b = points[i] as { x: number; y: number };
		const dx = Math.abs(b.x - a.x);
		const dy = Math.abs(b.y - a.y);
		if (dy < 0.5 && dx > (level?.length ?? 0)) {
			level = { x: (a.x + b.x) / 2, y: a.y, length: dx };
		}
		if (dx < 0.5 && dy > (upright?.length ?? 0)) {
			upright = { x: a.x, y: (a.y + b.y) / 2, length: dy };
		}
	}
	if (level && (level.length >= width + 8 || !upright)) {
		return { x: level.x, y: level.y - 5, text, anchor: "middle" };
	}
	if (upright) {
		return { x: upright.x + 6, y: upright.y + 4, text, anchor: "start" };
	}
	const first = points[0] ?? { x: 0, y: 0 };
	const last = points[points.length - 1] ?? first;
	return {
		x: (first.x + last.x) / 2,
		y: (first.y + last.y) / 2 - 5,
		text,
		anchor: "middle",
	};
}
