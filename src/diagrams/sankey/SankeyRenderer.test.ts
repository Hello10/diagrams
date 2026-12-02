/**
 * What the SankeyRenderer draws, read back from the SVG: a bar and a label
 * for each node, a band for each link as thick as its value, and labels
 * that keep clear of the nodes and of each other.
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
	[
		"long names on both sides of one gap",
		"sankey\nA long name on the left,A long name on the right,1",
	],
])("labels in %s", (_, source) => {
	test("no label sits on a bar or on another label, and no bars overlap", () => {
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
		for (const source of [SPLIT, example, energy]) {
			const ast = astOf(source);
			const { scale } = layoutSankey(ast.links);
			const thick = ast.links
				.map((link) => link.value * scale)
				.filter((width) => width >= 1)
				.sort((a, b) => b - a);
			const drawn = of(source, "path")
				.filter((p) => p.attrs.fill !== "none")
				.map((p) => {
					// M x0 top C … x1 top L x1 bottom C … x0 bottom Z
					const n = numbers(p.attrs.d ?? "");
					const atSource = (n[15] ?? 0) - (n[1] ?? 0);
					const atTarget = (n[9] ?? 0) - (n[7] ?? 0);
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
