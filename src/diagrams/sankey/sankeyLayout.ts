import { clamp } from "../../numbers.ts";
import type { SankeyLink } from "./sankeyTypes.ts";

/**
 * Where a Sankey's nodes and bands go, down the page.
 *
 * Each node gets a column by how far it is from a node nothing flows into,
 * and a node nothing flows out of goes in the last column. One scale turns
 * every value into a height: a node is as tall as the larger of what flows
 * into it and what flows out, and a band is as thick as its link's value.
 *
 * A band that crosses a column on its way takes a place in it, as tall as
 * the band, the way a node does. So a column is a stack of slots, nodes and
 * passing bands together, and what orders and spaces a column does so for
 * both. First each column is put in the order of what it connects to, then
 * each slot is tried in every other place of its column and left where its
 * bands cross the fewest others, and last the slots move, in that order and
 * never onto each other, toward what they connect to. No band is ever where
 * a node is.
 *
 * The layout knows nothing of labels or of the distance between columns:
 * across the page is the renderer's.
 */

/** Clear space between two nodes in a column: a line of label text fits
 * in it, so the labels of two thin neighbours stay apart. */
export const NODE_GAP = 18;
/** Clear space between two bands that pass a column side by side. A node
 * and a band keep half of each: 11. */
export const PASS_GAP = 4;
/** The height of the smallest diagram. */
const MIN_HEIGHT = 240;
/** Height a diagram gets for each node of its fullest column, and for each
 * band that passes it. */
const HEIGHT_PER_NODE = 42;
const HEIGHT_PER_PASS = 10;
/** Rounds of putting each column in the order of what it connects to. */
const ORDERING_ROUNDS = 8;
/** Passes of trying each slot of a column in every other place. */
const SWEEPS = 4;
/** Rounds of moving slots, in the order they have come to, toward what
 * they connect to. */
const SETTLING_ROUNDS = 16;
/** How much more a band counts between two columns it passes than where it
 * leaves or arrives: it runs level through the columns it crosses, and
 * turns at its ends. */
const STIFFNESS = 4;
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
	/** The top of the band in each column from its source's to its
	 * target's: where it leaves, where it passes, where it arrives. */
	tops: number[];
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

/** What takes room in a column: a node, or a band on its way through. */
interface Slot {
	y: number;
	height: number;
	/** Its place in its column from the top, kept while the columns are
	 * untangled. */
	rank: number;
	/** What passes through it: a node's total, or a passing band's value. */
	value: number;
	/** The clear space it keeps on either side. Two neighbours stand as far
	 * apart as the two of theirs together. */
	clearance: number;
	/** The stretches of band that reach it from the column before and that
	 * leave it for the column after, each from the top down. */
	arriving: Stretch[];
	leaving: Stretch[];
}

/** A band between one column and the next: from a node or a place where
 * the band passes, to another. */
