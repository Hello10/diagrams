import type { RenderDiagnostics } from "../../diagnostics.ts";
import {
	inflate,
	rectsOverlap,
	segmentIntersectsRect,
	segmentRect,
} from "../../geometry.ts";
import { COLOR_SERIES, seriesColor } from "../../style.ts";
import { XyChartParser } from "./XyChartParser.ts";
import { XyChartRenderer } from "./XyChartRenderer.ts";

function chart(source: string): XyChartRenderer {
	const result = new XyChartParser(source).parse();
	if (!result.ok) {
		throw new Error(result.errors.map((e) => e.message).join("; "));
	}
	return new XyChartRenderer(result.ast);
}

const svg = (source: string) => chart(source).render();

/** The text of every `<text>` element, in order. */
const texts = (drawing: string) =>
	[...drawing.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) =>
		(m[1] ?? "").replace(/<[^>]+>/g, ""),
	);

/** The `d` of every path filled with `color`: the bars of one series. */
const bars = (drawing: string, color: string) =>
	[...drawing.matchAll(/<path d="([^"]+)" fill="([^"]+)">/g)]
		.filter((m) => m[2] === color)
		.map((m) => m[1] ?? "");

/** The `d` of every path stroked with `color` and not filled: the lines. */
const lines = (drawing: string, color: string) =>
	[...drawing.matchAll(/<path d="([^"]+)" fill="none" stroke="([^"]+)"/g)]
		.filter((m) => m[2] === color)
		.map((m) => m[1] ?? "");

/** The numbers of a path's `d`, in pairs. */
const coordinates = (d: string) => {
	const numbers = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
	return numbers.flatMap((x, i) =>
		i % 2 === 0 ? [[x, numbers[i + 1] ?? 0] as const] : [],
	);
};

const BLUE = seriesColor(0);
const ORANGE = seriesColor(1);
const GREEN = seriesColor(2);

const SALES = `xychart
  title "Sales Revenue"
  x-axis [jan, feb, mar, apr]
  y-axis "Revenue (in $)" 4000 --> 11000
  bar [5000, 6000, 7500, 8200]
  line [5000, 6000, 7500, 8200]`;

describe("the SVG", () => {
	test("is well formed, with a size and no stray numbers", () => {
		const drawing = svg(SALES);
		expect(drawing).toMatch(
			/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="\d+" height="\d+"/,
		);
		expect(drawing).not.toMatch(/NaN|undefined|Infinity/);
	});

	test("draws the title, and writes accTitle and accDescr as title and desc", () => {
		const drawing = svg(`${SALES}\n  accTitle: Sales\n  accDescr: By month`);
		expect(drawing).toContain(">Sales Revenue</text>");
		expect(drawing).toContain(
			'role="img"><title>Sales</title><desc>By month</desc>',
		);
	});

	test("escapes text", () => {
		const drawing = svg('xychart\n  title "a < b & c"\n  line "x<y" [1]');
		expect(drawing).toContain("a &lt; b &amp; c");
		expect(drawing).toContain("x&lt;y");
	});
});

