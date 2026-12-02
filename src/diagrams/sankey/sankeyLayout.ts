import type { SankeyLink } from "./sankeyTypes.ts";

/**
 * Where a Sankey's nodes and bands go, down the page.
 *
 * Each node gets a column by how far it is from a node nothing flows into,
 * and a node nothing flows out of goes in the last column. One scale turns
 * every value into a height: a node is as tall as the larger of what flows
 * into it and what flows out, and a band is as thick as its link's value.
 * Within a column the nodes are then moved toward the nodes they exchange
 * with, a little at a time and never onto each other, and two neighbours
 * change places wherever that leaves fewer bands crossing.
 *
 * The layout knows nothing of labels or of the distance between columns:
 * across the page is the renderer's.
 */

/** Clear space between two nodes in a column: a line of label text fits
 * in it, so the labels of two thin neighbours stay apart. */
export const NODE_GAP = 18;
/** The height of the smallest diagram. */
const MIN_HEIGHT = 240;
/** Height a diagram gets for each node of its fullest column. */
const HEIGHT_PER_NODE = 42;
/** Rounds of moving nodes toward the nodes they exchange with. */
const ROUNDS = 16;
/** Passes of trying each two neighbours of a column the other way round. */
const SWEEPS = 8;
/** Less than this is no difference. */
const EPSILON = 1e-9;

export interface SankeyNodeBox {
	name: string;
	/** Its place among the nodes in the order they first appear. */
	index: number;
	column: number;
	/** The larger of what flows in and what flows out. */
	total: number;
	y: number;
	height: number;
	/** The bands that arrive and that leave, each from the top down. */
	incoming: SankeyBand[];
	outgoing: SankeyBand[];
}

export interface SankeyBand {
	source: SankeyNodeBox;
	target: SankeyNodeBox;
	value: number;
	/** How thick the band is: its value at the diagram's scale. */
	width: number;
	/** The top of the band where it leaves its source and where it meets
	 * its target. */
	sourceY: number;
	targetY: number;
}

export interface SankeyLayout {
	/** In the order the nodes first appear. */
	nodes: SankeyNodeBox[];
	/** In the order the links are written. */
	bands: SankeyBand[];
	/** The nodes of each column, from the top down. */
	columns: SankeyNodeBox[][];
	/** Height per unit of value, the same everywhere. */
	scale: number;
	height: number;
}

export function layoutSankey(links: SankeyLink[]): SankeyLayout {
	const nodes: SankeyNodeBox[] = [];
	const byName = new Map<string, SankeyNodeBox>();
	const nodeOf = (name: string): SankeyNodeBox => {
		let node = byName.get(name);
		if (!node) {
			node = {
				name,
				index: nodes.length,
				column: 0,
				total: 0,
				y: 0,
				height: 0,
				incoming: [],
				outgoing: [],
			};
			byName.set(name, node);
			nodes.push(node);
		}
		return node;
	};
	const bands = links.map((link): SankeyBand => {
		const source = nodeOf(link.source);
		const target = nodeOf(link.target);
		const band = {
			source,
			target,
			value: link.value,
			width: 0,
			sourceY: 0,
			targetY: 0,
		};
		source.outgoing.push(band);
		target.incoming.push(band);
		return band;
	});

	const columns = assignColumns(nodes);
	const sum = (of: SankeyBand[]) => of.reduce((n, band) => n + band.value, 0);
	for (const node of nodes) {
		node.total = Math.max(sum(node.incoming), sum(node.outgoing));
	}

	// One scale for the whole diagram: the column that needs the most room
	// for its values and its gaps fills the height.
	const fullest = Math.max(0, ...columns.map((column) => column.length));
	const room = Math.max(MIN_HEIGHT, fullest * HEIGHT_PER_NODE);
	let scale = Number.POSITIVE_INFINITY;
	for (const column of columns) {
		const total = column.reduce((n, node) => n + node.total, 0);
		const free = room - (column.length - 1) * NODE_GAP;
		if (total > 0) scale = Math.min(scale, free / total);
	}
	if (!Number.isFinite(scale)) scale = 0;
	for (const node of nodes) node.height = node.total * scale;
	for (const band of bands) band.width = band.value * scale;

	for (const column of columns) {
		const used =
			column.reduce((n, node) => n + node.height, 0) +
			(column.length - 1) * NODE_GAP;
		let y = (room - used) / 2;
		for (const node of column) {
			node.y = y;
			y += node.height + NODE_GAP;
		}
	}
	stackBands(nodes);
	for (let round = 0; round < ROUNDS; round++) {
		const pull = 0.99 ** round;
		const push = Math.max(1 - pull, (round + 1) / ROUNDS);
		for (let c = columns.length - 2; c >= 0; c--) {
			relax(columns[c] ?? [], "outgoing", pull, push, room);
			stackBands(nodes);
		}
		for (let c = 1; c < columns.length; c++) {
			relax(columns[c] ?? [], "incoming", pull, push, room);
			stackBands(nodes);
		}
	}

	untangle(columns, bands);

	// The drawing starts at its topmost node.
	const top = nodes.length ? Math.min(...nodes.map((node) => node.y)) : 0;
	for (const node of nodes) node.y -= top;
	stackBands(nodes);
	const height = Math.max(0, ...nodes.map((node) => node.y + node.height));
	return { nodes, bands, columns, scale, height };
}