interface Stretch {
	band: SankeyBand;
	from: Slot;
	to: Slot;
	/** The top of the band at either end. */
	fromY: number;
	toY: number;
	/** How hard it pulls its two ends level. */
	weight: number;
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
		const band = { source, target, value: link.value, width: 0, tops: [] };
		source.outgoing.push(band);
		target.incoming.push(band);
		return band;
	});

	const columns = assignColumns(nodes);
	const sum = (of: SankeyBand[]) => of.reduce((n, band) => n + band.value, 0);
	for (const node of nodes) {
		node.total = Math.max(sum(node.incoming), sum(node.outgoing));
	}

	// A slot for each node, and for each band one in every column it
	// crosses; the band is the chain of stretches from slot to slot.
	const slot = (value: number, clearance: number): Slot => ({
		y: 0,
		height: 0,
		rank: 0,
		value,
		clearance,
		arriving: [],
		leaving: [],
	});
	const slotOf = new Map(
		nodes.map((node) => [node, slot(node.total, NODE_GAP / 2)]),
	);
	const lanes = columns.map((column) =>
		column.map((node) => slotOf.get(node) as Slot),
	);
	const chains = bands.map((band) => {
		const chain: Stretch[] = [];
		let from = slotOf.get(band.source) as Slot;
		const reach = (to: Slot) => {
			const stretch = { band, from, to, fromY: 0, toY: 0, weight: band.value };
			from.leaving.push(stretch);
			to.arriving.push(stretch);
			chain.push(stretch);
			from = to;
		};
		for (let c = band.source.column + 1; c < band.target.column; c++) {
			const pass = slot(band.value, PASS_GAP / 2);
			lanes[c]?.push(pass);
			reach(pass);
		}
		reach(slotOf.get(band.target) as Slot);
		for (const inner of chain.slice(1, -1)) inner.weight *= STIFFNESS;
		return chain;
	});

	// One scale for the whole diagram: the column that needs the most room
	// for its values and its gaps fills the height.
	const room = Math.max(
		MIN_HEIGHT,
		...lanes.map((lane, c) => {
			const count = columns[c]?.length ?? 0;
			return count * HEIGHT_PER_NODE + (lane.length - count) * HEIGHT_PER_PASS;
		}),
	);
	let scale = Number.POSITIVE_INFINITY;
	for (const lane of lanes) {
		const total = lane.reduce((n, s) => n + s.value, 0);
		if (total > 0) scale = Math.min(scale, (room - mostGaps(lane)) / total);
	}
	if (!Number.isFinite(scale)) scale = 0;
	for (const band of bands) band.width = band.value * scale;
	for (const lane of lanes) {
		for (const s of lane) s.height = s.value * scale;
	}

	// To start: the nodes of a column in the order they first appear, and
	// each passing band on the straight line between its two ends.
	for (const column of columns) {
		const slots = column.map((node) => slotOf.get(node) as Slot);
		const used =
			slots.reduce((n, s) => n + s.height, 0) + (slots.length - 1) * NODE_GAP;
		let y = (room - used) / 2;
		for (const s of slots) {
			s.y = y;
			y += s.height + NODE_GAP;
		}
	}
	const middle = (s: Slot) => s.y + s.height / 2;
	for (const chain of chains) {
		const first = (chain[0] as Stretch).from;
		const last = (chain[chain.length - 1] as Stretch).to;
		for (const [i, stretch] of chain.slice(1).entries()) {
			const along = (i + 1) / chain.length;
			stretch.from.y =
				middle(first) +
				(middle(last) - middle(first)) * along -
				stretch.from.height / 2;
		}
	}
	for (const lane of lanes) {
		lane.sort((a, b) => a.y - b.y);
		part(lane, room);
	}
	stack(lanes.flat());

	/** One round: every column from the right, then every column from the
	 * left. To order the columns, each is set against the one just done and
	 * sorted by where that puts its slots; to settle them, each slot goes
	 * between everything it connects to and the order stays. */
	const round = (reorder: boolean) => {
		const settle = (c: number, side: "arriving" | "leaving") => {
			const lane = lanes[c] ?? [];
			relax(lane, reorder ? side : "both");
			if (reorder) lane.sort((a, b) => a.y - b.y);
			part(lane, room);
			stack(lanes.slice(Math.max(0, c - 1), c + 2).flat());
		};
		for (let c = lanes.length - 1; c >= 0; c--) settle(c, "leaving");
		for (let c = 0; c < lanes.length; c++) settle(c, "arriving");
	};
	for (let n = 0; n < ORDERING_ROUNDS; n++) round(true);
	untangle(lanes);
	for (const lane of lanes) part(lane, room);
	stack(lanes.flat());
	for (let n = 0; n < SETTLING_ROUNDS; n++) round(false);

	// The drawing starts at its topmost slot.
	const slots = lanes.flat();
	const top = slots.length ? Math.min(...slots.map((s) => s.y)) : 0;
	for (const node of nodes) {
		const own = slotOf.get(node) as Slot;
		node.y = own.y - top;
		node.height = own.height;
		node.incoming = own.arriving.map((stretch) => stretch.band);
		node.outgoing = own.leaving.map((stretch) => stretch.band);
	}
	for (const [i, chain] of chains.entries()) {
		const last = chain[chain.length - 1] as Stretch;
		(bands[i] as SankeyBand).tops = [
			...chain.map((stretch) => stretch.fromY - top),
			last.toY - top,
		];
	}
	for (const column of columns) column.sort((a, b) => a.y - b.y);
	const height = Math.max(0, ...slots.map((s) => s.y + s.height - top));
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

/** The clear space two neighbours in a column keep between them. */
const gap = (a: Slot, b: Slot) => a.clearance + b.clearance;

/** The most the gaps of a column can come to, whatever order it is in:
 * every slot keeps its clearance on both sides but the two at the ends,
 * which at worst are the two that keep the least. */
function mostGaps(lane: Slot[]): number {
	const clearances = lane.map((s) => s.clearance).sort((a, b) => a - b);
	const [least, next] = clearances;
	if (least === undefined || next === undefined) return 0;
	return 2 * clearances.reduce((n, c) => n + c, 0) - least - next;
}

/** Order the stretches at each slot by where their other ends are, top
 * down, and stack them from the slot's top. */
