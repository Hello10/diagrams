/**
 * What the JourneyRenderer draws, read back from the SVG: the sections'
 * frames, the task boxes, each score as a face on the scale, and the
 * actors' dots with the legend that names them.
 */

import {
	COLOR_COMPOUND_HEADER_FILL,
	COLOR_NODE_STROKE,
	COLOR_SERIES,
	RADIUS_COMPOUND,
	RADIUS_NODE,
	seriesColor,
} from "../../style.ts";
import { JourneyParser } from "./JourneyParser.ts";
import { JourneyRenderer } from "./JourneyRenderer.ts";

/** Statements under `journey`, one per line. */
function d(...lines: string[]): string {
	return ["journey", ...lines.map((line) => `  ${line}`)].join("\n");
}

function svgOf(src: string): string {
	const result = new JourneyParser(src).parse();
	if (!result.ok) {
		throw new Error(
			`Parse failed: ${result.errors.map((e) => e.message).join("; ")}`,
		);
	}
	return new JourneyRenderer(result.ast).render();
}

type Element = { tag: string; attrs: Record<string, string>; text: string };

/** Every element of the SVG, with its attributes and its text. */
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

/** The text the SVG shows, one entry per `<text>` or `<tspan>` run. */
function texts(src: string): string[] {
	return elements(src)
		.filter((e) => e.tag === "text" || e.tag === "tspan")
		.map((e) => e.text.replace(/&lt;/g, "<").replace(/&amp;/g, "&"))
		.filter(Boolean);
}

const num = (e: Element | undefined, name: string) => Number(e?.attrs[name]);

/** The faces, left to right: the circles drawn in outline. */
const faces = (src: string) =>
	of(src, "circle").filter((e) => e.attrs.stroke === COLOR_NODE_STROKE);

/** The mouths, left to right: how far each bends down in the middle. */
function mouths(src: string): number[] {
	return of(src, "path")
		.filter((e) => e.attrs["stroke-linecap"] === "round")
		.map((e) => {
			const m = /^M \S+ (\S+) Q \S+ (\S+) /.exec(e.attrs.d ?? "");
			return Number(m?.[2]) - Number(m?.[1]);
		});
}

/** The actors' dots, in the order drawn: the legend's, then each task's. */
const dots = (src: string) =>
	of(src, "circle").filter((e) =>
		(COLOR_SERIES as readonly string[]).includes(e.attrs.fill ?? ""),
	);

const taskBoxes = (src: string) =>
	of(src, "rect").filter((e) => e.attrs.rx === String(RADIUS_NODE));

const frames = (src: string) =>
	of(src, "rect").filter((e) => e.attrs.rx === String(RADIUS_COMPOUND));

const DOC = d(
	"title My working day",
	"section Go to work",
	"  Make tea: 5: Me",
	"  Go upstairs: 3: Me",
	"  Do work: 1: Me, Cat",
	"section Go home",
	"  Go downstairs: 5: Me",
	"  Sit down: 5: Me",
);

describe("title and accessibility", () => {
	test("the title is drawn, and the accessible name and description are not", () => {
		const src = d(
			"title My day",
			"accTitle: A day",
			"accDescr: Tea, then work",
			"Tea: 5",
		);
		expect(texts(src)).toContain("My day");
		expect(texts(src)).not.toContain("A day");
		const svg = svgOf(src);
		expect(svg).toContain('role="img"');
		expect(svg).toContain("<title>A day</title><desc>Tea, then work</desc>");
	});
});