/** Give each node its column and return the columns. A node's depth is the
 * longest run of links that reaches it; a node nothing flows out of goes in
 * the last column whatever its depth, so the ends of the flow line up. */
function assignColumns(nodes: SankeyNodeBox[]): SankeyNodeBox[][] {
	const depth = new Map<SankeyNodeBox, number>();
	let frontier = new Set(nodes);
	// A flow has no loops, so this ends within one pass per node; the bound
	// keeps it from running on for links that do loop.
	for (let d = 0; frontier.size > 0 && d < nodes.length; d++) {
		const next = new Set<SankeyNodeBox>();
		for (const node of frontier) {
			depth.set(node, d);
			for (const band of node.outgoing) next.add(band.target);
		}
		frontier = next;
	}
	const count = Math.max(0, ...depth.values()) + (nodes.length ? 1 : 0);
	const columns: SankeyNodeBox[][] = Array.from({ length: count }, () => []);
	for (const node of nodes) {
		node.column = node.outgoing.length ? (depth.get(node) ?? 0) : count - 1;
		columns[node.column]?.push(node);
	}
	return columns;
}

/** Order the bands at each node by where their other ends are, top down,
 * and stack them from the node's top. */
function stackBands(nodes: SankeyNodeBox[]): void {
	for (const node of nodes) {
		node.outgoing.sort((a, b) => a.target.y - b.target.y);
		node.incoming.sort((a, b) => a.source.y - b.source.y);
	}
	for (const node of nodes) {
		let y = node.y;
		for (const band of node.outgoing) {
			band.sourceY = y;
			y += band.width;
		}
		y = node.y;
		for (const band of node.incoming) {
			band.targetY = y;
			y += band.width;
		}
	}
}

/** Move each node of a column toward where its bands on one `side` would
 * run level, by the fraction `pull`; then part any that now overlap, by
 * the fraction `push` of what it takes. A band counts for its value and
 * for the columns it spans: a long band crosses the most when it slopes. */
function relax(
	column: SankeyNodeBox[],
	side: "incoming" | "outgoing",
	pull: number,
	push: number,
	room: number,
): void {
	for (const node of column) {
		let weight = 0;
		let level = 0;
		for (const band of node[side]) {
			// Where the node's top would be for this band to run level.
			const top =
				side === "incoming"
					? band.sourceY - (band.targetY - node.y)
					: band.targetY - (band.sourceY - node.y);
			const share =
				band.value * Math.abs(band.target.column - band.source.column);
			level += top * share;
			weight += share;
		}
		if (weight > 0) node.y += (level / weight - node.y) * pull;
	}
	column.sort((a, b) => a.y - b.y);
	separate(column, push, room);
}

