/**
 * What the layout promises of any flow: one scale, nodes as tall as what
 * passes through them, columns that follow the flow, nothing overlapping,
 * and every band ending inside its nodes.
 */

import { parse } from "../../api.ts";
import { registerDiagram } from "../../registry.ts";
import { assertOk } from "../../testUtils.ts";
import { SankeyDiagram } from "./SankeyDiagram.ts";
import {
	layoutSankey,
	NODE_GAP,
	type SankeyBand,
	type SankeyLayout,
} from "./sankeyLayout.ts";
import type { SankeyAST, SankeyLink } from "./sankeyTypes.ts";
import { energy, example } from "./testSources.ts";

registerDiagram(new SankeyDiagram());

const linksIn = (source: string) => assertOk<SankeyAST>(parse(source)).links;

const link = (source: string, target: string, value: number): SankeyLink => ({
	source,
	target,
	value,
});

/** Links between `count` nodes that only ever go from a lower number to a
 * higher one, so they hold no loop. The same `seed` gives the same links. */
function randomFlow(count: number, seed: number): SankeyLink[] {
	let state = seed;
	const random = () => {
		state = (state * 1103515245 + 12345) % 2147483648;
		return state / 2147483648;
	};
	const links: SankeyLink[] = [];
	for (let to = 1; to < count; to++) {
		const sources = 1 + Math.floor(random() * 3);
		for (let n = 0; n < sources; n++) {
			const from = Math.floor(random() * to);
			links.push(link(`n${from}`, `n${to}`, Math.round(random() * 500) / 10));
		}
	}
	return links;
}

const flows: [string, SankeyLink[]][] = [
	["one link", [link("a", "b", 5)]],
	["a chain", [link("a", "b", 5), link("b", "c", 3), link("c", "d", 1)]],
	[
		"a fan out and in",
		[
			link("a", "b", 2),
			link("a", "c", 3),
			link("b", "d", 2),
			link("c", "d", 3),
		],
	],
	[
		"a link that skips a column",
		[link("a", "b", 4), link("b", "c", 4), link("a", "c", 6)],
	],
	["the same pair twice", [link("a", "b", 1), link("a", "b", 2)]],
	[
		"values far apart",
		[link("a", "b", 0.001), link("a", "c", 100000), link("c", "d", 1)],
	],
	["a zero among others", [link("a", "b", 0), link("a", "c", 4)]],
	["nothing but zeros", [link("a", "b", 0), link("b", "c", 0)]],
	["the worked example", linksIn(example)],
	["the energy example", linksIn(energy)],
	["random flow of 12", randomFlow(12, 1)],
	["random flow of 40", randomFlow(40, 7)],
	["random flow of 90", randomFlow(90, 42)],
];

const sum = (bands: SankeyBand[]) =>
	bands.reduce((n, band) => n + band.value, 0);

describe.each(flows)("%s", (_, links) => {
	const layout = layoutSankey(links);

	test("every name is one node, and every link one band", () => {
		const names = new Set(links.flatMap((l) => [l.source, l.target]));
		expect(layout.nodes.map((node) => node.name).sort()).toEqual(
			[...names].sort(),
		);
		expect(
			layout.bands.map((b) => [b.source.name, b.target.name, b.value]),
		).toEqual(links.map((l) => [l.source, l.target, l.value]));
		expect(layout.columns.flat()).toHaveLength(layout.nodes.length);
	});

	test("a node is as tall as the larger of its inflow and outflow, at the one scale", () => {
		expect(Number.isFinite(layout.scale)).toBe(true);
		for (const node of layout.nodes) {
			const through = Math.max(sum(node.incoming), sum(node.outgoing));
			expect(node.total).toBeCloseTo(through, 9);
			expect(node.height).toBeCloseTo(layout.scale * through, 9);
		}
	});

	test("a band is as thick as its value, at the same scale", () => {
		for (const band of layout.bands) {
			expect(band.width).toBeCloseTo(layout.scale * band.value, 9);
		}
	});

	test("every band runs from a column to a later one", () => {
		for (const band of layout.bands) {
			expect(band.target.column).toBeGreaterThan(band.source.column);
		}
	});

	test("a node nothing flows out of is in the last column", () => {
		for (const node of layout.nodes) {
			if (node.outgoing.length === 0) {
				expect(node.column).toBe(layout.columns.length - 1);
			}
			expect(layout.columns[node.column]).toContain(node);
		}
	});

	test("no two nodes of a column overlap: each is a gap clear of the next", () => {
		for (const column of layout.columns) {
			for (const [i, node] of column.entries()) {
				const next = column[i + 1];
				if (!next) continue;
				expect(next.y - (node.y + node.height)).toBeGreaterThanOrEqual(
					NODE_GAP - 1e-6,
				);
			}
		}
	});

	test("every node is inside the drawing, which starts at its top", () => {
		for (const node of layout.nodes) {
			expect(node.y).toBeGreaterThanOrEqual(0);
			expect(node.y + node.height).toBeLessThanOrEqual(layout.height + 1e-6);
		}
		expect(Math.min(...layout.nodes.map((node) => node.y))).toBeCloseTo(0, 9);
	});

	test("every band's ends lie within its nodes, and no two share room there", () => {
		const within = (top: number, width: number, y: number, height: number) => {
			expect(top).toBeGreaterThanOrEqual(y - 1e-6);
			expect(top + width).toBeLessThanOrEqual(y + height + 1e-6);
		};
		for (const node of layout.nodes) {
			let floor = node.y;
			for (const band of node.outgoing) {
				within(band.sourceY, band.width, node.y, node.height);
				expect(band.sourceY).toBeGreaterThanOrEqual(floor - 1e-6);
				floor = band.sourceY + band.width;
			}
			floor = node.y;
			for (const band of node.incoming) {
				within(band.targetY, band.width, node.y, node.height);
				expect(band.targetY).toBeGreaterThanOrEqual(floor - 1e-6);
				floor = band.targetY + band.width;
			}
		}
	});
});