describe("sections", () => {
	test("each is a frame with its name in a strip across the top", () => {
		expect(frames(DOC)).toHaveLength(2);
		const strips = of(DOC, "path").filter(
			(e) => e.attrs.fill === COLOR_COMPOUND_HEADER_FILL,
		);
		expect(strips).toHaveLength(2);
		expect(texts(DOC)).toEqual(
			expect.arrayContaining(["Go to work", "Go home"]),
		);
	});

	test("they stand side by side in source order, clear of each other", () => {
		const [first, second] = frames(DOC);
		expect(num(second, "x")).toBeGreaterThan(
			num(first, "x") + num(first, "width"),
		);
	});

	test("a frame holds its tasks' boxes", () => {
		const [first, second] = frames(DOC);
		const boxes = taskBoxes(DOC);
		expect(boxes).toHaveLength(5);
		const inside = (frame: Element | undefined) =>
			boxes.filter(
				(box) =>
					num(box, "x") > num(frame, "x") &&
					num(box, "x") + num(box, "width") <
						num(frame, "x") + num(frame, "width") &&
					num(box, "y") > num(frame, "y") &&
					num(box, "y") + num(box, "height") <
						num(frame, "y") + num(frame, "height"),
			).length;
		expect(inside(first)).toBe(3);
		expect(inside(second)).toBe(2);
	});

	test("tasks before the first section get a frame with no strip, their boxes level with the rest", () => {
		const src = d("Wake up: 2", "section Morning", "Make tea: 5");
		const [loose, named] = frames(src);
		expect(num(loose, "y")).toBeGreaterThan(num(named, "y"));
		expect(
			of(src, "path").filter(
				(e) => e.attrs.fill === COLOR_COMPOUND_HEADER_FILL,
			),
		).toHaveLength(1);
		const [a, b] = taskBoxes(src);
		expect(a?.attrs.y).toBe(b?.attrs.y);
	});

	test("a section with no tasks still has its frame", () => {
		const src = d("section Soon", "section Now", "Make tea: 5");
		expect(frames(src)).toHaveLength(2);
		expect(texts(src)).toContain("Soon");
	});

	test("a name of several lines is drawn as several", () => {
		expect(texts(d("section Getting<br/>there", "Walk: 4"))).toEqual(
			expect.arrayContaining(["Getting", "there"]),
		);
	});
});

describe("tasks", () => {
	test("one box each, in order, all the same size", () => {
		const boxes = taskBoxes(DOC);
		const xs = boxes.map((box) => num(box, "x"));
		expect(xs).toEqual([...xs].sort((a, b) => a - b));
		expect(new Set(boxes.map((box) => box.attrs.width)).size).toBe(1);
		expect(new Set(boxes.map((box) => box.attrs.height)).size).toBe(1);
		expect(texts(DOC)).toEqual(
			expect.arrayContaining([
				"Make tea",
				"Go upstairs",
				"Do work",
				"Go downstairs",
				"Sit down",
			]),
		);
	});

	test("a long name wraps inside its box, and a written break is kept", () => {
		const src = d("Wait for the kettle to come to the boil: 2", "A<br>B: 3");
		const shown = texts(src);
		expect(shown).toEqual(expect.arrayContaining(["A", "B"]));
		expect(shown).not.toContain("Wait for the kettle to come to the boil");
		expect(shown.join(" ")).toContain("Wait for the");
	});

	test("a word too wide for the box widens every box", () => {
		const plain = num(taskBoxes(d("Tea: 5"))[0], "width");
		const boxes = taskBoxes(
			d("Tea: 5", "Supercalifragilisticexpialidocious: 1"),
		);
		expect(num(boxes[0], "width")).toBeGreaterThan(plain);
		expect(boxes[0]?.attrs.width).toBe(boxes[1]?.attrs.width);
	});

	test("text that looks like markup is escaped", () => {
		const svg = svgOf(d("title a < b & c", "Tea #lt;b> & milk: 5: R&D"));
		expect(svg).toContain("a &lt; b &amp; c");
		expect(svg).toContain("&lt;b&gt;");
		expect(svg).toContain("R&amp;D");
		expect(svg).not.toContain("<b>");
	});
});