/** Part the nodes of a column, sorted from the top down, so that each is
 * `NODE_GAP` clear of the next and all are inside the room: outward from
 * the middle node, then in from either edge. With `strength` 1 nothing is
 * left overlapping. */
function separate(
	column: SankeyNodeBox[],
	strength: number,
	room: number,
): void {
	const down = (from: number, y: number) => {
		let floor = y;
		for (let i = from; i < column.length; i++) {
			const node = column[i] as SankeyNodeBox;
			if (floor > node.y) node.y += (floor - node.y) * strength;
			floor = node.y + node.height + NODE_GAP;
		}
	};
	const up = (from: number, y: number) => {
		let ceiling = y;
		for (let i = from; i >= 0; i--) {
			const node = column[i] as SankeyNodeBox;
			const bottom = node.y + node.height;
			if (bottom > ceiling) node.y -= (bottom - ceiling) * strength;
			ceiling = node.y - NODE_GAP;
		}
	};
	const middle = column.length >> 1;
	const subject = column[middle];
	if (!subject) return;
	up(middle - 1, subject.y - NODE_GAP);
	down(middle + 1, subject.y + subject.height + NODE_GAP);
	up(column.length - 1, room);
	down(0, 0);
}

/** Swap two neighbours in a column wherever their bands cross less the
 * other way round, pass after pass until nothing more is gained. The two
 * keep the room they had between them. */
function untangle(columns: SankeyNodeBox[][], bands: SankeyBand[]): void {
	for (let sweep = 0; sweep < SWEEPS; sweep++) {
		let swapped = false;
		for (const column of columns) {
			for (let i = 0; i + 1 < column.length; i++) {
				const upper = column[i] as SankeyNodeBox;
				const lower = column[i + 1] as SankeyNodeBox;
				const theirs = new Set(
					[upper, lower].flatMap((node) => [
						...node.incoming,
						...node.outgoing,
					]),
				);
				const ends = [
					...new Set([...theirs].flatMap((band) => [band.source, band.target])),
				];
				const before = tangle(theirs, bands);
				const [upperY, lowerY] = [upper.y, lower.y];
				lower.y = upperY;
				upper.y = lowerY + lower.height - upper.height;
				stackBands(ends);
				if (tangle(theirs, bands) < before - EPSILON) {
					column[i] = lower;
					column[i + 1] = upper;
					swapped = true;
				} else {
					upper.y = upperY;
					lower.y = lowerY;
					stackBands(ends);
				}
			}
		}
		if (!swapped) return;
	}
}

/** How much `some` of the bands cross each other and the rest of `all`,
 * each pair counted once. */
function tangle(some: Set<SankeyBand>, all: SankeyBand[]): number {
	let total = 0;
	const counted = new Set<SankeyBand>();
	for (const band of some) {
		counted.add(band);
		for (const other of all) {
			if (!counted.has(other)) total += crossing(band, other);
		}
	}
	return total;
}

/** What it costs that two bands cross: nothing when each keeps its side
 * of the other through the columns both pass, and otherwise one, and the
 * thickness of the thinner, so that a tangle of thick bands costs most.
 * A band is taken as straight between its two ends. */
function crossing(a: SankeyBand, b: SankeyBand): number {
	const from = Math.max(a.source.column, b.source.column);
	const to = Math.min(a.target.column, b.target.column);
	if (from >= to) return 0;
	const apart = (column: number) => middleAt(a, column) - middleAt(b, column);
	return apart(from) * apart(to) < -EPSILON
		? 1 + Math.min(a.width, b.width)
		: 0;
}

/** The middle of a band where it passes a column. */
function middleAt(band: SankeyBand, column: number): number {
	const from = band.sourceY + band.width / 2;
	const to = band.targetY + band.width / 2;
	const along =
		(column - band.source.column) / (band.target.column - band.source.column);
	return from + (to - from) * along;
}