describe("columns", () => {
	test("a node's column is the longest way to it", () => {
		const layout = layoutSankey([
			link("a", "b", 1),
			link("b", "c", 1),
			link("a", "c", 1),
			link("c", "d", 1),
		]);
		expect(layout.columns.map((column) => column.map((n) => n.name))).toEqual([
			["a"],
			["b"],
			["c"],
			["d"],
		]);
	});

	test("nodes are numbered in the order they first appear", () => {
		const layout = layoutSankey([link("x", "y", 1), link("w", "y", 1)]);
		expect(layout.nodes.map((n) => [n.name, n.index])).toEqual([
			["x", 0],
			["y", 1],
			["w", 2],
		]);
	});
});

/** How many pairs of bands change sides between the columns both pass,
 * taking each band as straight between its ends. */
function crossings(layout: SankeyLayout): number {
	const middleAt = (band: SankeyBand, column: number) => {
		const from = band.sourceY + band.width / 2;
		const to = band.targetY + band.width / 2;
		const span = band.target.column - band.source.column;
		return from + ((to - from) * (column - band.source.column)) / span;
	};
	let count = 0;
	for (const [i, a] of layout.bands.entries()) {
		for (const b of layout.bands.slice(i + 1)) {
			const from = Math.max(a.source.column, b.source.column);
			const to = Math.min(a.target.column, b.target.column);
			if (from >= to) continue;
			const apart = (column: number) =>
				middleAt(a, column) - middleAt(b, column);
			if (apart(from) * apart(to) < -1e-9) count += 1;
		}
	}
	return count;
}

describe("order within a column", () => {
	test("a flow that can be drawn with no bands crossing is", () => {
		// Each is written so that the order of first appearance crosses bands.
		const tangled = [
			[
				link("a", "y", 5),
				link("b", "x", 5),
				link("x", "p", 5),
				link("y", "q", 5),
			],
			[
				link("a", "z", 1),
				link("a", "y", 2),
				link("a", "x", 3),
				link("x", "p", 3),
				link("z", "r", 1),
				link("y", "q", 2),
			],
			[
				link("in", "c", 1),
				link("in", "b", 1),
				link("in", "a", 1),
				link("a", "out", 1),
				link("c", "out", 1),
				link("b", "end", 1),
			],
		];
		for (const links of [...tangled, linksIn(example)]) {
			expect(crossings(layoutSankey(links))).toBe(0);
		}
	});

	test("the nodes a node exchanges with sit on its side of the column", () => {
		const layout = layoutSankey([
			link("a", "y", 5),
			link("b", "x", 5),
			link("x", "p", 5),
			link("y", "q", 5),
		]);
		const above = (upper: string, lower: string) => {
			const y = (name: string) =>
				layout.nodes.find((n) => n.name === name)?.y ?? 0;
			return y(upper) < y(lower);
		};
		expect(above("a", "b")).toBe(above("y", "x"));
		expect(above("y", "x")).toBe(above("q", "p"));
	});

	test("the bands at a node are stacked in the order of their other ends", () => {
		const layout = layoutSankey(randomFlow(40, 7));
		for (const node of layout.nodes) {
			const tops = node.outgoing.map((band) => band.target.y);
			expect(tops).toEqual([...tops].sort((a, b) => a - b));
			const from = node.incoming.map((band) => band.source.y);
			expect(from).toEqual([...from].sort((a, b) => a - b));
		}
	});

	test("the same links always give the same layout", () => {
		const a = layoutSankey(randomFlow(40, 7));
		const b = layoutSankey(randomFlow(40, 7));
		expect(a.nodes.map((n) => [n.name, n.y])).toEqual(
			b.nodes.map((n) => [n.name, n.y]),
		);
	});
});

test("no links, no drawing", () => {
	expect(layoutSankey([])).toEqual({
		nodes: [],
		bands: [],
		columns: [],
		scale: 0,
		height: 0,
	});
});