describe("scores", () => {
	test("a face under each task, the higher the better, a step a point", () => {
		const src = d("A: 5", "B: 4", "C: 3", "D: 2", "E: 1");
		const ys = faces(src).map((face) => num(face, "cy"));
		expect(ys).toHaveLength(5);
		const steps = ys.slice(1).map((y, i) => y - (ys[i] ?? 0));
		expect(new Set(steps).size).toBe(1);
		expect(steps[0]).toBeGreaterThan(0);
	});

	test("a face is centred under its task's box", () => {
		const boxes = taskBoxes(DOC);
		faces(DOC).forEach((face, i) => {
			const box = boxes[i];
			expect(num(face, "cx")).toBe(num(box, "x") + num(box, "width") / 2);
			expect(num(face, "cy")).toBeGreaterThan(
				num(box, "y") + num(box, "height"),
			);
		});
	});

	test("the mouth says it too: up for a good score, flat for 3, down for a bad one", () => {
		const [five, four, three, two, one] = mouths(
			d("A: 5", "B: 4", "C: 3", "D: 2", "E: 1"),
		);
		expect(five).toBeGreaterThan(four ?? 0);
		expect(four).toBeGreaterThan(0);
		expect(three).toBe(0);
		expect(two).toBeLessThan(0);
		expect(one).toBeLessThan(two ?? 0);
	});

	test("the number is written under the face", () => {
		const src = d("A: 4.5", "B: 2");
		const labels = of(src, "text").filter((e) => ["4.5", "2"].includes(e.text));
		// Each number is drawn twice over at most: once on the scale too.
		const under = labels.filter((e) => e.attrs["text-anchor"] === "middle");
		expect(under.map((e) => e.text)).toEqual(["4.5", "2"]);
		const [a, b] = faces(src);
		expect(num(under[0], "x")).toBe(num(a, "cx"));
		expect(num(under[0], "y")).toBeGreaterThan(num(a, "cy"));
		expect(num(under[1], "x")).toBe(num(b, "cx"));
	});

	test("a score between two points stands between their lines", () => {
		const ys = faces(d("A: 5", "B: 4.5", "C: 4")).map((face) =>
			num(face, "cy"),
		);
		expect(ys[1]).toBe(((ys[0] ?? 0) + (ys[2] ?? 0)) / 2);
	});

	test("the scale is marked 5 down to 1, a line across every section at each", () => {
		const marks = of(DOC, "text").filter(
			(e) => e.attrs["text-anchor"] === "end",
		);
		expect(marks.map((e) => e.text)).toEqual(["5", "4", "3", "2", "1"]);
		const ys = marks.map((e) => num(e, "y"));
		expect(ys).toEqual([...ys].sort((a, b) => a - b));
		const lines = of(DOC, "line").filter((e) => e.attrs.y1 === e.attrs.y2);
		expect(lines).toHaveLength(5 * 2);
		const [best] = faces(DOC);
		expect(lines.map((e) => e.attrs.y1)).toContain(best?.attrs.cy);
	});

	test("one line runs through every face in order", () => {
		const course = of(DOC, "path").find(
			(e) => e.attrs.fill === "none" && !e.attrs["stroke-linecap"],
		);
		const points = [...(course?.attrs.d ?? "").matchAll(/[ML] (\S+) (\S+)/g)];
		expect(points.map((p) => [Number(p[1]), Number(p[2])])).toEqual(
			faces(DOC).map((face) => [num(face, "cx"), num(face, "cy")]),
		);
	});

	test("a journey of one task has no such line", () => {
		expect(
			of(d("A: 3"), "path").filter((e) => /L/.test(e.attrs.d ?? "")),
		).toEqual([]);
	});
});

