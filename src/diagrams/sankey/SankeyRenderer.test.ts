/**
 * What the SankeyRenderer draws, read back from the SVG: a bar and a label
 * for each node, a band for each link as thick as its value and clear of
 * every bar on its way, and labels that keep clear of the nodes and of each
 * other.
 */

import { parse } from "../../api.ts";
import { findProblems } from "../../diagnostics.ts";
import { registerDiagram } from "../../registry.ts";
import {
	COLOR_SERIES,
	COLOR_SUBDUED,
	COLOR_TEXT,
	PADDING_OUTER,
	seriesColor,
} from "../../style.ts";
import { assertOk } from "../../testUtils.ts";
import { SankeyDiagram } from "./SankeyDiagram.ts";
import { layoutSankey } from "./sankeyLayout.ts";
import { SankeyRenderer } from "./SankeyRenderer.ts";
import type { SankeyAST } from "./sankeyTypes.ts";
import { energy, example } from "./testSources.ts";

registerDiagram(new SankeyDiagram());

const astOf = (src: string) => assertOk<SankeyAST>(parse(src));
const svgOf = (src: string) => new SankeyRenderer(astOf(src)).render();

type Element = { tag: string; attrs: Record<string, string>; text: string };

/** Every element of the SVG, with its attributes and its own text. */
function elements(src: string): Element[] {
	const out: Element[] = [];
	const pattern = /<(\w+)((?:\s+[\w-]+="[^"]*")*)\s*(?:\/>|>([^<]*))/g;
	const svg = svgOf(src);
	for (let m = pattern.exec(svg); m; m = pattern.exec(svg)) {
		const attrs: Record<string, string> = {};
		for (const a of (m[2] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)) {
			attrs[a[1] ?? ""] = a[2] ?? "";
		}
		out.push({ tag: m[1] ?? "", attrs, text: m[3] ?? "" });
	}
	return out;
}

const of = (src: string, tag: string) =>
	elements(src).filter((e) => e.tag === tag);

/** Each node's label as `name|total`, in the order the nodes appear. */
function labels(src: string): string[] {
	const all = elements(src);
	return all.flatMap((e, i) =>
		e.tag === "text" && all[i + 1]?.tag === "tspan"
			? [`${e.text}|${all[i + 1]?.text}`]
			: [],
	);
}

/** The numbers of a path's data, in order. */
const numbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

const SPLIT = "sankey\nIncome,Rent,60\nIncome,Food,30\nIncome,Savings,10";
/** A long link over a tall middle node. */
const SKIP = "sankey\na,b,10\nb,c,10\na,c,1";
/** Long links over several columns, some thick and some thin. */
const SKIPS =
	"sankey\na,b,10\nb,c,10\nc,d,10\na,d,3\na,c,2\nb,d,2\ne,c,4\ne,d,0.01";

type Bar = { x: number; y: number; height: number };

const barsOf = (src: string): Bar[] =>
	of(src, "rect").map((r) => ({
		x: Number(r.attrs.x),
		y: Number(r.attrs.y),
		height: Number(r.attrs.height),
	}));

/** Where a drawn band lies across each column it passes: the x of the
 * column, and the band's top and bottom there. */
function passes(d: string): { x: number; top: number; bottom: number }[] {
	const n = numbers(d);
	// A filled band is its top edge and then its bottom edge back; a
	// hairline is one line, half a width either side of it.
	const filled = d.endsWith("Z");
	const edge = filled ? n.slice(0, n.length / 2) : n;
	const thickness = filled ? (n.at(-1) ?? 0) - (n[1] ?? 0) : 1;
	const out: { x: number; top: number; bottom: number }[] = [];
	// x y, then for each column on: six numbers of curve to its left edge,
	// and but for the last two of line to its right edge.
	for (let i = 8; i < edge.length; i += 8) {
		const [x, y, right, level] = edge.slice(i - 2, i + 2);
		expect(level).toBe(y);
		expect(right).toBe((x ?? 0) + 12);
		const top = (y ?? 0) - (filled ? 0 : thickness / 2);
		out.push({ x: x ?? 0, top, bottom: top + thickness });
	}
	return out;
}

describe("nodes", () => {
	test("one bar per node, in series colors by order of appearance", () => {
		expect(of(SPLIT, "rect").map((r) => r.attrs.fill)).toEqual([
			seriesColor(0),
			seriesColor(1),
			seriesColor(2),
			seriesColor(3),
		]);
	});

	test("a bar is as tall as its node's total at the diagram's scale", () => {
		const { scale } = layoutSankey(astOf(SPLIT).links);
		expect(of(SPLIT, "rect").map((r) => Number(r.attrs.height))).toEqual(
			[100, 60, 30, 10].map((total) => Math.round(total * scale * 10) / 10),
		);
	});

	test("a node with nothing through it still shows, as a hairline", () => {
		const bars = of("sankey\na,b,0\na,c,5", "rect");
		expect(bars.map((r) => Number(r.attrs.height) >= 1)).toEqual([
			true,
			true,
			true,
		]);
	});
});

describe("labels", () => {
	test("each node is named, with its total after the name", () => {
		expect(labels(SPLIT)).toEqual([
			"Income|100",
			"Rent|60",
			"Food|30",
			"Savings|10",
		]);
	});

	test("the total is the larger of what flows in and out, to two decimals", () => {
		expect(
			labels("sankey\na,b,1.004\na,b,2.25\nb,c,0.123\nb,d,0.1\nb,d,0.2"),
		).toEqual(["a|3.25", "b|3.25", "c|0.12", "d|0.3"]);
	});

	test("text is in text ink, never in a series color", () => {
		const text = [...of(energy, "text"), ...of(energy, "tspan")];
		expect(text.length).toBeGreaterThan(90);
		expect(new Set(text.map((t) => t.attrs.fill))).toEqual(
			new Set([COLOR_TEXT, COLOR_SUBDUED]),
		);
		for (const color of COLOR_SERIES) {
			expect([COLOR_TEXT, COLOR_SUBDUED]).not.toContain(color);
		}
	});

	test("a label reads to the right of its bar; in the last column, to the left", () => {
		const bars = of(SPLIT, "rect");
		const text = of(SPLIT, "text");
		const [income, ...ends] = text;
		expect(income?.attrs["text-anchor"]).toBeUndefined();
		expect(Number(income?.attrs.x)).toBeGreaterThan(Number(bars[0]?.attrs.x));
		for (const [i, label] of ends.entries()) {
			expect(label.attrs["text-anchor"]).toBe("end");
			expect(Number(label.attrs.x)).toBeLessThan(Number(bars[i + 1]?.attrs.x));
		}
	});

	test("a label sits level with the middle of its bar", () => {
		const bars = of(SPLIT, "rect");
		for (const [i, label] of of(SPLIT, "text").entries()) {
			const bar = bars[i]?.attrs;
			const middle = Number(bar?.y) + Number(bar?.height) / 2;
			expect(Number(label.attrs.y)).toBeCloseTo(middle + 4, 0);
		}
	});

	test("names are written as they are, escaped for SVG", () => {
		const svg = svgOf('sankey\n"R&D <lab>","say ""hi""",1');
		expect(svg).toContain(">R&amp;D &lt;lab&gt;<tspan");
		expect(svg).toContain(">say &quot;hi&quot;<tspan");
	});

	test("nothing is drawn outside the canvas: the last bars end at the padding", () => {
		for (const source of [SPLIT, example, energy]) {
			const width = Number(of(source, "svg")[0]?.attrs.width);
			const xs = of(source, "rect").map((r) => Number(r.attrs.x));
			expect(Math.min(...xs)).toBe(0);
			expect(Math.max(...xs) + 12).toBe(width - PADDING_OUTER * 2);
		}
	});
});

describe.each([
	["a split", SPLIT],
	["the worked example", example],
	["the energy example", energy],
	["a long link over a tall middle node", SKIP],
	["long links over several columns", SKIPS],
	[
		"long names on both sides of one gap",
		"sankey\nA long name on the left,A long name on the right,1",
	],
])("labels in %s", (_, source) => {
	test("no label sits on a bar or on another label, no bars overlap, and no band runs through a bar", () => {
		expect(
			findProblems(new SankeyRenderer(astOf(source)).diagnostics()),
		).toEqual([]);
	});

	test("every label ends inside the columns", () => {
		const renderer = new SankeyRenderer(astOf(source));
		const { boxes, labels: placed } = renderer.diagnostics();
		const right = Math.max(...boxes.map((b) => b.rect.x + b.rect.w));
		for (const label of placed) {
			expect(label.rect.x).toBeGreaterThanOrEqual(0);
			expect(label.rect.x + label.rect.w).toBeLessThanOrEqual(right);
		}
	});
});

describe("bands", () => {
	test("one band per link, in its source's color, see-through", () => {
		const bands = of(SPLIT, "path");
		expect(bands).toHaveLength(3);
		for (const band of bands) {
			expect(band.attrs.fill).toBe(seriesColor(0));
			expect(Number(band.attrs["fill-opacity"])).toBeGreaterThan(0.2);
			expect(Number(band.attrs["fill-opacity"])).toBeLessThan(0.6);
		}
	});

	test("bands are drawn under the bars, and the labels over both", () => {
		const tags = elements(example)
			.map((e) => e.tag)
			.filter((tag) => ["path", "rect", "text"].includes(tag));
		const run = tags.join(" ").replace(/(\w+)( \1)+/g, "$1");
		expect(run).toBe("text path rect text");
	});

	test("a band is as thick as its value at one scale, at both ends", () => {
		for (const source of [SPLIT, SKIP, SKIPS, example, energy]) {
			const ast = astOf(source);
			const { scale } = layoutSankey(ast.links);
			const thick = ast.links
				.map((link) => link.value * scale)
				.filter((width) => width >= 1)
				.sort((a, b) => b - a);
			const drawn = of(source, "path")
				.filter((p) => p.attrs.fill !== "none")
				.map((p) => {
					// The top edge from the source to the target, and the bottom
					// edge back: each ends where the other starts, one width away.
					const n = numbers(p.attrs.d ?? "");
					const half = n.length / 2;
					const atSource = (n.at(-1) ?? 0) - (n[1] ?? 0);
					const atTarget = (n[half + 1] ?? 0) - (n[half - 1] ?? 0);
					expect(atTarget).toBeCloseTo(atSource, 0);
					return atSource;
				});
			expect(drawn).toHaveLength(thick.length);
			for (const [i, width] of thick.entries()) {
				// A coordinate is written to a tenth, so a thickness is within two.
				expect(Math.abs((drawn[i] ?? 0) - width)).toBeLessThanOrEqual(0.2);
			}
		}
	});

	test("a band's two edges are the same curve, so it keeps its thickness", () => {
		const n = numbers(of(SPLIT, "path")[0]?.attrs.d ?? "");
		const [x0, top0, c1x, c1y, c2x, c2y, x1, top1] = n;
		const [, bottom1, c3x, c3y, c4x, c4y, , bottom0] = n.slice(8);
		expect([c1x, c2x, c3x, c4x]).toEqual(
			Array(4).fill(((x0 ?? 0) + (x1 ?? 0)) / 2),
		);
		expect([c1y, c2y]).toEqual([top0, top1]);
		expect([c3y, c4y]).toEqual([bottom1, bottom0]);
	});

	test("a band runs from the right edge of its source to the left edge of its target", () => {
		const bars = of(SPLIT, "rect").map((r) => Number(r.attrs.x));
		for (const band of of(SPLIT, "path")) {
			const n = numbers(band.attrs.d ?? "");
			expect(n[0]).toBe((bars[0] ?? 0) + 12);
			expect(n[6]).toBe(bars[1]);
		}
	});

	test("a band that crosses a column runs level across it, and its edges stay one width apart", () => {
		const long = of(SKIP, "path").find(
			(p) => numbers(p.attrs.d ?? "").length === 32,
		);
		const d = long?.attrs.d ?? "";
		// Out of a, a curve to b's column, level across it, a curve into c.
		expect(d.replace(/[^MCLZ]/g, "")).toBe("MCLCLCLCZ");
		const n = numbers(d);
		const bars = barsOf(SKIP);
		expect([n[0], n[6], n[8], n[14]]).toEqual([
			(bars[0]?.x ?? 0) + 12,
			bars[1]?.x,
			(bars[1]?.x ?? 0) + 12,
			bars[2]?.x,
		]);
		const top = n.slice(0, 16);
		const bottom = n.slice(16);
		const width = (bottom[1] ?? 0) - (top[15] ?? 0);
		// The bottom edge, read backwards, is the top edge one width down.
		const points = (edge: number[]) =>
			edge.flatMap((x, i) => (i % 2 ? [] : [[x, edge[i + 1] ?? 0] as const]));
		const back = points(bottom).reverse();
		for (const [i, [x, y]] of points(top).entries()) {
			expect(back[i]?.[0]).toBe(x);
			expect((back[i]?.[1] ?? 0) - y).toBeCloseTo(width, 5);
		}
	});

	test.each([
		["a split", SPLIT],
		["a long link over a tall middle node", SKIP],
		["long links over several columns", SKIPS],
		["the worked example", example],
		["the energy example", energy],
	])(
		"in %s no band is drawn through a bar it does not start or end at",
		(_, source) => {
			const bars = barsOf(source);
			const crossed = of(source, "path").flatMap((p) =>
				passes(p.attrs.d ?? ""),
			);
			// One for each column between a band's source and its target.
			expect(crossed).toHaveLength(
				layoutSankey(astOf(source).links).bands.reduce(
					(n, band) => n + band.target.column - band.source.column - 1,
					0,
				),
			);
			for (const pass of crossed) {
				const inColumn = bars.filter((bar) => bar.x === pass.x);
				expect(inColumn.length).toBeGreaterThan(0);
				for (const bar of inColumn) {
					const clear = Math.max(
						bar.y - pass.bottom,
						pass.top - (bar.y + bar.height),
					);
					expect(clear).toBeGreaterThan(0);
				}
			}
		},
	);

	test("the diagnostics hold each band where it crosses a column, so a band through a bar is found", () => {
		const renderer = new SankeyRenderer(astOf(SKIP));
		const found = renderer.diagnostics();
		const [pass] = passes(
			of(SKIP, "path").find((p) => numbers(p.attrs.d ?? "").length === 32)
				?.attrs.d ?? "",
		);
		expect(found.segments).toHaveLength(1);
		const [segment] = found.segments;
		expect(segment).toMatchObject({ edge: "a to c", ends: ["a", "c"] });
		expect(segment?.a.x).toBe((pass?.x ?? 0) + 6);
		expect(segment?.b.x).toBe(segment?.a.x);
		expect(segment?.a.y).toBeCloseTo(pass?.top ?? 0, 0);
		expect(segment?.b.y).toBeCloseTo(pass?.bottom ?? 0, 0);
		expect(findProblems(found)).toEqual([]);
		// The same band with the bar of b moved onto it.
		const b = found.boxes.find((box) => box.id === "b");
		if (b && segment) b.rect.y = segment.a.y - b.rect.h / 2;
		expect(findProblems(found)).toEqual([
			expect.stringContaining("edge a to c crosses b"),
		]);
	});

	test("a band too thin to see is drawn as a hairline", () => {
		const hairlines = of("sankey\na,b,1000\na,c,1", "path").filter(
			(p) => p.attrs.fill === "none",
		);
		expect(hairlines).toHaveLength(1);
		expect(hairlines[0]?.attrs).toMatchObject({
			stroke: seriesColor(0),
			"stroke-width": "1",
		});
	});
});

describe("the whole drawing", () => {
	test("a front matter title is drawn above the diagram", () => {
		const titles = of(example, "text").filter(
			(t) => t.attrs["font-weight"] === "bold",
		);
		expect(titles.map((t) => t.text)).toEqual(["Where a month's pay goes"]);
	});

	test("a diagram with a title is taller by the title's room", () => {
		const height = (src: string) => Number(of(src, "svg")[0]?.attrs.height);
		expect(height(`---\ntitle: Budget\n---\n${SPLIT}`) - height(SPLIT)).toBe(
			30,
		);
	});

	test("a title wider than the columns is not cut off: they are centred under it", () => {
		const title = "Where every last unit of the month's pay ends up going";
		const source = `---\ntitle: ${title}\n---\nsankey\na,b,1`;
		const width = Number(of(source, "svg")[0]?.attrs.width);
		expect(width).toBeGreaterThan(title.length * 14 * 0.6);
		const shift = /translate\((\d+), \d+\)/.exec(svgOf(source))?.[1];
		const bars = of(source, "rect").map((r) => Number(r.attrs.x));
		expect(Number(shift) * 2 + Math.max(...bars) + 12).toBe(width);
	});

	test("every number written is a number", () => {
		for (const source of [SPLIT, example, energy, "sankey\na,b,0\nb,c,0"]) {
			expect(svgOf(source)).not.toMatch(/NaN|Infinity|undefined/);
		}
	});

	test("links that are not a flow still draw: nothing throws", () => {
		const loop: SankeyAST = {
			type: "sankey",
			links: [
				{ source: "a", target: "b", value: 1 },
				{ source: "b", target: "a", value: 1 },
			],
		};
		expect(new SankeyRenderer(loop).render()).not.toMatch(/NaN/);
		expect(
			new SankeyRenderer({ type: "sankey", links: [] }).render(),
		).toContain("<svg");
	});
});