describe("series", () => {
	test("each takes the next series color, bars as filled paths and lines as strokes", () => {
		const drawing = svg(SALES);
		expect(bars(drawing, BLUE)).toHaveLength(4);
		expect(lines(drawing, ORANGE)).toHaveLength(1);
		expect(lines(drawing, ORANGE)[0]).toMatch(
			/^M [\d.]+ [\d.]+( L [\d.]+ [\d.]+){3}$/,
		);
		expect(drawing).toContain('stroke-width="2"');
	});

	test("a line goes through the top of a bar of the same value", () => {
		const drawing = svg(SALES);
		const line = coordinates(lines(drawing, ORANGE)[0] ?? "");
		bars(drawing, BLUE).forEach((bar, i) => {
			const corners = coordinates(bar);
			const top = Math.min(...corners.map(([, y]) => y));
			const xs = corners.map(([x]) => x);
			expect(line[i]?.[1]).toBeCloseTo(top, 1);
			expect(line[i]?.[0]).toBeCloseTo(
				(Math.min(...xs) + Math.max(...xs)) / 2,
				1,
			);
		});
	});

	test("bars are thin, and those of two series stand side by side with a gap", () => {
		const drawing = svg("xychart\n  x-axis [a, b]\n  bar [3, 4]\n  bar [2, 5]");
		const span = (d: string) => {
			const xs = coordinates(d).map(([x]) => x);
			return [Math.min(...xs), Math.max(...xs)] as const;
		};
		const [first] = bars(drawing, BLUE).map(span);
		const [second] = bars(drawing, ORANGE).map(span);
		if (!first || !second) throw new Error("Expected two bars.");
		expect(first[1] - first[0]).toBeLessThanOrEqual(24);
		expect(second[0] - first[1]).toBeCloseTo(2, 1);
	});

	test("bars grow from zero, down for a negative value", () => {
		const drawing = svg("xychart\n  x-axis [a, b]\n  bar [10, -10]");
		const [up, down] = bars(drawing, BLUE).map((d) =>
			coordinates(d).map(([, y]) => y),
		);
		if (!up || !down) throw new Error("Expected two bars.");
		expect(Math.max(...up)).toBeCloseTo(Math.min(...down), 1);
	});

	test("a point of a line has a dot, which says its place and value", () => {
		const drawing = svg("xychart\n  x-axis [a, b]\n  line [3, 4]");
		expect(drawing.match(/<circle /g)).toHaveLength(2);
		expect(drawing).toContain("<title>a: 3</title>");
		expect(drawing).toContain("<title>b: 4</title>");
	});

	test("a mark of one of several series names its series too", () => {
		const drawing = svg('xychart\n  x-axis [a]\n  bar "Sold" [3]\n  line [4]');
		expect(drawing).toContain("<title>Sold, a: 3</title>");
		expect(drawing).toContain("<title>Line 1, a: 4</title>");
	});

	test("a line of many close points has no dots", () => {
		const values = Array.from({ length: 200 }, (_, i) => i).join(", ");
		expect(svg(`xychart\n  line [${values}]`)).not.toContain("<circle");
	});

	test("values past the last category are not drawn", () => {
		const drawing = svg("xychart\n  x-axis [a, b]\n  bar [1, 2, 3, 4]");
		expect(bars(drawing, BLUE)).toHaveLength(2);
	});

	test("text is never in a series color", () => {
		const drawing = svg(
			'xychart\n  x-axis [a, b]\n  bar "One" [1, 2]\n  line "Two" [2 "peak", 1]\n  line "Three" [1, 1]',
		);
		const inSeriesColor = [...drawing.matchAll(/<text[^>]*fill="([^"]+)"/g)]
			.map((m) => m[1] ?? "")
			.filter((fill) => COLOR_SERIES.includes(fill));
		expect(inSeriesColor).toEqual([]);
		expect(drawing).toContain(GREEN);
	});
});

describe("the value axis", () => {
	test("has round ticks that cover the data", () => {
		expect(texts(svg("xychart\n  line [12, 48, 97]"))).toEqual(
			expect.arrayContaining(["0", "20", "40", "60", "80", "100"]),
		);
	});

	test("starts at zero when there are bars, whatever range is given", () => {
		const labels = texts(svg(SALES));
		expect(labels).toContain("0");
		expect(labels).toContain("10K");
	});

	test("keeps to the range given when there are only lines", () => {
		const labels = texts(
			svg("xychart\n  y-axis 4000 --> 9000\n  line [5000, 6000, 7500, 8200]"),
		);
		expect(labels).toContain("4,000");
		expect(labels).toContain("9,000");
		expect(labels).not.toContain("0");
	});

	test("widens past the range given to take in the data", () => {
		expect(texts(svg("xychart\n  y-axis 0 --> 10\n  line [5, 30]"))).toContain(
			"30",
		);
	});

	test("there is one scale: a second series is drawn on the first's", () => {
		const drawing = svg("xychart\n  x-axis [a]\n  bar [1000]\n  line [10]");
		const top = Math.min(
			...coordinates(bars(drawing, BLUE)[0] ?? "").map(([, y]) => y),
		);
		const point = coordinates(lines(drawing, ORANGE)[0] ?? "")[0];
		expect(point?.[1]).toBeGreaterThan(top + 200);
	});
});