function stack(slots: Slot[]): void {
	for (const s of slots) {
		s.leaving.sort((a, b) => a.to.y - b.to.y);
		s.arriving.sort((a, b) => a.from.y - b.from.y);
	}
	for (const s of slots) {
		let y = s.y;
		for (const stretch of s.leaving) {
			stretch.fromY = y;
			y += stretch.band.width;
		}
		y = s.y;
		for (const stretch of s.arriving) {
			stretch.toY = y;
			y += stretch.band.width;
		}
	}
}

/** Move each slot of a column to where its stretches on one `side`, or
 * on both, would run most nearly level: the mean of where each would be
 * level, by weight. */
function relax(lane: Slot[], side: "arriving" | "leaving" | "both"): void {
	for (const s of lane) {
		// Where the slot's top would be for each stretch to run level.
		const levels: [top: number, weight: number][] = [];
		if (side !== "leaving") {
			for (const stretch of s.arriving) {
				levels.push([stretch.fromY - (stretch.toY - s.y), stretch.weight]);
			}
		}
		if (side !== "arriving") {
			for (const stretch of s.leaving) {
				levels.push([stretch.toY - (stretch.fromY - s.y), stretch.weight]);
			}
		}
		if (levels.length === 0) continue;
		const total = levels.reduce((n, [, weight]) => n + weight, 0);
		// Bands of no value pull alike.
		const share = (weight: number) =>
			total > 0 ? weight / total : 1 / levels.length;
		s.y = levels.reduce((y, [top, weight]) => y + top * share(weight), 0);
	}
}

/** Move the slots of a column, in the order the column is in, as little
 * as leaves each clear of the next and all of them inside the room. Where
 * slots would overlap they share the move, the taller giving way less. */
function part(lane: Slot[], room: number): void {
	// Where each slot is when the column is packed tight from the top.
	const packed: number[] = [];
	let extent = 0;
	for (const [i, s] of lane.entries()) {
		const next = lane[i + 1];
		packed.push(extent);
		extent += s.height + (next ? gap(s, next) : 0);
	}
	// How far each slot is below that must not shrink down the column:
	// neighbours that would are pooled and take their mean together.
	const pools: { sum: number; weight: number; count: number }[] = [];
	for (const [i, s] of lane.entries()) {
		const weight = s.height + 1;
		let pool = { sum: (s.y - (packed[i] ?? 0)) * weight, weight, count: 1 };
		for (
			let above = pools.at(-1);
			above && above.sum / above.weight > pool.sum / pool.weight;
			above = pools.at(-1)
		) {
			pools.pop();
			pool = {
				sum: above.sum + pool.sum,
				weight: above.weight + pool.weight,
				count: above.count + pool.count,
			};
		}
		pools.push(pool);
	}
	let i = 0;
	for (const pool of pools) {
		const down = clamp(pool.sum / pool.weight, 0, Math.max(0, room - extent));
		for (let n = 0; n < pool.count; n++, i++) {
			(lane[i] as Slot).y = (packed[i] ?? 0) + down;
		}
	}
}

/** Move each slot to the place in its column where its bands cross the
 * others' least, column after column, pass after pass until nothing more
 * is gained. Only the order of the columns changes here. */
function untangle(lanes: Slot[][]): void {
	const rerank = (lane: Slot[]) => {
		for (const [i, s] of lane.entries()) s.rank = i;
	};
	for (const lane of lanes) rerank(lane);

	/** What is gained (if negative) or lost when `moved`, above `other` in
	 * their column, goes below it: two of their stretches cross when their
	 * far ends are one way round and their near ends the other. */
	const passing = (moved: Slot, other: Slot): number => {
		let change = 0;
		const count = (mine: Stretch[], theirs: Stretch[], far: "from" | "to") => {
			for (const a of mine) {
				for (const b of theirs) {
					if (a[far] === b[far]) continue;
					const cost = 1 + Math.min(a.band.width, b.band.width);
					change += a[far].rank < b[far].rank ? cost : -cost;
				}
			}
		};
		count(moved.arriving, other.arriving, "from");
		count(moved.leaving, other.leaving, "to");
		return change;
	};

	for (let sweep = 0; sweep < SWEEPS; sweep++) {
		let moved = false;
		for (const lane of lanes) {
			// The column as it stands: it is reordered as its slots are tried.
			for (const s of lane.slice()) {
				const at = lane.indexOf(s);
				const others = lane.filter((other) => other !== s);
				// The cost of each place, counted from the top of the column.
				let cost = 0;
				const costs = [0];
				for (const other of others) costs.push((cost += passing(s, other)));
				let best = at;
				for (const [place, c] of costs.entries()) {
					if (c < (costs[best] ?? 0) - EPSILON) best = place;
				}
				if (best === at) continue;
				others.splice(best, 0, s);
				lane.splice(0, lane.length, ...others);
				rerank(lane);
				moved = true;
			}
		}
		if (!moved) return;
	}
}
