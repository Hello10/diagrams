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