describe("actors", () => {
	test("the legend names everyone once, sorted, as Mermaid orders them", () => {
		const src = d("A: 3: Zoe, Cat", "B: 3: Me, Cat");
		const legend = of(src, "text").filter((e) =>
			["Cat", "Me", "Zoe"].includes(e.text),
		);
		expect(legend.map((e) => e.text)).toEqual(["Cat", "Me", "Zoe"]);
		expect(new Set(legend.map((e) => e.attrs.y)).size).toBe(1);
	});

	test("each actor has one series colour, in the legend and on every task", () => {
		const src = d("A: 3: Zoe, Cat", "B: 3: Me");
		// Legend: Cat, Me, Zoe. Then A's dots as written, then B's.
		expect(dots(src).map((dot) => dot.attrs.fill)).toEqual([
			seriesColor(0),
			seriesColor(1),
			seriesColor(2),
			seriesColor(2),
			seriesColor(0),
			seriesColor(1),
		]);
	});

	test("a task's dots are inside its box", () => {
		const src = d("A: 3: Zoe, Cat, Me");
		const [box] = taskBoxes(src);
		const onTask = dots(src).slice(3);
		expect(onTask).toHaveLength(3);
		for (const dot of onTask) {
			expect(num(dot, "cx") - num(dot, "r")).toBeGreaterThan(num(box, "x"));
			expect(num(dot, "cx") + num(dot, "r")).toBeLessThan(
				num(box, "x") + num(box, "width"),
			);
			expect(num(dot, "cy") + num(dot, "r")).toBeLessThan(
				num(box, "y") + num(box, "height"),
			);
		}
	});

	test("more dots than a box is wide go onto further rows", () => {
		const src = d("A: 3: a, b, c, d, e, f, g, h, i, j");
		const onTask = dots(src).slice(10);
		expect(new Set(onTask.map((dot) => dot.attrs.cy)).size).toBe(2);
		const [box] = taskBoxes(src);
		for (const dot of onTask) {
			expect(num(dot, "cx") - num(dot, "r")).toBeGreaterThan(num(box, "x"));
			expect(num(dot, "cy") + num(dot, "r")).toBeLessThan(
				num(box, "y") + num(box, "height"),
			);
		}
	});

	test("a dot carries its actor's initial and full name, so colour is not all that tells two apart", () => {
		const svg = svgOf(d("A: 3: cat, Me"));
		expect(svg).toContain("<g><title>cat</title>");
		const initials = of(d("A: 3: cat, Me"), "text").filter(
			(e) => e.attrs["font-size"] === "9",
		);
		// Legend (Me, then cat: capitals sort first), then the task as written.
		expect(initials.map((e) => e.text)).toEqual(["M", "C", "C", "M"]);
	});

	test("no text is drawn in a series colour", () => {
		const src = d("A: 3: a, b, c, d, e, f, g, h, i");
		for (const text of of(src, "text")) {
			expect(COLOR_SERIES as readonly string[]).not.toContain(text.attrs.fill);
		}
	});

	test("the ninth actor takes the first colour again", () => {
		const src = d("A: 3: a, b, c, d, e, f, g, h, i");
		const legend = dots(src).slice(0, 9);
		expect(legend[8]?.attrs.fill).toBe(legend[0]?.attrs.fill);
	});

	test("a journey that names nobody has no legend and no dots", () => {
		expect(dots(d("A: 3", "B: 4"))).toEqual([]);
	});

	test("a legend too long for one row wraps, and stays inside the picture", () => {
		const names = Array.from(
			{ length: 12 },
			(_, i) => `Person number ${i + 1}`,
		);
		const src = d(`A: 3: ${names.join(", ")}`);
		const svg = svgOf(src);
		const width = Number(/ width="(\d+)"/.exec(svg)?.[1]);
		const legend = of(src, "text").filter((e) => e.text.startsWith("Person"));
		expect(new Set(legend.map((e) => e.attrs.y)).size).toBeGreaterThan(1);
		for (const entry of legend) {
			expect(num(entry, "x")).toBeGreaterThan(0);
			expect(num(entry, "x")).toBeLessThan(width);
		}
	});
});

describe("the picture", () => {
	test("everything drawn is inside it", () => {
		for (const src of [DOC, d("A: 1: x"), d("section Only"), d("title T")]) {
			const svg = svgOf(src);
			const width = Number(/ width="(\d+)"/.exec(svg)?.[1]);
			const height = Number(/ height="(\d+)"/.exec(svg)?.[1]);
			for (const rect of of(src, "rect")) {
				expect(num(rect, "x")).toBeGreaterThanOrEqual(0);
				expect(num(rect, "x") + num(rect, "width")).toBeLessThanOrEqual(width);
				expect(num(rect, "y") + num(rect, "height")).toBeLessThanOrEqual(
					height,
				);
			}
			for (const text of of(src, "text")) {
				expect(num(text, "y")).toBeLessThan(height);
			}
		}
	});

	test("a journey with nothing in it is still a picture", () => {
		expect(svgOf("journey")).toMatch(/^<svg [^>]*width="\d+" height="\d+"/);
	});

	test("a title wider than the sections widens the picture, and the sections stay centred", () => {
		const src = d(
			"title A title a good deal wider than the one task that is under it",
			"A: 3",
		);
		const svg = svgOf(src);
		const width = Number(/ width="(\d+)"/.exec(svg)?.[1]);
		const [frame] = frames(src);
		expect(num(frame, "x") + num(frame, "width") / 2).toBeCloseTo(width / 2, 0);
	});
});