describe("the x-axis", () => {
	test("names every category", () => {
		expect(texts(svg(SALES))).toEqual(
			expect.arrayContaining(["jan", "feb", "mar", "apr"]),
		);
	});

	test("with no x-axis, the points are numbered from 1", () => {
		const labels = texts(svg("xychart\n  line [100, 300, 200, 250]"));
		expect(labels).toEqual(expect.arrayContaining(["1", "2", "3", "4"]));
		expect(labels).not.toContain("1.5");
	});

	test("a numeric range has round ticks, and a series is spread from end to end", () => {
		const drawing = svg("xychart\n  x-axis 0 --> 100\n  line [1, 2, 3]");
		expect(texts(drawing)).toEqual(
			expect.arrayContaining(["0", "20", "40", "60", "80", "100"]),
		);
		expect(drawing).toContain("<title>50: 2</title>");
	});

	test("a long category breaks over lines when that makes it fit", () => {
		const drawing = svg(
			'xychart\n  x-axis [Jan, Feb, Mar, Apr, May, Jun, Jul, Aug, Sep, Oct, Nov, "Dec (est.)"]\n  bar [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]',
		);
		expect(drawing).not.toContain("rotate(-45");
		expect(drawing).toMatch(
			/<tspan[^>]*>Dec<\/tspan><tspan[^>]*>\(est\.\)<\/tspan>/,
		);
	});

	test("categories too many to fit side by side are slanted", () => {
		const days = Array.from({ length: 30 }, (_, i) => `2026-11-${i + 1}`);
		const drawing = svg(
			`xychart\n  x-axis [${days.join(", ")}]\n  bar [${days.map((_, i) => i + 1).join(", ")}]`,
		);
		expect(drawing.match(/rotate\(-45/g)).toHaveLength(30);
	});

	test("and thinned out when even slanted ones would touch", () => {
		const names = Array.from({ length: 120 }, (_, i) => `sample-${i}`);
		const drawing = svg(
			`xychart\n  x-axis [${names.join(", ")}]\n  line [${names.map((_, i) => i).join(", ")}]`,
		);
		expect(drawing.match(/rotate\(-45/g)).toHaveLength(40);
	});

	test("both axis titles are drawn, the left one turned", () => {
		const drawing = svg(
			'xychart\n  x-axis "Month" [a]\n  y-axis "Revenue"\n  bar [1]',
		);
		expect(drawing).toMatch(/<text[^>]*>Month<\/text>/);
		expect(drawing).toMatch(/<text[^>]*rotate\(-90[^>]*>Revenue<\/text>/);
	});
});

describe("horizontal", () => {
	const HORIZONTAL = `xychart horizontal
  x-axis "Team" [Platform, Billing]
  y-axis "Tickets"
  bar [84, 97]
  line [80, 60]`;

	test("bars grow to the right from the left edge", () => {
		const [first, second] = bars(svg(HORIZONTAL), BLUE).map(coordinates);
		if (!first || !second) throw new Error("Expected two bars.");
		const reach = (corners: typeof first) =>
			Math.max(...corners.map(([x]) => x));
		expect(Math.min(...first.map(([x]) => x))).toBe(0);
		expect(reach(second)).toBeGreaterThan(reach(first));
		expect(Math.min(...second.map(([, y]) => y))).toBeGreaterThan(
			Math.max(...first.map(([, y]) => y)),
		);
	});

	test("the x-axis title is turned on the left and the y-axis title is underneath", () => {
		const drawing = svg(HORIZONTAL);
		expect(drawing).toMatch(/<text[^>]*rotate\(-90[^>]*>Team<\/text>/);
		expect(drawing).toMatch(/<text[^>]*>Tickets<\/text>/);
		expect(drawing).not.toMatch(/rotate\(-90[^>]*>Tickets/);
	});

	test("a line runs down the chart", () => {
		const [first, second] = coordinates(
			lines(svg(HORIZONTAL), ORANGE)[0] ?? "",
		);
		if (!first || !second) throw new Error("Expected two points.");
		expect(second[1]).toBeGreaterThan(first[1]);
		expect(second[0]).toBeLessThan(first[0]);
	});
});

describe("the legend", () => {
	test("names each of two or more series, by title or by kind and number", () => {
		const labels = texts(
			svg('xychart\n  bar [1]\n  line "Plan" [2]\n  bar [3]\n  line [4]'),
		);
		expect(labels).toEqual(
			expect.arrayContaining(["Bar 1", "Plan", "Bar 2", "Line 2"]),
		);
	});

	test("one series has none, unless it has a title", () => {
		expect(texts(svg("xychart\n  bar [1]"))).not.toContain("Bar 1");
		expect(texts(svg('xychart\n  bar "Sold" [1]'))).toContain("Sold");
	});

	test("goes onto a second row when one is not enough", () => {
		const series = Array.from(
			{ length: 8 },
			(_, i) => `  line "A rather long series name ${i}" [${i}, ${i + 1}]`,
		);
		const drawing = svg(`xychart\n${series.join("\n")}`);
		const rows = new Set(
			[
				...drawing.matchAll(/<text x="[\d.]+" y="(-[\d.]+)"[^>]*>A rather/g),
			].map((m) => m[1]),
		);
		expect(rows.size).toBeGreaterThan(1);
	});
});

/** Every label of a point that is on something: a bar, a dot, a stretch
 * of a line or of a leader, or another label. */
function covered({ boxes, segments, labels }: RenderDiagnostics): string[] {
	return labels.flatMap(({ text, rect }, i) => [
		...boxes
			.filter((box) => rectsOverlap(rect, box.rect))
			.map((box) => `"${text}" is on ${box.id}`),
		...segments
			.filter(({ a, b }) => segmentIntersectsRect(a, b, rect))
			.map(({ edge }) => `"${text}" is on ${edge}`),
		...labels
			.slice(i + 1)
			.filter((other) => rectsOverlap(rect, other.rect))
			.map((other) => `"${text}" is on "${other.text}"`),
	]);
}

/** The labels written in a source, in order. */
const written = (source: string) =>
	[...source.matchAll(/\d "([^"]+)"/g)].map((m) => m[1] ?? "");

/** How many labels have the white edge of one that is on something. */
const edged = (drawing: string) =>
	[...drawing.matchAll(/paint-order="stroke"><text/g)].length;

const CROSSING = `xychart
  x-axis [Mon, Tue, Wed, Thu, Fri]
  line "Rising" [10, 30, 50 "rising passes", 70, 90]
  line "Falling" [90, 70, 50 "falling passes", 30, 10]`;

const BARS_ACROSS = `xychart horizontal
  x-axis "Team" [Platform, "Developer experience", Billing, Search, Mobile]
  y-axis "Tickets" 0 --> 120
  bar "This quarter" [84, 61, 97, 40, 72]
  bar "Last quarter" [70, 66, 80, 52, 58]
  line "Target" [80 "target", 80, 80, 60, 60 "lower for Mobile"]`;

const BARS_UP = `xychart
  x-axis [North, South, East, West]
  bar "2024" [30, 45, 28, 50]
  bar "2025" [42, 48, 35, 46]
  bar "2026" [38, 60, 44, 41]
  line "Average" [25 "low start", 40 "catching up", 30 "dip", 44 "best yet"]`;

const EVERY_POINT = `xychart
  x-axis 1 --> 24
  y-axis "Minutes" 0 --> 20
  line "main" [12 "a1", 12.5 "a2", 13 "a3", 12 "a4", 11 "a5", 11.5 "a6", 14 "a7", 15 "a8", 14.5 "a9", 13 "b1", 12 "b2", 12.5 "b3", 9 "cache on", 8.5 "b5", 8 "b6", 8.2 "b7", 8.1 "b8", 9 "b9", 8 "c1", 7.5 "c2", 7 "c3", 7.2 "c4", 6.8 "c5", 6.5 "c6"]`;

const TWO_BUSY_LINES = `xychart
  x-axis [Jan, Feb, Mar, Apr, May, Jun, Jul, Aug, Sep, Oct, Nov, Dec]
  line "Downloads" [12 "1.0", 14 "1.0.1", 15 "1.1", 19 "1.2", 18 "1.2.1", 24 "2.0", 26 "2.0.1", 25 "2.1", 31 "2.2", 30 "2.2.1", 36 "3.0", 41 "3.1"]
  line "Active" [8, 9 "beta ends", 9 "first team", 12, 13 "pricing", 13, 17 "annual plans", 18, 18 "enterprise", 22, 24, 29 "record"]`;

/** Ten lines through one point, each with a label there: more labels
 * than there are clear places around the point. */
const ONE_POINT = `xychart\n  x-axis [only]\n${[
	"first",
	"second",
	"third",
	"fourth",
	"fifth",
	"sixth",
	"seventh",
	"eighth",
	"ninth",
	"tenth",
]
	.map((name) => `  line [5 "${name}"]`)
	.join("\n")}`;

describe("point labels", () => {
	test("a line's are drawn; a bar's are not", () => {
		const drawing = svg(
			'xychart\n  x-axis [a, b]\n  bar [1 "low bar", 2]\n  line [1, 2 "peak"]',
		);
		expect(texts(drawing)).toContain("peak");
		expect(texts(drawing)).not.toContain("low bar");
	});

	test("the canvas grows to hold a label past the plot's edge", () => {
		const width = (drawing: string) =>
			Number(/width="(\d+)"/.exec(drawing)?.[1]);
		const plain = svg("xychart horizontal\n  line [1, 2]");
		const labelled = svg(
			'xychart horizontal\n  line [1, 2 "a label that reaches past the right edge"]',
		);
		expect(width(labelled)).toBeGreaterThan(width(plain));
	});

	test("one with room is right over its point, or under it in a dip", () => {
		const { boxes, segments, labels } = chart(
			'xychart\n  x-axis [a, b, c, d, e]\n  y-axis 0 --> 5\n  line [2, 4 "peak", 2, 4, 2 "dip"]',
		).diagnostics();
		const [, peak, , , dip] = boxes.map(({ rect }) => rect);
		const [onPeak, onDip] = labels.map(({ rect }) => rect);
		if (!peak || !dip || !onPeak || !onDip) throw new Error("not drawn");
		expect(onPeak.x + onPeak.w / 2).toBeCloseTo(peak.x + peak.w / 2, 0);
		expect(peak.y - (onPeak.y + onPeak.h)).toBeCloseTo(4, 0);
		expect(onDip.x + onDip.w / 2).toBeCloseTo(dip.x + dip.w / 2, 0);
		expect(onDip.y - (dip.y + dip.h)).toBeCloseTo(4, 0);
		expect(segments.filter(({ edge }) => edge.startsWith("leader"))).toEqual(
			[],
		);
	});

	describe.each([
		["two lines that cross, both labelled at the crossing", CROSSING],
		["bars across the chart under a labelled line", BARS_ACROSS],
		["bars of three series under a labelled line", BARS_UP],
		["a label on every one of many close points", EVERY_POINT],
		["two lines close together, both full of labels", TWO_BUSY_LINES],
	])("%s", (_, source) => {
		test("every label written is drawn", () => {
			expect(written(source).length).toBeGreaterThan(1);
			expect(texts(svg(source))).toEqual(
				expect.arrayContaining(written(source)),
			);
			expect(
				chart(source)
					.diagnostics()
					.labels.map(({ text }) => text),
			).toEqual(written(source));
		});

		test("no label is on a bar, a dot, a line, a leader or another label", () => {
			expect(covered(chart(source).diagnostics())).toEqual([]);
		});

		test("no label needs a white edge", () => {
			expect(edged(svg(source))).toBe(0);
		});
	});

	test("a label away from its point has a leader from the point's dot to it", () => {
		const { boxes, segments, labels } = chart(BARS_UP).diagnostics();
		const dots = boxes.filter(({ id }) => id.startsWith("dot"));
		const leaders = segments.filter(({ edge }) => edge.startsWith("leader"));
		expect(leaders).toHaveLength(labels.length);
		for (const [i, { a, b }] of leaders.entries()) {
			const label = labels[i]?.rect ?? { x: 0, y: 0, w: 0, h: 0 };
			const touches = (rect: typeof label, end: typeof a) =>
				rectsOverlap(inflate(rect, 3), segmentRect(end, end, 0));
			expect(touches(dots[i]?.rect ?? label, a)).toBe(true);
			expect(touches(label, b)).toBe(true);
			expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(8);
		}
	});

	test("a label with no clear place is still drawn, with a white edge", () => {
		const drawing = svg(ONE_POINT);
		expect(texts(drawing)).toEqual(expect.arrayContaining(written(ONE_POINT)));
		expect(edged(drawing)).toBeGreaterThan(0);
		expect(edged(drawing)).toBeLessThan(written(ONE_POINT).length);
		// Whatever else it is on, it is not on another label.
		const { labels } = chart(ONE_POINT).diagnostics();
		expect(covered({ boxes: [], segments: [], labels, markers: [] })).toEqual(
			[],
		);
	});

	test("the same source is always drawn the same", () => {
		expect(svg(TWO_BUSY_LINES)).toBe(svg(TWO_BUSY_LINES));
	});
});

describe("an AST with nothing to draw", () => {
	test("still gives a chart", () => {
		const drawing = new XyChartRenderer({
			type: "xychart",
			orientation: "vertical",
			xAxis: {},
			yAxis: {},
			series: [],
		}).render();
		expect(drawing).not.toMatch(/NaN|undefined|Infinity/);
		expect(texts(drawing)).toContain("0");
	});
});
